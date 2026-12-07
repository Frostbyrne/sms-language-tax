"""fairsms codec: bit-exact Python port of src/codec.js.

Context-mixing compressor with per-language priors, packed into GSM-7-safe text.
Format: [2 header chars: version(3b) | model id(10b) | reserved] + base-K digits of
the coded bitstream. See FORMAT.md.

All arithmetic mirrors the JavaScript reference exactly:
  * Math.imul / ``>>> 0``      -> ``(a * b) & 0xFFFFFFFF``
  * Uint16/Uint8/Int32 stores  -> values provably stay in range (Int32 weights are
                                  wrapped explicitly anyway)
  * Math.trunc(x / 2^k ...)    -> exact integer truncation toward zero (every such
                                  float expression in the reference is exact in
                                  IEEE doubles because it only divides by powers of
                                  two, so integer arithmetic gives identical results)
  * Math.trunc(a / (2n+3))     -> ``int(a / b)``, i.e. the same IEEE double division
                                  followed by truncation toward zero
  * Math.round                 -> floor(x + 0.5) semantics (ties toward +inf)
"""

import math
import sys
from array import array

from .gsm_tables import LOCKING

__all__ = [
    "ORDERS", "Model", "ALPHABET", "K", "VERSION",
    "compress_bits", "decompress_bits", "encode_message", "decode_message",
    "parse_header", "bits_to_text", "text_to_bits", "js_utf8_encode",
]

M32 = 0xFFFFFFFF


def _js_round(x):
    """JavaScript Math.round: round half toward +infinity."""
    f = math.floor(x)
    return f + 1 if x - f >= 0.5 else f


# squash table over stretch domain [-2047, 2047]
SQ = [max(1, min(65535, _js_round(65536 / (1 + math.exp(-((i - 2048) / 256))))))
      for i in range(4096)]


def squash(d):
    if d > 2047:
        d = 2047
    if d < -2047:
        d = -2047
    return SQ[d + 2048]


# stretch of 12-bit prob
ST = []
for _i in range(4096):
    _p = (_i + 0.5) / 4096
    ST.append(max(-2047, min(2047, _js_round(math.log(_p / (1 - _p)) * 256))))
# ST16[p16] == ST[p16 >>> 4]; saves a shift in the hot loop
ST16 = [ST[_i >> 4] for _i in range(65536)]


def stretch(p16):
    return ST[p16 >> 4]


ORDERS = [1, 2, 3, 4, 5, 6]
NIN = len(ORDERS) + 3  # + order0, word ctx, bias
NH = len(ORDERS) + 1   # hashed orders + word


def hash32(a, b):
    """Deterministic 32-bit mix (identical to the JS hash32)."""
    h = (((a ^ 0x9E3779B9) & M32) * 0x85EBCA6B & M32) ^ \
        (((b + 0x632BE5AB) & M32) * 0xC2B2AE35 & M32)
    h ^= h >> 15
    h = (h * 0x2C1B3C6D) & M32
    h ^= h >> 13
    return h


# imul(c0, 0x2f0b3c55) for every partial byte c0 (as uint32; only used mod 2^32)
_C0MUL = [(c * 0x2F0B3C55) & M32 for c in range(256)]
_APM_BASE = None  # lazily built: [h0 * 256 + c0] -> (hash32(h0, c0) & 1023) * 33


def _apm_base_table():
    global _APM_BASE
    if _APM_BASE is None:
        _APM_BASE = [(hash32(h0, c0) & 1023) * 33 for h0 in range(256) for c0 in range(256)]
    return _APM_BASE


_INT32 = "i" if array("i").itemsize == 4 else "l"
_LITTLE = sys.byteorder == "little"
_W_INIT = _js_round(65536 * 0.3)  # 19661


