// Sortable, searchable leaderboard table.
import { h, isNum, fmtRatio, fmtPct, fmtCompact, showChar, codepoint } from './util.js';

const COLS = [
  { key: 'rank', label: '#', num: true, title: 'Rank by plain-SMS ratio (1 = highest tax)' },
  { key: 'name', label: 'Language', title: 'FLORES-200 language and code' },
  { key: 'script', label: 'Script', title: 'ISO 15924 script code' },
  { key: 'speakers', label: 'Speakers', num: true, fmt: v => (v > 0 ? fmtCompact(v) : '—'), title: 'Estimated speakers' },
  { key: 'ratio_art', label: 'Plain SMS', num: true, bar: 's1', fmt: fmtRatio, title: 'Segments vs English, multi-sentence messages (headline metric)' },
  { key: 'ratio_sent', label: 'Per sentence', num: true, fmt: fmtRatio, title: 'Segments vs English when each sentence is its own message' },
  { key: 'ratio_nat_art', label: 'National tables', num: true, fmt: fmtRatio, title: 'If 3GPP national language shift tables were deployed' },
  { key: 'ratio_strip_art', label: 'Diacritics stripped', num: true, fmt: fmtRatio, title: 'If diacritics were stripped (lossy: changes the text)' },
  { key: 'ratio_codec_art', label: 'With fairsms', num: true, bar: 's2', fmt: fmtRatio, title: 'Segments with the fairsms codec, relative to English plain SMS' },
  { key: 'codec_saving_art', label: 'fairsms saving', num: true, fmt: v => fmtPct(v), title: 'Segments saved by fairsms vs plain SMS in the same language' },
  { key: 'ucs2_frac', label: 'UCS‑2 msgs', num: true, fmt: v => fmtPct(v), title: 'Share of messages forced into UCS-2' },
  { key: 'triggers', label: 'Top UCS‑2 triggers', sortable: false, title: 'Most frequent characters that force UCS-2' },
];

export function createTable(rows, { onSelect } = {}) {
  const head = document.getElementById('lb-head'), body = document.getElementById('lb-body');
  const search = document.getElementById('lb-search'), count = document.getElementById('lb-count');
  const hasCodec = rows.some(r => isNum(r.ratio_codec_art));
  const cols = COLS.filter(c => hasCodec || !['ratio_codec_art', 'codec_saving_art'].includes(c.key));
  const ranked = [...rows].sort((a, b) => (b.ratio_art ?? -1) - (a.ratio_art ?? -1));
  ranked.forEach((r, i) => { r.rank = i + 1; });
  const maxRatio = Math.max(...rows.flatMap(r => [r.ratio_art, r.ratio_codec_art].filter(isNum)));
  let sortKey = 'ratio_art', dir = -1, selected = null;

  // Header.
  for (const c of cols) {
    const th = h('th', { scope: 'col', class: c.num ? 'num' : null, title: c.title });
    if (c.sortable === false) th.textContent = c.label;
    else th.append(h('button', { type: 'button', onclick: () => sortBy(c.key) }, c.label, h('span', { class: 'arrow', 'aria-hidden': 'true' }, '↕')));
    th.dataset.key = c.key;
    head.append(th);
  }

  function cell(r, c) {
    const v = r[c.key];
    if (c.key === 'name') {
      return h('td', { class: 'lang' }, h('button', {
        type: 'button', class: 'linkish', title: `Load ${r.name} in the calculator`,
        onclick: () => onSelect?.(r.code),
      }, r.name), h('small', {}, r.code));
    }
    if (c.key === 'triggers') {
      const t = Array.isArray(v) ? v.slice(0, 6) : [];
      const td = h('td', { class: 'trig' });
      if (!t.length) td.append(h('span', { class: 'na' }, '—'));
      for (const [ch, n] of t) td.append(h('span', { title: `${codepoint(ch)} × ${n.toLocaleString('en-US')}` }, showChar(ch)), ' ');
      return td;
    }
    if (c.num) {
      const txt = c.fmt ? c.fmt(v) : (isNum(v) ? String(v) : '—');
      if (!isNum(v)) return h('td', { class: 'num na' }, '—');
      if (c.bar) {
        return h('td', { class: 'num' }, h('span', { class: `cellbar ${c.bar}` }, txt,
          h('i', { style: `width:${Math.max(2, (v / maxRatio) * 64).toFixed(1)}px`, 'aria-hidden': 'true' })));
      }
      return h('td', { class: 'num' }, txt);
    }
    return h('td', {}, v ?? '—');
  }

  function render() {
    const q = search.value.trim().toLowerCase();
    let list = rows.filter(r => !q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || (r.script || '').toLowerCase().includes(q));
    list = list.sort((a, b) => {
      const x = a[sortKey], y = b[sortKey];
      const nx = x == null || (typeof x === 'number' && !Number.isFinite(x)), ny = y == null || (typeof y === 'number' && !Number.isFinite(y));
      if (nx || ny) return nx === ny ? a.rank - b.rank : nx ? 1 : -1; // missing values always last
      if (typeof x === 'string') return dir * x.localeCompare(y, 'en');
      return dir * (x - y) || a.rank - b.rank;
    });
    body.replaceChildren(...list.map(r => {
      const tr = h('tr', { 'data-code': r.code, class: [r.code === 'eng_Latn' ? 'is-base' : '', r.code === selected ? 'is-sel' : ''].join(' ').trim() || null });
      for (const c of cols) tr.append(cell(r, c));
      return tr;
    }));
    count.textContent = q ? `${list.length} of ${rows.length} languages` : `${rows.length} languages`;
    for (const th of head.children) {
      if (th.dataset.key === sortKey) { th.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending'); th.querySelector('.arrow').textContent = dir > 0 ? '↑' : '↓'; }
      else { th.removeAttribute('aria-sort'); const a = th.querySelector('.arrow'); if (a) a.textContent = '↕'; }
    }
  }

  function sortBy(key) {
    if (sortKey === key) dir = -dir;
    else { sortKey = key; dir = ['name', 'script', 'rank'].includes(key) ? 1 : -1; }
    render();
  }

  search.addEventListener('input', render);
  render();
  return {
    select(code) {
      selected = code;
      for (const tr of body.children) tr.classList.toggle('is-sel', tr.dataset.code === code);
    },
  };
}
