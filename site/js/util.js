// Small shared helpers: formatting, DOM building, character display.

export const isNum = v => typeof v === 'number' && Number.isFinite(v);

export function fmtRatio(v, digits = 2) { return isNum(v) ? `${v.toFixed(digits)}×` : '—'; }
export function fmtPct(v, digits = 0) { return isNum(v) ? `${(v * 100).toFixed(digits)}%` : '—'; }
export function fmtInt(v) { return isNum(v) ? Math.round(v).toLocaleString('en-US') : '—'; }
export function fmtCompact(v) {
  if (!isNum(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(a >= 1e10 ? 0 : 1)}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K`;
  return String(Math.round(v));
}
export function median(xs) {
  const a = xs.filter(isNum).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
export function plural(n, one, many = one + 's') { return `${n === 1 ? one : many}`; }

/** h('div', {class: 'x', onclick: fn}, 'text', child) - children are text (safe) or nodes. */
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

const SVGNS = 'http://www.w3.org/2000/svg';
export function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
  for (const c of kids.flat()) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

export function codepoint(ch) { return 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'); }

/** Make a character visible on its own: combining marks get a dotted circle, invisibles get a label. */
export function showChar(ch) {
  if (/^\p{M}$/u.test(ch)) return '◌' + ch;
  if (/^[\p{Cf}\p{Zs}\p{Cc}\p{Zl}\p{Zp}]$/u.test(ch)) return '·';
  return ch;
}

export function debounce(fn, ms) {
  let t = 0;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