class Model:
    """Bitwise context-mixing model. API mirrors the JS Model class."""

    def __init__(self, bits=16):
        self.bits = bits
        self.mask = (1 << bits) - 1
        n = NH
        self.p = array("H", [32768]) * (n << bits)
        self.n = array("B", bytes(n << bits))
        self.o0p = array("H", [32768]) * 256
        self.o0n = array("B", bytes(256))
        self.w = array(_INT32, [_W_INIT]) * (256 * NIN)
        self.apm = array("H", [squash((j - 16) * 128) for j in range(33)]) * 1024
        self.hist = [0] * 8
        self.word = 0
        self.c0 = 1
        self.base = [0] * n
        self.idx = [0] * n
        self.st = [0] * NIN
        self.pr = 32768
        self.pmix = 32768
        self.apmIdx = 0
        self.apmW = 0
        self._ctx()

    # ------------------------------------------------------------------ model
    def _ctx(self):
        h = self.hist
        acc = 0
        k = 0
        base = self.base
        for i, o in enumerate(ORDERS):
            while k < o:
                acc = hash32((acc + k * 0x1000193) & M32, h[k])
                k += 1
            base[i] = hash32(acc, o)
        base[len(ORDERS)] = hash32(self.word, 0xABCDEF)

    def predict(self):
        c0 = self.c0
        sh = self.bits
        m = self.mask
        p = self.p
        base = self.base
        idx = self.idx
        st = self.st
        cm = _C0MUL[c0]
        for i in range(NH):
            ix = (i << sh) | ((base[i] + cm) & m)
            idx[i] = ix
            st[i] = ST16[p[ix]]
        st[NH] = ST16[self.o0p[c0]]
        st[NH + 1] = 256
        w = self.w
        wb = c0 * NIN
        dot = 0
        for i in range(NIN):
            dot += st[i] * w[wb + i]
        d = dot >> 16 if dot >= 0 else -((-dot) >> 16)  # Math.trunc(dot / 65536)
        if d > 2047:
            d = 2047
        elif d < -2047:
            d = -2047
        pmix = SQ[d + 2048]
        self.pmix = pmix
        pos = (d + 2048) * 32
        j = pos >> 12
        wgt = pos & 4095
        b = (hash32(self.hist[0], c0) & 1023) * 33
        ai = b + j
        self.apmIdx = ai
        self.apmW = wgt
        a = self.apm
        pa = (a[ai] * (4096 - wgt) + a[ai + 1] * wgt) >> 12
        pr = (pmix + 3 * pa) >> 2
        if pr < 32:
            pr = 32
        if pr > 65504:
            pr = 65504
        self.pr = pr
        return pr

    def update(self, bit):
        err = (bit << 16) - self.pmix
        c0 = self.c0
        wb = c0 * NIN
        w = self.w
        st = self.st
        for i in range(NIN):
            q = st[i] * err * 3  # Math.trunc(st*err/4096*3/16), all steps exact
            v = w[wb + i] + (q >> 16 if q >= 0 else -((-q) >> 16))
            if v > 0x7FFFFFFF or v < -0x80000000:  # Int32Array store wraps
                v = ((v + 0x80000000) & M32) - 0x80000000
            w[wb + i] = v
        P = self.p
        N = self.n
        for i in self.idx:
            n = N[i]
            pv = P[i]
            P[i] = pv + int(((65535 - pv) if bit else -pv) * 2 / (2 * n + 3))
            if n < 60:
                N[i] = n + 1
        P = self.o0p
        N = self.o0n
        n = N[c0]
        pv = P[c0]
        P[c0] = pv + int(((65535 - pv) if bit else -pv) * 2 / (2 * n + 3))
        if n < 60:
            N[c0] = n + 1
        t = 65535 if bit else 0
        a = self.apm
        j = self.apmIdx
        wgt = self.apmW
        q = (t - a[j]) * (4096 - wgt)
        a[j] += q >> 18 if q >= 0 else -((-q) >> 18)
        q = (t - a[j + 1]) * wgt
        a[j + 1] += q >> 18 if q >= 0 else -((-q) >> 18)
        c0 = (c0 << 1) | bit
        if c0 >= 256:
            c = c0 & 255
            c0 = 1
            h = self.hist
            h[1:8] = h[0:7]
            h[0] = c
            if (65 <= c <= 90) or (97 <= c <= 122) or c >= 128:
                self.word = hash32(self.word, c | 0x100)
            else:
                self.word = 0
            self._ctx()
        self.c0 = c0

    def learn(self, data):
        """Train on bytes (or a str, which is UTF-8 encoded like TextEncoder)."""
        if isinstance(data, str):
            data = js_utf8_encode(data)
        coder = _FastCoder(self)
        for c in data:
            for b in range(7, -1, -1):
                bit = (c >> b) & 1
                coder.predict()
                coder.update(bit)
        coder.flush()

    def resetHistory(self):
        self.hist = [0] * 8
        self.word = 0
        self.c0 = 1
        self._ctx()

    reset_history = resetHistory

    # --------------------------------------------------------- serialization
    _PARTS = ("p", "n", "o0p", "o0n", "w", "apm")

    def serialize(self):
        out = bytearray(self.bits.to_bytes(4, "little"))
        for k in self._PARTS:
            x = getattr(self, k)
            if not _LITTLE and x.itemsize > 1:
                x = array(x.typecode, x)
                x.byteswap()
            out += x.tobytes()
        return bytes(out)

    @classmethod
    def deserialize(cls, buf):
        buf = bytes(buf)
        bits = int.from_bytes(buf[0:4], "little")
        m = cls(bits)
        o = 4
        for k in cls._PARTS:
            x = getattr(m, k)
            nb = len(x) * x.itemsize
            y = array(x.typecode)
            y.frombytes(buf[o:o + nb])
            if not _LITTLE and y.itemsize > 1:
                y.byteswap()
            setattr(m, k, y)
            o += nb
        m.resetHistory()
        return m

    @classmethod
    def load(cls, path):
        """Load a model from a ``.bin`` or gzipped ``.bin.gz`` file."""
        import gzip
        with open(path, "rb") as f:
            data = f.read()
        if data[:2] == b"\x1f\x8b":
            data = gzip.decompress(data)
        return cls.deserialize(data)

    def clone(self):
        m = Model.__new__(Model)
        for k, v in self.__dict__.items():
            if isinstance(v, array):
                v = array(v.typecode, v)
            elif isinstance(v, list):
                v = list(v)
            m.__dict__[k] = v
        m.resetHistory()
        return m


