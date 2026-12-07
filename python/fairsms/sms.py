"""Exact SMS segmentation per 3GPP TS 23.038 / 23.040 (port of src/sms.js).

Like the JS reference, counting works on UTF-16 code units. Python strings are
converted to UTF-16 first, so astral characters (e.g. emoji) count as 2 units.
"""
import unicodedata

import re
from array import array

from .gsm_tables import LOCKING, SHIFT, TABLE_NAMES

__all__ = ["segment", "non_gsm_chars", "normalize_punct", "nonGsmChars", "normalizePunct"]

MAX_SEPTETS, UDH_LEN, UDH_ONE, UDH_TWO, UDH_CONCAT = 160, 1, 4, 7, 6
ESC = 0x1B


def _units(s):
    """UTF-16 code units of s (what JS charCodeAt iterates)."""
    a = array("H")
    a.frombytes(s.encode("utf-16-le", "surrogatepass"))
    if a.itemsize != 2:  # pragma: no cover
        raise RuntimeError("unsupported platform")
    import sys
    if sys.byteorder != "little":  # pragma: no cover
        a.byteswap()
    return a


_LOCK = [frozenset(ord(t[j]) for j in range(len(t)) if j != ESC) for t in LOCKING]
_SHIFT = [frozenset(ord(t[j]) for j in range(len(t)) if ord(t[j]) != 0x20 and j != ESC)
          for t in SHIFT]


def _costs(u, lock, shift):
    L = _LOCK[lock]
    S = _SHIFT[shift]
    out = []
    for c in u:
        if c in L:
            out.append(1)
        elif c in S:
            out.append(2)
        else:
            return None
    return out


def _split_count(cost, cap):
    n, used = 1, 0
    for c in cost:
        if used + c > cap:
            n += 1
            used = 0
        used += c
    return n


def _gsm_for(u, lock, shift):
    cost = _costs(u, lock, shift)
    if cost is None:
        return None
    septets = sum(cost)
    if lock and shift:
        udh = UDH_LEN + UDH_TWO
    elif lock or shift:
        udh = UDH_LEN + UDH_ONE
    else:
        udh = 0
    if septets + udh <= MAX_SEPTETS:
        return {"segments": 1, "septets": septets, "lock": lock, "shift": shift, "udhSeptets": udh}
    if udh == 0:
        udh = UDH_LEN
    udh += UDH_CONCAT
    return {"segments": _split_count(cost, MAX_SEPTETS - udh), "septets": septets,
            "lock": lock, "shift": shift, "udhSeptets": udh}


def _gb9c(cp):
    # UAX #29 GB9c (Unicode 15.1) Indic conjunct scripts: Devanagari, Bengali, Gujarati, Oriya, Telugu, Malayalam
    return 0x0900 <= cp <= 0x09FF or 0x0A80 <= cp <= 0x0B7F or 0x0C00 <= cp <= 0x0C7F or 0x0D00 <= cp <= 0x0D7F


def _grapheme_bounds(text):
    """Set of UTF-16 offsets that are grapheme-cluster boundaries.

    Uses the third-party `regex` module (\\X, full UAX #29) when installed; otherwise a stdlib
    approximation: no break before combining marks / ZWJ / variation selectors / emoji modifiers,
    after ZWJ, inside regional-indicator pairs, inside Hangul syllable sequences, or after a virama
    that is followed by a letter (Indic conjuncts, UAX #29 GB9c).
    """
    try:
        import regex  # type: ignore
        clusters = regex.findall(r"\X", text)
    except ImportError:
        clusters = []
        ri = 0
        for ch in text:
            cp = ord(ch)
            cat = unicodedata.category(ch)
            prev = clusters[-1][-1] if clusters else None
            join = False
            if prev is not None:
                pcp = ord(prev)
                if cat.startswith("M") or cp in (0x200D, 0x200C) or 0xFE00 <= cp <= 0xFE0F or 0x1F3FB <= cp <= 0x1F3FF or 0xE0020 <= cp <= 0xE007F:
                    join = True
                elif pcp == 0x200D:
                    join = True
                elif 0x1F1E6 <= cp <= 0x1F1FF and 0x1F1E6 <= pcp <= 0x1F1FF and ri % 2 == 1:
                    join = True
                elif unicodedata.combining(prev) == 9 and cat == "Lo" and _gb9c(pcp) and _gb9c(cp) and (pcp >> 7) == (cp >> 7):
                    join = True
                elif 0x1100 <= pcp <= 0x11FF and 0x1100 <= cp <= 0x11FF:
                    join = True
            ri = ri + 1 if 0x1F1E6 <= cp <= 0x1F1FF else 0
            if join:
                clusters[-1] += ch
            else:
                clusters.append(ch)
    bounds = set()
    pos = 0
    for c in clusters:
        bounds.add(pos)
        pos += len(c.encode("utf-16-le", "surrogatepass")) // 2
    bounds.add(pos)
    return bounds


