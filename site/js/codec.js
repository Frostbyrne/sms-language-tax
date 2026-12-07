// fairsms codec: context-mixing compressor with per-language priors, packed into GSM-7-safe text.
// Integer-only arithmetic => bit-identical encode/decode on every JS engine.
// Format: [2 header chars: version(3b) | model id(10b) | reserved] + base-K digits of the coded bitstream.

const SQ = new Int32Array(4096); // squash table over stretch domain [-2047, 2047]
for (let i = 0; i < 4096; i++) {
  const x = (i - 2048) / 256; // stretch units: 8 bits fractional
  SQ[i] = Math.max(1, Math.min(65535, Math.round(65536 / (1 + Math.exp(-x)))));
}
function squash(d) { // d in stretch units (x256), returns 16-bit prob
  if (d > 2047) d = 2047; if (d < -2047) d = -2047;
  return SQ[d + 2048];
}
const ST = new Int16Array(4096); // stretch of 12-bit prob
for (let i = 0; i < 4096; i++) {
  const p = (i + 0.5) / 4096;
  ST[i] = Math.max(-2047, Math.min(2047, Math.round(Math.log(p / (1 - p)) * 256)));
}
const stretch = p16 => ST[p16 >>> 4];

export const ORDERS = [1, 2, 3, 4, 5, 6];
const NIN = ORDERS.length + 3; // + order0, word ctx, bias

function hash32(a, b) { // deterministic 32-bit mix
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 13;
  return h >>> 0;
}