class _FastCoder:
    """Hot-loop version of Model.predict/update operating on a Model's arrays.

    Identical arithmetic to Model.predict/Model.update, but keeps the scalar state
    in attributes of this object and uses precomputed lookup tables. ``flush``
    writes the scalar state back to the model.
    """

    __slots__ = ("m", "p", "n", "o0p", "o0n", "w", "apm", "sh", "mask", "base",
                 "idx", "st", "c0", "h0", "pmix", "ai", "wgt", "apmb")

    def __init__(self, m):
        self.m = m
        self.p = m.p
        self.n = m.n
        self.o0p = m.o0p
        self.o0n = m.o0n
        self.w = m.w
        self.apm = m.apm
        self.sh = m.bits
        self.mask = m.mask
        self.base = m.base
        self.idx = m.idx
        self.st = m.st
        self.c0 = m.c0
        self.h0 = m.hist[0] << 8
        self.pmix = m.pmix
        self.ai = m.apmIdx
        self.wgt = m.apmW
        self.apmb = _apm_base_table()

    def flush(self):
        m = self.m
        m.c0 = self.c0
        m.pmix = self.pmix
        m.apmIdx = self.ai
        m.apmW = self.wgt

    def predict(self):
        c0 = self.c0
        sh = self.sh
        m = self.mask
        p = self.p
        base = self.base
        cm = _C0MUL[c0]
        i0 = (base[0] + cm) & m
        i1 = (1 << sh) | ((base[1] + cm) & m)
        i2 = (2 << sh) | ((base[2] + cm) & m)
        i3 = (3 << sh) | ((base[3] + cm) & m)
        i4 = (4 << sh) | ((base[4] + cm) & m)
        i5 = (5 << sh) | ((base[5] + cm) & m)
        i6 = (6 << sh) | ((base[6] + cm) & m)
        self.idx[:] = (i0, i1, i2, i3, i4, i5, i6)
        S = ST16
        s0 = S[p[i0]]
        s1 = S[p[i1]]
        s2 = S[p[i2]]
        s3 = S[p[i3]]
        s4 = S[p[i4]]
        s5 = S[p[i5]]
        s6 = S[p[i6]]
        s7 = S[self.o0p[c0]]
        self.st[:] = (s0, s1, s2, s3, s4, s5, s6, s7, 256)
        w = self.w
        wb = c0 * 9
        dot = (s0 * w[wb] + s1 * w[wb + 1] + s2 * w[wb + 2] + s3 * w[wb + 3]
               + s4 * w[wb + 4] + s5 * w[wb + 5] + s6 * w[wb + 6] + s7 * w[wb + 7]
               + 256 * w[wb + 8])
        d = dot >> 16 if dot >= 0 else -((-dot) >> 16)
        if d > 2047:
            d = 2047
        elif d < -2047:
            d = -2047
        pmix = SQ[d + 2048]
        self.pmix = pmix
        pos = (d + 2048) * 32
        wgt = pos & 4095
        ai = self.apmb[self.h0 | c0] + (pos >> 12)
        self.ai = ai
        self.wgt = wgt
        a = self.apm
        pr = (pmix + 3 * ((a[ai] * (4096 - wgt) + a[ai + 1] * wgt) >> 12)) >> 2
        if pr < 32:
            return 32
        if pr > 65504:
            return 65504
        return pr

    def update(self, bit):
        c0 = self.c0
        err3 = ((bit << 16) - self.pmix) * 3
        wb = c0 * 9
        w = self.w
        st = self.st
        for i in range(9):
            q = st[i] * err3
            v = w[wb + i] + (q >> 16 if q >= 0 else -((-q) >> 16))
            if v > 0x7FFFFFFF or v < -0x80000000:
                v = ((v + 0x80000000) & M32) - 0x80000000
            w[wb + i] = v
        P = self.p
        N = self.n
        if bit:
            for i in self.idx:
                n = N[i]
                pv = P[i]
                P[i] = pv + int((65535 - pv) * 2 / (2 * n + 3))
                if n < 60:
                    N[i] = n + 1
            n = self.o0n[c0]
            pv = self.o0p[c0]
            self.o0p[c0] = pv + int((65535 - pv) * 2 / (2 * n + 3))
        else:
            for i in self.idx:
                n = N[i]
                pv = P[i]
                P[i] = pv + int(-pv * 2 / (2 * n + 3))
                if n < 60:
                    N[i] = n + 1
            n = self.o0n[c0]
            pv = self.o0p[c0]
            self.o0p[c0] = pv + int(-pv * 2 / (2 * n + 3))
        if n < 60:
            self.o0n[c0] = n + 1
        a = self.apm
        j = self.ai
        wgt = self.wgt
        t = 65535 if bit else 0
        q = (t - a[j]) * (4096 - wgt)
        a[j] += q >> 18 if q >= 0 else -((-q) >> 18)
        q = (t - a[j + 1]) * wgt
        a[j + 1] += q >> 18 if q >= 0 else -((-q) >> 18)
        c0 = (c0 << 1) | bit
        if c0 >= 256:
            c = c0 & 255
            c0 = 1
            m = self.m
            h = m.hist
            h[1:8] = h[0:7]
            h[0] = c
            self.h0 = c << 8
            if (65 <= c <= 90) or (97 <= c <= 122) or c >= 128:
                m.word = hash32(m.word, c | 0x100)
            else:
                m.word = 0
            m._ctx()
        self.c0 = c0