def _ucs2(u, text=None):
    """UCS-2 parts of up to 67 units; mirrors AOSP SmsMessageBase.findNextUnicodePosition
    (a split backs up to the preceding grapheme-cluster boundary)."""
    n = len(u)
    if n <= 70:
        return {"segments": 1, "units": n}
    bounds = _grapheme_bounds(text) if text is not None else None
    pos = 0
    count = 0
    while pos < n:
        nxt = min(pos + 67, n)
        if nxt < n:
            if bounds is not None and nxt not in bounds:
                b = nxt - 1
                while b > pos and b not in bounds:
                    b -= 1
                if b > pos:
                    nxt = b
                elif 0xD800 <= u[nxt - 1] <= 0xDBFF:
                    nxt -= 1
            elif bounds is None and 0xD800 <= u[nxt - 1] <= 0xDBFF:
                nxt -= 1
        pos = nxt
        count += 1
    return {"segments": count, "units": n}


def segment(s, mode="default"):
    """Count SMS segments for text s.

    mode: 'default'  -> GSM-7 default alphabet + extension table, else UCS-2
          'national' -> also allow the 13 national locking/single-shift tables

    Returns a dict with the same keys as the JS reference:
      GSM-7: encoding, table, segments, septets, lock, shift, udhSeptets
      UCS-2: encoding, segments, units
    """
    u = _units(s)
    best = _gsm_for(u, 0, 0)
    if mode == "national":
        for l in range(len(LOCKING)):
            if not LOCKING[l]:
                continue
            for sh in range(len(SHIFT)):
                if l == 0 and sh == 0:
                    continue
                r = _gsm_for(u, l, sh)
                if r and (not best or r["segments"] < best["segments"] or
                          (r["segments"] == best["segments"] and r["udhSeptets"] < best["udhSeptets"])):
                    best = r
    if best:
        if best["lock"] or best["shift"]:
            table = "%s/%s" % (TABLE_NAMES[best["lock"]], TABLE_NAMES[best["shift"]])
        else:
            table = "default"
        out = {"encoding": "GSM-7", "table": table}
        out.update(best)
        return out
    out = {"encoding": "UCS-2"}
    out.update(_ucs2(u, s))
    return out


def non_gsm_chars(s):
    """Characters (code points, in first-seen order) not representable in GSM-7
    default + extension: the "UCS-2 triggers"."""
    seen = {}
    u = _units(s)
    i, n = 0, len(u)
    while i < n:
        c = u[i]
        if 0xD800 <= c <= 0xDBFF and i + 1 < n and 0xDC00 <= u[i + 1] <= 0xDFFF:
            ch = chr(0x10000 + ((c - 0xD800) << 10) + (u[i + 1] - 0xDC00))
            seen.setdefault(ch, None)
            i += 2
            continue
        if not (c in _LOCK[0] or c in _SHIFT[0]):
            seen.setdefault(chr(c), None)
        i += 1
    return list(seen)


_PUNCT = [
    (re.compile("[‘’‚‛′]"), "'"),
    (re.compile("[“”„‟″]"), '"'),
    (re.compile("[‐‑‒–—―−]"), "-"),
    (re.compile("…"), "..."),
    (re.compile("[  -   　]"), " "),
    (re.compile("[​⁠﻿­]"), ""),
]


def normalize_punct(s):
    """Normalize typographic punctuation that phones/gateways routinely rewrite."""
    for rx, r in _PUNCT:
        s = rx.sub(r, s)
    return s


nonGsmChars = non_gsm_chars
normalizePunct = normalize_punct
