// Lossy "smart encoding" baseline: strip combining marks and transliterate common non-GSM Latin letters.
import fs from 'fs';
import { segment, normalizePunct } from '../src/sms.js';
const D = process.argv[2];
const MAP = { 'đ': 'd', 'Đ': 'D', 'ł': 'l', 'Ł': 'L', 'ı': 'i', 'ƙ': 'k', 'Ƙ': 'K', 'ɗ': 'd', 'Ɗ': 'D', 'ɓ': 'b', 'Ɓ': 'B', 'ŋ': 'ng', 'Ŋ': 'Ng',
  'ɛ': 'e', 'Ɛ': 'E', 'ɔ': 'o', 'Ɔ': 'O', 'ə': 'e', 'Ə': 'E', 'ɨ': 'i', 'ʉ': 'u', 'ƴ': 'y', 'Ƴ': 'Y', 'œ': 'oe', 'Œ': 'OE', 'ð': 'd', 'þ': 'th', 'Þ': 'Th',
  'ħ': 'h', 'Ħ': 'H', 'ŧ': 't', 'ɣ': 'g', 'Ɣ': 'G', 'ʋ': 'v', 'Ʋ': 'V', 'ƒ': 'f', '«': '"', '»': '"', 'ʼ': "'", 'ʻ': "'", 'ʹ': "'", '´': "'", '`': "'", '·': '.' };
export const strip = s => [...s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC')].map(c => MAP[c] ?? c).join('');
const meta = fs.readFileSync(`${D}/metadata_devtest.tsv`, 'utf8').trim().split('\n').slice(1).map(l => l.split('\t')[0]);
const groups = []; meta.forEach((u, i) => { if (i && meta[i - 1] === u) groups[groups.length - 1].push(i); else groups.push([i]); });
const out = {};
for (const f of fs.readdirSync(`${D}/devtest`).sort()) {
  const s = fs.readFileSync(`${D}/devtest/${f}`, 'utf8').replace(/\n$/, '').split('\n').map(normalizePunct);
  const arts = groups.map(g => g.map(i => s[i]).join(' '));
  let seg = 0, changed = 0, tot = 0;
  for (const a of arts) { const t = strip(a); seg += segment(t).segments; const A = [...a.normalize('NFC')]; tot += A.length; const T = [...t]; let k = 0; for (let i = 0; i < Math.min(A.length, T.length); i++) if (A[i] !== T[i]) { k = A.length - i; break; } }
  // fraction of letters altered: compare NFC chars that are not GSM-preserved
  for (const a of arts) for (const c of a.normalize('NFC')) { if (strip(c) !== c) changed++; }
  out[f.replace('.devtest', '')] = { seg_strip_art: seg, strip_altered_frac: changed / tot };
}
fs.writeFileSync('results/strip.json', JSON.stringify(out));