# --- binary arithmetic coder (32-bit range, 16-bit probs) ---
class Encoder:
    def __init__(self):
        self.x1 = 0
        self.x2 = 0xFFFFFFFF
        self.bits = []

    def encode(self, bit, p16):
        x1 = self.x1
        x2 = self.x2
        r = x2 - x1
        xmid = x1 + (r >> 16) * p16 + (((r & 0xFFFF) * p16) >> 16)
        if bit:
            x2 = xmid
        else:
            x1 = xmid + 1
        out = self.bits
        while not ((x1 ^ x2) & 0x80000000):
            out.append(x2 >> 31 & 1)
            x1 = (x1 << 1) & M32
            x2 = ((x2 << 1) | 1) & M32
        self.x1 = x1
        self.x2 = x2

    def finish(self):
        self.bits.append(1)
        return self.bits


class Decoder:
    def __init__(self, bits):
        self.b = bits
        self.pos = 0
        self.x1 = 0
        self.x2 = 0xFFFFFFFF
        x = 0
        for _ in range(32):
            x = ((x << 1) | self._bit()) & M32
        self.x = x

    def _bit(self):
        if self.pos < len(self.b):
            v = self.b[self.pos]
            self.pos += 1
            return v
        return 0

    def decode(self, p16):
        x1 = self.x1
        x2 = self.x2
        r = x2 - x1
        xmid = x1 + (r >> 16) * p16 + (((r & 0xFFFF) * p16) >> 16)
        bit = 1 if self.x <= xmid else 0
        if bit:
            x2 = xmid
        else:
            x1 = xmid + 1
        while not ((x1 ^ x2) & 0x80000000):
            x1 = (x1 << 1) & M32
            x2 = ((x2 << 1) | 1) & M32
            self.x = ((self.x << 1) | self._bit()) & M32
        self.x1 = x1
        self.x2 = x2
        return bit


