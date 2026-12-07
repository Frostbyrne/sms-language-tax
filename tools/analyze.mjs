// Run SMS segmentation over all FLORES-200 devtest languages.
import fs from 'fs';
import { segment, nonGsmChars, normalizePunct } from '../src/sms.js';
const root = process.argv[2], out = process.argv[3];
const dir = `${root}/devtest`;
const meta = fs.readFileSync(`${root}/metadata_devtest.tsv`, 'utf8').trim().split('\n').slice(1).map(l => l.split('\t')[0]);
// article groups = runs of consecutive identical URL
const groups = []; meta.forEach((u, i) => { if (i && meta[i - 1] === u) groups[groups.length - 1].push(i); else groups.push([i]); });
const strip = s => s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
const res = {};
const [SI, SN] = (process.env.SHARD || '0/1').split('/').map(Number);
for (const f of fs.readdirSync(dir).sort().filter((_, i) => i % SN === SI)) {
  const r0 = {};
  const code = f.replace('.devtest', '');
  const rawS = fs.readFileSync(`${dir}/${f}`, 'utf8').replace(/\n$/, '').split('\n'); const sents = rawS.map(normalizePunct);
  r0.seg_raw_sent = rawS.reduce((a, m) => a + segment(m).segments, 0);
  if (sents.length !== meta.length) throw new Error(code);
  const arts = groups.map(g => g.map(i => sents[i]).join(' '));
  const r = { ...r0, code, n_sent: sents.length, n_art: arts.length, chars: 0, utf16: 0, utf8: 0 };
  for (const s of sents) { r.chars += [...s].length; r.utf16 += s.length; r.utf8 += Buffer.byteLength(s); }
  for (const [unit, msgs] of [['sent', sents], ['art', arts]]) {
    for (const mode of ['default', 'national']) {
      let seg = 0, ucs = 0; const tables = {};
      for (const m of msgs) { const x = segment(m, mode); seg += x.segments; if (x.encoding === 'UCS-2') ucs++; else if (x.table !== 'default') tables[x.table] = (tables[x.table] || 0) + 1; }
      r[`seg_${mode}_${unit}`] = seg; r[`ucs2_frac_${mode}_${unit}`] = ucs / msgs.length;
      if (mode === 'national' && Object.keys(tables).length) r[`tables_${unit}`] = tables;
    }
    let seg = 0; for (const m of msgs) seg += segment(strip(m)).segments; r[`seg_strip_${unit}`] = seg;
  }
  // triggers: non-GSM chars by frequency, and per-sentence count of trigger chars
  const freq = {}; const perMsg = [];
  for (const s of sents) { let k = 0; for (const ch of s) { if (nonGsmChars(ch).length) { freq[ch] = (freq[ch] || 0) + 1; k++; } } perMsg.push(k); }
  r.triggers = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 12);
  r.trigger_char_frac = perMsg.reduce((a, b) => a + b, 0) / r.chars;
  r.sent_ucs2_le3 = perMsg.filter(k => k > 0 && k <= 3).length / sents.length; // pushed into UCS-2 by <=3 chars
  const st = sents.map(strip).join(''); const orig = sents.join('');
  r.strip_changed_frac = [...orig].length ? [...orig].filter((c, i) => false).length : 0;
  let changed = 0; for (const s of sents) { const a = [...s], b = [...strip(s)]; changed += Math.abs(a.length - b.length); }
  r.strip_charloss = changed / r.chars; // rough: fraction of codepoints removed by stripping marks (precomposed->decomposed counted)
  res[code] = r;
}
fs.writeFileSync(out, JSON.stringify(res));