export class Model {
  constructor(bits = 16) {
    this.bits = bits; this.mask = (1 << bits) - 1;
    const n = ORDERS.length + 1; // hashed orders + word
    this.p = new Uint16Array(n << bits).fill(32768);
    this.n = new Uint8Array(n << bits);
    this.o0p = new Uint16Array(256).fill(32768); this.o0n = new Uint8Array(256);
    this.w = new Int32Array(256 * NIN).fill(Math.round(65536 * 0.3));
    this.apm = new Uint16Array(1024 * 33); // APM: hash(c1,c0) x 33 buckets
    for (let c = 0; c < 1024; c++) for (let j = 0; j < 33; j++) this.apm[c * 33 + j] = squash((j - 16) * 128);
    this.hist = new Uint8Array(8); this.word = 0;
    this.c0 = 1; this.base = new Uint32Array(n); this.idx = new Int32Array(n);
    this.st = new Int32Array(NIN); this.pr = 32768; this.pmix = 32768; this.apmIdx = 0; this.apmW = 0;
    this._ctx();
  }
  _ctx() { // per-byte context hashes
    const h = this.hist;
    let acc = 0, k = 0;
    for (let i = 0; i < ORDERS.length; i++) {
      while (k < ORDERS[i]) { acc = hash32(acc + k * 0x1000193, h[k]); k++; }
      this.base[i] = hash32(acc, ORDERS[i]);
    }
    this.base[ORDERS.length] = hash32(this.word, 0xabcdef);
  }
  predict() {
    const c0 = this.c0, sh = this.bits, m = this.mask;
    const nh = ORDERS.length + 1;
    let i;
    for (i = 0; i < nh; i++) {
      const ix = (i << sh) | ((this.base[i] + Math.imul(c0, 0x2f0b3c55)) >>> 0 & m) ;
      this.idx[i] = ix; this.st[i] = stretch(this.p[ix]);
    }
    this.st[nh] = stretch(this.o0p[c0]);
    this.st[nh + 1] = 256; // bias
    const wb = c0 * NIN; let dot = 0;
    for (i = 0; i < NIN; i++) dot += this.st[i] * this.w[wb + i];
    let d = Math.trunc(dot / 65536);
    this.pmix = squash(d);
    // APM on order-1 context (previous byte) with interpolation
    d = Math.max(-2047, Math.min(2047, d));
    const pos = (d + 2048) * 32; const j = pos >>> 12, wgt = pos & 4095;
    const base = (hash32(this.hist[0], c0) & 1023) * 33;
    this.apmIdx = base + j; this.apmW = wgt;
    const pa = (this.apm[base + j] * (4096 - wgt) + this.apm[base + j + 1] * wgt) >>> 12;
    let p = (this.pmix + 3 * pa) >>> 2;
    if (p < 32) p = 32; if (p > 65504) p = 65504;
    this.pr = p; return p;
  }
  update(bit) {
    const nh = ORDERS.length + 1;
    // mixer
    const err = ((bit << 16) - this.pmix); // 16-bit scaled error
    const wb = this.c0 * NIN;
    for (let i = 0; i < NIN; i++) this.w[wb + i] += Math.trunc(this.st[i] * err / 4096 * 3 / 16) ;
    // counters with adaptive rate
    for (let i = 0; i < nh; i++) this._upd(this.p, this.n, this.idx[i], bit);
    this._upd(this.o0p, this.o0n, this.c0, bit);
    // APM
    const t = bit ? 65535 : 0, a = this.apm, j = this.apmIdx;
    a[j] += Math.trunc((t - a[j]) * (4096 - this.apmW) / 4096 / 64);
    a[j + 1] += Math.trunc((t - a[j + 1]) * this.apmW / 4096 / 64);
    this.c0 = (this.c0 << 1) | bit;
    if (this.c0 >= 256) {
      const c = this.c0 & 255; this.c0 = 1;
      this.hist.copyWithin(1, 0, 7); this.hist[0] = c;
      const isWord = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c >= 128;
      this.word = isWord ? hash32(this.word, c | 0x100) : 0;
      this._ctx();
    }
  }
  _upd(P, N, i, bit) {
    const n = N[i]; const lim = 60;
    const p = P[i];
    const target = bit ? 65535 : 0;
    P[i] = p + Math.trunc((target - p) * 2 / (2 * n + 3));
    if (n < lim) N[i] = n + 1;
  }
  learn(bytes) { for (const c of bytes) for (let b = 7; b >= 0; b--) { this.predict(); this.update((c >> b) & 1); } }
  resetHistory() { this.hist.fill(0); this.word = 0; this.c0 = 1; this._ctx(); }
  // snapshot = full state; restore copies it
  serialize() {
    const parts = [this.p, this.n, this.o0p, this.o0n, this.w, this.apm];
    let len = 4; for (const x of parts) len += x.byteLength;
    const out = new Uint8Array(len); new DataView(out.buffer).setUint32(0, this.bits, true);
    let o = 4; for (const x of parts) { out.set(new Uint8Array(x.buffer, x.byteOffset, x.byteLength), o); o += x.byteLength; }
    return out;
  }
  static deserialize(buf) {
    const bits = new DataView(buf.buffer, buf.byteOffset).getUint32(0, true);
    const m = new Model(bits); let o = buf.byteOffset + 4;
    for (const k of ['p', 'n', 'o0p', 'o0n', 'w', 'apm']) {
      const x = m[k]; const src = new Uint8Array(buf.buffer, o, x.byteLength);
      new Uint8Array(x.buffer).set(src); o += x.byteLength;
    }
    m.resetHistory(); return m;
  }
  clone() {
    const m = Object.create(Model.prototype);
    for (const [k, v] of Object.entries(this)) m[k] = ArrayBuffer.isView(v) ? v.slice() : v;
    m.resetHistory(); return m;
  }
}