# --- GSM-7 safe alphabet: default-table chars minus @, LF, CR, ESC, space ---
ALPHABET = [c for i, c in enumerate(LOCKING[0]) if i not in (0x00, 0x0A, 0x0D, 0x1B, 0x20)]
K = len(ALPHABET)  # 123
_AIDX = {c: i for i, c in enumerate(ALPHABET)}


def js_string(s):
    """Normalize a Python str to what a JS string of the same UTF-16 code units means.

    Surrogate pairs stored as two separate code points are joined, lone surrogates
    are kept as-is.
    """
    return s.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "surrogatepass")


def js_utf8_encode(s):
    """TextEncoder.encode: UTF-8, lone surrogates become U+FFFD."""
    try:
        return s.encode("utf-8")
    except UnicodeEncodeError:
        u = s.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace")
        return u.encode("utf-8")


def bits_to_text(bits):
    v = int("1" + "".join("1" if b else "0" for b in bits), 2)  # leading sentinel 1
    # base-K digits, least significant first; chunked to keep big-int division cheap
    out = []
    A = ALPHABET
    CH = 9  # K**9 < 2**63
    KC = K ** CH
    while v > 0:
        v, r = divmod(v, KC)
        if v > 0:
            for _ in range(CH):
                r, dgt = divmod(r, K)
                out.append(A[dgt])
        else:
            while r > 0:
                r, dgt = divmod(r, K)
                out.append(A[dgt])
    out.reverse()
    return "".join(out)


def text_to_bits(s):
    v = 0
    for c in s:
        d = _AIDX.get(c)
        if d is None:
            raise ValueError("bad char " + c)
        v = v * K + d
    return [1 if ch == "1" else 0 for ch in bin(v)[3:]]


def _new_pm(pm, more):
    pm += ((65535 - pm) >> 5) if more else -(pm >> 5)
    return 512 if pm < 512 else pm


def compress_bits(text, prior):
    """Encode text with a clone of prior (never mutated). Returns list of bits."""
    m = prior.clone()
    coder = _FastCoder(m)
    e = Encoder()
    data = js_utf8_encode(text) if isinstance(text, str) else bytes(text)
    pm = 64000
    enc = e.encode
    predict = coder.predict
    update = coder.update
    for c in data:
        enc(1, pm)
        pm = _new_pm(pm, 1)
        for b in (7, 6, 5, 4, 3, 2, 1, 0):
            bit = (c >> b) & 1
            enc(bit, predict())
            update(bit)
    enc(0, pm)
    return e.finish()


def decompress_bits(bits, prior, max_bytes=None):
    """Decode bits produced by compress_bits. Returns the UTF-8 decoded string.

    ``max_bytes`` optionally bounds the output (the JS reference has no bound).
    """
    m = prior.clone()
    coder = _FastCoder(m)
    d = Decoder(bits)
    out = bytearray()
    pm = 64000
    dec = d.decode
    predict = coder.predict
    update = coder.update
    while True:
        more = dec(pm)
        pm = _new_pm(pm, more)
        if not more:
            break
        if max_bytes is not None and len(out) >= max_bytes:
            raise ValueError("decoded output exceeds max_bytes")
        c = 0
        for _ in range(8):
            bit = dec(predict())
            update(bit)
            c = (c << 1) | bit
        out.append(c)
    return out.decode("utf-8", "replace")


VERSION = 1


def encode_message(text, prior, model_id):
    hdr = (VERSION << 10) | model_id  # 13 bits < 123^2
    h = ALPHABET[hdr // K] + ALPHABET[hdr % K]
    return h + bits_to_text(compress_bits(text, prior))


def parse_header(s):
    hdr = _AIDX[s[0]] * K + _AIDX[s[1]]
    return {"version": hdr >> 10, "modelId": hdr & 1023}


def decode_message(s, prior, max_bytes=None):
    return decompress_bits(text_to_bits(s[2:]), prior, max_bytes)


# JS-style aliases
encodeMessage = encode_message
decodeMessage = decode_message
parseHeader = parse_header
compressBits = compress_bits
decompressBits = decompress_bits
