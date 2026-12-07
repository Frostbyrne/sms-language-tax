// Exact SMS segmentation per 3GPP TS 23.038 / 23.040, mirroring AOSP GsmAlphabet logic.
import { LOCKING, SHIFT, TABLE_NAMES } from './gsm_tables.js';

const MAX_SEPTETS = 160, UDH_LEN = 1, UDH_ONE = 4, UDH_TWO = 7, UDH_CONCAT = 6;
const ESC = 0x1b;
const lockMaps = LOCKING.map(t => { const m = new Map(); for (let j = 0; j < t.length; j++) if (j !== ESC) m.set(t.charCodeAt(j), j); return m; });
const shiftMaps = SHIFT.map(t => { const m = new Map(); for (let j = 0; j < t.length; j++) { const c = t.charCodeAt(j); if (c !== 0x20 && j !== ESC) m.set(c, j); } return m; });
// Android excludes Turkish lock+Turkish shift? No: excludes pairs that are never optimal; we evaluate all pairs (superset, harmless).

// septet cost per UTF-16 unit for a (lock, shift) pair, or -1 if unencodable
function costs(s, lock, shift) {
  const L = lockMaps[lock], S = shiftMaps[shift];
  const out = new Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (L.has(c)) out[i] = 1; else if (S.has(c)) out[i] = 2; else return null;
  }
  return out;
}

// greedy split of a per-char cost array into segments of capacity cap; returns segment count
function splitCount(cost, cap) {
  let n = 1, used = 0;
  for (const c of cost) { if (used + c > cap) { n++; used = 0; } used += c; }
  return n;
}

function gsmFor(s, lock, shift) {
  const cost = costs(s, lock, shift);
  if (!cost) return null;
  const septets = cost.reduce((a, b) => a + b, 0);
  let udh = lock && shift ? UDH_LEN + UDH_TWO : (lock || shift) ? UDH_LEN + UDH_ONE : 0;
  if (septets + udh <= MAX_SEPTETS) return { segments: 1, septets, lock, shift, udhSeptets: udh };
  if (udh === 0) udh = UDH_LEN;
  udh += UDH_CONCAT;
  return { segments: splitCount(cost, MAX_SEPTETS - udh), septets, lock, shift, udhSeptets: udh };
}

// UCS-2 splitting mirrors AOSP SmsMessageBase.findNextUnicodePosition: each part holds up to 67 UTF-16 units and,
// if that position is not a grapheme-cluster boundary (ICU BreakIterator), the split backs up to the preceding boundary.
const graphemes = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('und', { granularity: 'grapheme' }) : null;
function ucs2(s) {
  const units = s.length;
  if (units <= 70) return { segments: 1, units };
  let bounds = null;
  if (graphemes) { bounds = new Uint8Array(units + 1); for (const g of graphemes.segment(s)) bounds[g.index] = 1; bounds[units] = 1; }
  let pos = 0, n = 0;
  while (pos < units) {
    let next = Math.min(pos + 67, units);
    if (next < units) {
      if (bounds && !bounds[next]) {
        let b = next - 1; while (b > pos && !bounds[b]) b--;
        if (b > pos) next = b;
        else if (s.charCodeAt(next - 1) >= 0xd800 && s.charCodeAt(next - 1) <= 0xdbff) next -= 1;
      } else if (!bounds && s.charCodeAt(next - 1) >= 0xd800 && s.charCodeAt(next - 1) <= 0xdbff) next -= 1;
    }
    pos = next; n++;
  }
  return { segments: n, units };
}

/**
 * Count SMS segments for text s.
 * mode: 'default'  -> GSM-7 default alphabet + extension table, else UCS-2 (what most networks/phones do)
 *       'national' -> also allow the 13 national locking/single-shift tables (best case, rarely deployed)
 */
export function segment(s, mode = 'default') {
  let best = gsmFor(s, 0, 0);
  if (mode === 'national') {
    for (let l = 0; l < LOCKING.length; l++) {
      if (!LOCKING[l].length) continue;
      for (let sh = 0; sh < SHIFT.length; sh++) {
        if (l === 0 && sh === 0) continue;
        const r = gsmFor(s, l, sh);
        if (r && (!best || r.segments < best.segments || (r.segments === best.segments && r.udhSeptets < best.udhSeptets))) best = r;
      }
    }
  }
  if (best) return { encoding: 'GSM-7', table: best.lock || best.shift ? `${TABLE_NAMES[best.lock]}/${TABLE_NAMES[best.shift]}` : 'default', ...best };
  return { encoding: 'UCS-2', ...ucs2(s) };
}

// Characters in s not representable in GSM-7 default + extension (the "UCS-2 triggers")
export function nonGsmChars(s) {
  const out = new Set();
  for (const ch of s) { const c = ch.charCodeAt(0); if (ch.length > 1 || !(lockMaps[0].has(c) || shiftMaps[0].has(c))) out.add(ch); }
  return [...out];
}

// Typographic punctuation that phones/gateways routinely normalize; linguistically neutral.
const PUNCT = [[/[‘’‚‛′]/g, "'"], [/[“”„‟″]/g, '"'], [/[‐‑‒–—―−]/g, '-'],
  [/…/g, '...'], [/[  -   　]/g, ' '], [/[​⁠﻿­]/g, '']];
export function normalizePunct(s) { for (const [re, r] of PUNCT) s = s.replace(re, r); return s; }
