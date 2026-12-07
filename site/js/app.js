// Entry point: loads data, fills the hero, wires calculator, chart, table and findings together.
import { initCalculator } from './calc.js';
import { createChart } from './chart.js';
import { createTable } from './table.js';
import { h, isNum, fmtRatio, fmtCompact, median } from './util.js';

const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); });

const NOTABLE = ['eng_Latn', 'spa_Latn', 'rus_Cyrl', 'hin_Deva', 'tam_Taml', 'mya_Mymr', 'zho_Hans', 'yor_Latn'];
const THRESHOLD = 1.5;

function shortName(r) { return r.name.replace(/ \(.*\)$/, ''); }

function fillHero(rows) {
  const taxed = rows.filter(r => isNum(r.ratio_art) && r.ratio_art >= THRESHOLD && r.code !== 'eng_Latn');
  const dbl = rows.filter(r => isNum(r.ratio_art) && r.ratio_art >= 2);
  const speakers = taxed.reduce((a, r) => a + (isNum(r.weight) ? r.weight : (isNum(r.speakers) ? r.speakers : 0)), 0);
  const top = [...rows].filter(r => isNum(r.ratio_art)).sort((a, b) => b.ratio_art - a.ratio_art)[0];
  const others = rows.filter(r => r.code !== 'eng_Latn');
  const med = median(others.map(r => r.ratio_art));

  document.getElementById('hero-n').textContent = taxed.length;
  document.getElementById('hero-txt').textContent =
    `of ${rows.length} languages pay at least ${THRESHOLD}× what English pays to send the same text message.`;

  const tiles = [
    { label: 'Typical language pays', value: fmtRatio(med, 2), note: `median across ${others.length} non-English languages` },
    { label: 'Pay double or more', value: `${dbl.length}`, note: `languages at ≥2× the English cost` },
    { label: `Speakers paying ≥${THRESHOLD}×`, value: fmtCompact(speakers), note: 'L1+L2 speaker estimates (CLDR); multilinguals counted per language' },
    { label: 'Highest tax', value: fmtRatio(top.ratio_art, 2), note: `${shortName(top)} (${top.code})` },
  ];
  const withCodec = others.filter(r => isNum(r.ratio_codec_art));
  if (withCodec.length) {
    const cm = median(withCodec.map(r => r.ratio_codec_art));
    const under = withCodec.filter(r => r.ratio_codec_art < THRESHOLD).length;
    tiles.push({ label: 'Typical cost with fairsms', value: fmtRatio(cm, 2), note: `median; ${under} of ${withCodec.length} languages under ${THRESHOLD}×` });
  }
  document.getElementById('hero-tiles').replaceChildren(...tiles.map(t =>
    h('div', { class: 'tile' }, h('div', { class: 'label' }, t.label), h('div', { class: 'value' }, t.value), h('div', { class: 'note' }, t.note))));

  const sub = document.getElementById('lb-sub');
  sub.textContent = withCodec.length
    ? `Ticks show the same content sent with fairsms, still relative to English plain SMS.`
    : `fairsms results will appear here once all models are evaluated.`;
}

async function loadFindings() {
  const box = document.getElementById('findings-content');
  try {
    const r = await fetch('findings.html', { cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    box.innerHTML = await r.text(); // same-origin, author-controlled content
  } catch (e) {
    box.replaceChildren(h('p', { class: 'hint' }, `Findings could not be loaded (${e.message}).`));
  }
}

function initTheme() {
  const btn = document.getElementById('theme-toggle');
  const root = document.documentElement;
  const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const sync = () => { btn.setAttribute('aria-pressed', String(isDark())); btn.title = isDark() ? 'Switch to light mode' : 'Switch to dark mode'; };
  btn.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch {}
    sync();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', sync);
  sync();
}

async function main() {
  initTheme();
  loadFindings();
  let rows, examples;
  try {
    [rows, examples] = await Promise.all([getJSON('data/summary.json'), getJSON('data/examples.json')]);
  } catch (e) {
    document.getElementById('hero-txt').replaceChildren(h('span', { class: 'load-error' }, `Could not load data: ${e.message}`));
    throw e;
  }
  rows = rows.filter(r => r && r.code && r.name);
  fillHero(rows);

  let chart, table;
  const select = (code, from) => {
    chart?.select(code);
    table?.select(code);
    if (from !== 'calc') calc.setLang(code);
  };
  const calc = initCalculator({ rows, examples, onLangChange: code => select(code, 'calc') });
  chart = createChart(document.getElementById('chart'), rows, {
    notable: NOTABLE,
    onSelect: code => { select(code); document.getElementById('try').scrollIntoView({ block: 'start' }); },
  });
  if (!chart.hasCodec) document.getElementById('legend-codec').hidden = true;
  table = createTable(rows, {
    onSelect: code => { select(code); document.getElementById('try').scrollIntoView({ block: 'start' }); },
  });

  // Start with a striking example: ?lang=xxx_Xxxx in the URL, else Spanish.
  const q = new URLSearchParams(location.search).get('lang');
  const start = q && examples.texts[q] ? q : 'spa_Latn';
  calc.start(start);
  select(start, 'calc');
}

main();