// --- binary arithmetic coder emitting/consuming individual bits (32-bit range, 16-bit probs) ---
class Encoder {
  constructor() { this.x1 = 0; this.x2 = 0xffffffff; this.bits = []; }
  encode(bit, p16) { // p16 = P(bit==1)
    const r = this.x2 - this.x1;
    const xmid = this.x1 + Math.floor(r / 65536) * p16 + Math.floor(((r % 65536) * p16) / 65536);
    if (bit) this.x2 = xmid; else this.x1 = xmid + 1;
    while (((this.x1 ^ this.x2) & 0x80000000) === 0) {
      this.bits.push(this.x2 >>> 31);
      this.x1 = (this.x1 << 1) >>> 0; this.x2 = ((this.x2 << 1) | 1) >>> 0;
    }
  }
  finish() { this.bits.push(1); return this.bits; } // x1 < 0x80000000 <= x2 => "1" + zeros lies in range
}
class Decoder {
  constructor(bits) { this.b = bits; this.pos = 0; this.x1 = 0; this.x2 = 0xffffffff; this.x = 0; for (let i = 0; i < 32; i++) this.x = ((this.x << 1) | this._bit()) >>> 0; }
  _bit() { return this.pos < this.b.length ? this.b[this.pos++] : 0; }
  decode(p16) {
    const r = this.x2 - this.x1;
    const xmid = this.x1 + Math.floor(r / 65536) * p16 + Math.floor(((r % 65536) * p16) / 65536);
    const bit = this.x <= xmid ? 1 : 0;
    if (bit) this.x2 = xmid; else this.x1 = xmid + 1;
    while (((this.x1 ^ this.x2) & 0x80000000) === 0) {
      this.x1 = (this.x1 << 1) >>> 0; this.x2 = ((this.x2 << 1) | 1) >>> 0; this.x = ((this.x << 1) | this._bit()) >>> 0;
    }
    return bit;
  }
}

// --- GSM-7 safe alphabet: default-table chars minus @ (0x00, NUL issues), LF, CR, ESC, space ---
import { LOCKING } from './gsm_tables.js';
export const ALPHABET = [...LOCKING[0]].filter((c, i) => ![0x00, 0x0a, 0x0d, 0x1b, 0x20].includes(i));
export const K = BigInt(ALPHABET.length);
const AIDX = new Map(ALPHABET.map((c, i) => [c, i]));

function bitsToText(bits) {
  let v = 1n; for (const b of bits) v = (v << 1n) | BigInt(b); // leading sentinel 1
  const out = []; while (v > 0n) { out.push(ALPHABET[Number(v % K)]); v /= K; }
  return out.reverse().join('');
}
function textToBits(s) {
  let v = 0n; for (const c of s) { const d = AIDX.get(c); if (d === undefined) throw new Error('bad char ' + c); v = v * K + BigInt(d); }
  const bits = v.toString(2).slice(1); return [...bits].map(Number);
}

const enc8 = new TextEncoder(), dec8 = new TextDecoder();
const EOS_BITS = 1; // per-byte continuation flag coded with its own adaptive model

// Encode: prior Model is cloned (never mutated). Each byte preceded by a coded "more" flag.
export function compressBits(text, prior) {
  const m = prior.clone(); const e = new Encoder(); const bytes = enc8.encode(text);
  let pm = 64000; // P(more) adaptive
  for (let i = 0; i <= bytes.length; i++) {
    const more = i < bytes.length ? 1 : 0;
    e.encode(more, pm); pm += more ? (65535 - pm) >> 5 : -(pm >> 5); if (pm < 512) pm = 512;
    if (!more) break;
    const c = bytes[i];
    for (let b = 7; b >= 0; b--) { const bit = (c >> b) & 1; e.encode(bit, m.predict()); m.update(bit); }
  }
  return e.finish();
}
export function decompressBits(bits, prior) {
  const m = prior.clone(); const d = new Decoder(bits); const out = [];
  let pm = 64000;
  for (;;) {
    const more = d.decode(pm); pm += more ? (65535 - pm) >> 5 : -(pm >> 5); if (pm < 512) pm = 512;
    if (!more) break;
    let c = 0; for (let b = 0; b < 8; b++) { const bit = d.decode(m.predict()); m.update(bit); c = (c << 1) | bit; }
    out.push(c);
  }
  return dec8.decode(new Uint8Array(out));
}

export const VERSION = 1;
export function encodeMessage(text, prior, modelId) {
  const hdr = (VERSION << 10) | modelId; // 13 bits < 123^2
  const h = ALPHABET[Math.floor(hdr / ALPHABET.length)] + ALPHABET[hdr % ALPHABET.length];
  return h + bitsToText(compressBits(text, prior));
}
export function parseHeader(s) {
  const hdr = AIDX.get(s[0]) * ALPHABET.length + AIDX.get(s[1]);
  return { version: hdr >> 10, modelId: hdr & 1023 };
}
export function decodeMessage(s, prior) { return decompressBits(textToBits(s.slice(2)), prior); }
