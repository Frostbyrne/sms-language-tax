// Ranked column chart: plain-SMS ratio per language (columns, series 1) with the fairsms ratio
// as a tick on each column (series 2). One y axis: segments relative to English. Hand-rolled SVG.
import { s, h, isNum, fmtRatio, fmtPct, fmtCompact } from './util.js';

const LEVELS = 3;
const M = { top: 20 + LEVELS * 15, right: 12, bottom: 34, left: 44 };
const H = 360;
const MIN_W = 760;
const LABEL_CHAR_W = 6.6;   // approx. width of a 12px label glyph
const LEVEL_H = 15;

function colPath(x, y0, w, y, r) {
  // Column with rounded data-end (top), square at the baseline.
  const hgt = y0 - y;
  if (hgt <= 0) return '';
  r = Math.min(r, w / 2, hgt);
  return `M${x},${y0}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y0}Z`;
}

export function createChart(el, rows, { notable = [], onSelect } = {}) {
  const data = rows.filter(r => isNum(r.ratio_art)).sort((a, b) => b.ratio_art - a.ratio_art || a.name.localeCompare(b.name));
  const hasCodec = data.some(r => isNum(r.ratio_codec_art));
  const n = data.length;
  const live = document.getElementById('chart-live');
  let selected = null, hover = -1, geom = null;

  const tip = h('div', { class: 'tooltip', role: 'presentation', 'aria-hidden': 'true' });

  function render() {
    const W = Math.max(MIN_W, Math.round(el.clientWidth || MIN_W));
    const iw = W - M.left - M.right, ih = H - M.top - M.bottom;
    const maxV = Math.max(...data.map(r => Math.max(r.ratio_art, isNum(r.ratio_codec_art) ? r.ratio_codec_art : 0)));
    const yMax = Math.ceil((maxV + 0.15) * 2) / 2;
    const y = v => M.top + ih - (v / yMax) * ih;
    const band = iw / n;
    const gap = Math.min(2, band * 0.35);
    const bw = Math.max(1, band - gap);
    const x = i => M.left + i * band + gap / 2;
    const y0 = y(0);
    geom = { W, band, x, y, bw, y0 };

    const svg = s('svg', {
      viewBox: `0 0 ${W} ${H}`, width: W, height: H, tabindex: 0, role: 'group',
      'aria-roledescription': 'chart',
      'aria-label': `Ranked column chart of SMS segments needed relative to English for ${n} languages, from ${data[0].name} at ${fmtRatio(data[0].ratio_art)} to ${data[n - 1].name} at ${fmtRatio(data[n - 1].ratio_art)}.${hasCodec ? ' Ticks show the ratio with the fairsms codec.' : ''} Use left and right arrow keys to step through languages, Enter to load one in the calculator. The same data is in the table below.`,
    });

    // Hover wash (behind marks).
    const wash = s('rect', { class: 'c-wash', y: M.top - 6, height: ih + 6, width: band, visibility: 'hidden' });
    svg.append(wash);

    // Grid + y ticks.
    const g = s('g', { 'aria-hidden': 'true' });
    for (let v = 0; v <= yMax + 1e-9; v += 0.5) {
      const yy = Math.round(y(v)) + 0.5;
      if (v > 0) g.append(s('line', { class: v === 1 ? 'c-ref' : 'c-grid', x1: M.left, x2: W - M.right, y1: yy, y2: yy }));
      g.append(s('text', { class: 'c-tick', x: M.left - 8, y: yy, dy: '0.32em', 'text-anchor': 'end' }, `${v % 1 ? v.toFixed(1) : v}×`));
    }
    svg.append(g);

    // Columns.
    const cols = s('g', { 'aria-hidden': 'true' });
    data.forEach((r, i) => cols.append(s('path', { class: 'c-bar' + (r.code === 'eng_Latn' ? ' c-bar-base' : ''), d: colPath(x(i), y0, bw, y(r.ratio_art), 4) })));
    svg.append(cols);

    // Baseline on top of columns.
    svg.append(s('line', { class: 'c-axis', x1: M.left, x2: W - M.right, y1: Math.round(y0) + 0.5, y2: Math.round(y0) + 0.5, 'aria-hidden': 'true' }));

    // Codec ticks.
    if (hasCodec) {
      const tk = s('g', { 'aria-hidden': 'true' });
      const tw = Math.max(bw + gap, 4);
      data.forEach((r, i) => {
        if (!isNum(r.ratio_codec_art)) return;
        tk.append(s('rect', { class: 'c-tick2', x: x(i) + bw / 2 - tw / 2, y: y(r.ratio_codec_art) - 1.5, width: tw, height: 3, rx: 1 }));
      });
      svg.append(tk);
    }

    // X-axis caption.
    svg.append(s('text', { class: 'c-tick', x: M.left, y: H - 10, 'aria-hidden': 'true' }, '← highest tax'));
    svg.append(s('text', { class: 'c-tick', x: M.left + iw / 2, y: H - 10, 'text-anchor': 'middle', 'aria-hidden': 'true' }, `${n} languages, ranked by plain-SMS ratio`));
    svg.append(s('text', { class: 'c-tick', x: W - M.right, y: H - 10, 'text-anchor': 'end', 'aria-hidden': 'true' }, 'lowest tax →'));

    // Selective direct labels with leader lines (notable languages + selection).
    const want = [...new Set([...notable, selected].filter(Boolean))];
    const items = want.map(code => {
      const i = data.findIndex(r => r.code === code);
      if (i < 0) return null;
      const r = data[i];
      const label = r.name.replace(/ \(.*\)$/, '');
      const cx = x(i) + bw / 2;
      const top = Math.min(y(r.ratio_art), isNum(r.ratio_codec_art) ? y(r.ratio_codec_art) : Infinity);
      return { i, r, cx, top, text: `${label} ${fmtRatio(r.ratio_art, 1)}`, sel: code === selected };
    }).filter(Boolean).sort((a, b) => a.cx - b.cx);
    const levels = new Array(LEVELS).fill(-Infinity); // per row: right edge of the last label
    const lab = s('g', { class: 'c-labels', 'aria-hidden': 'true' });
    for (const it of items) {
      const w = it.text.length * LABEL_CHAR_W;
      let anchor = 'middle', lx = it.cx - w / 2;
      if (lx < 2) { anchor = 'start'; lx = it.cx - 4; }
      if (lx + w > W - 2) { anchor = 'end'; lx = it.cx - w + 4; }
      // Labels live in a band above the plot, in up to LEVELS rows; leader lines drop to the mark.
      let lvl = levels.findIndex(edge => edge < lx - 10);
      if (lvl < 0) lvl = levels.indexOf(Math.min(...levels));
      levels[lvl] = lx + w;
      const ly = 14 + lvl * 15;
      const tx = anchor === 'middle' ? it.cx : anchor === 'start' ? it.cx - 4 : it.cx + 4;
      lab.append(s('line', { class: 'c-leader', x1: it.cx, x2: it.cx, y1: ly + 4, y2: it.top - 3 }));
      lab.append(s('circle', { class: 'c-dot', cx: it.cx, cy: it.top - 3, r: 2 }));
      lab.append(s('text', { class: 'c-label' + (it.sel ? ' c-label-sel' : ''), x: tx, y: ly, 'text-anchor': anchor }, it.text));
    }
    svg.append(lab);

    // Hit layer: whole plot height per band, larger than the mark.
    const hit = s('rect', { x: M.left, y: 0, width: iw, height: H - M.bottom + 10, fill: 'transparent', style: 'cursor:pointer' });
    svg.append(hit);
    const idxAt = ev => {
      const pt = svg.getBoundingClientRect();
      const px = (ev.clientX - pt.left) * (W / pt.width);
      return Math.max(0, Math.min(n - 1, Math.floor((px - M.left) / band)));
    };
    hit.addEventListener('pointermove', ev => setHover(idxAt(ev), false));
    hit.addEventListener('pointerdown', ev => setHover(idxAt(ev), false));
    hit.addEventListener('pointerleave', () => setHover(-1));
    hit.addEventListener('click', ev => { const i = idxAt(ev); onSelect?.(data[i].code); });
    svg.addEventListener('keydown', ev => {
      let i = hover < 0 ? (selected ? data.findIndex(r => r.code === selected) : 0) : hover;
      if (ev.key === 'ArrowRight') i = Math.min(n - 1, i + 1);
      else if (ev.key === 'ArrowLeft') i = Math.max(0, i - 1);
      else if (ev.key === 'Home') i = 0;
      else if (ev.key === 'End') i = n - 1;
      else if (ev.key === 'PageDown') i = Math.min(n - 1, i + 10);
      else if (ev.key === 'PageUp') i = Math.max(0, i - 10);
      else if (ev.key === 'Enter' || ev.key === ' ') { if (hover >= 0) onSelect?.(data[hover].code); ev.preventDefault(); return; }
      else if (ev.key === 'Escape') { setHover(-1); return; }
      else return;
      ev.preventDefault();
      setHover(i, true);
    });
    svg.addEventListener('blur', () => setHover(-1));

    el.replaceChildren(svg, tip);
    geom.wash = wash;
    if (hover >= 0) setHover(hover);
  }

  function setHover(i, announce) {
    hover = i;
    const { wash } = geom;
    if (i < 0) { wash.setAttribute('visibility', 'hidden'); tip.classList.remove('on'); return; }
    const r = data[i];
    wash.setAttribute('x', geom.x(i) - (geom.band - geom.bw) / 2);
    wash.setAttribute('width', geom.band);
    wash.setAttribute('visibility', 'visible');
    const rows = [
      h('div', { class: 'tt-name' }, r.name, ' ', h('span', { class: 'mono', style: 'color:var(--muted);font-weight:400' }, r.code)),
      h('div', { class: 'tt-row' }, h('i', { class: 'lkey', style: 'background:var(--series-1)' }), h('b', {}, fmtRatio(r.ratio_art)), h('span', {}, 'plain SMS')),
    ];
    if (hasCodec) rows.push(h('div', { class: 'tt-row' }, h('i', { class: 'lkey', style: 'background:var(--series-2)' }),
      h('b', {}, fmtRatio(r.ratio_codec_art)), h('span', {}, 'with fairsms')));
    rows.push(h('div', { class: 'tt-meta' }, `Rank ${i + 1} of ${n} · ${fmtPct(r.ucs2_frac)} of messages UCS-2${isNum(r.speakers) ? ` · ${fmtCompact(r.speakers)} speakers` : ''}`));
    tip.replaceChildren(...rows);
    tip.classList.add('on');
    // Position relative to the chart box (CSS px).
    const box = el.getBoundingClientRect();
    const scale = box.width / geom.W;
    const cx = (geom.x(i) + geom.bw / 2) * scale;
    const tw = tip.offsetWidth || 180;
    let left = cx + 12;
    if (left + tw > box.width - 4) left = cx - tw - 12;
    tip.style.left = `${Math.max(4, left)}px`;
    tip.style.top = `${Math.max(4, geom.y(r.ratio_art) * scale - 20)}px`;
    if (announce && live) live.textContent = `${r.name}: ${fmtRatio(r.ratio_art)} plain${hasCodec ? `, ${fmtRatio(r.ratio_codec_art)} with fairsms` : ''}. Rank ${i + 1} of ${n}.`;
  }

  let raf = 0;
  const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); });
  ro.observe(el);
  render();

  return {
    hasCodec,
    select(code) { selected = code; render(); },
  };
}
