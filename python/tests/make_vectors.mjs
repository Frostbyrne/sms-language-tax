// Generate conformance vectors for the Python port from the JS reference.
// Usage (from anywhere): node python/tests/make_vectors.mjs  -> python/tests/vectors.json
import fs from 'fs'; import zlib from 'zlib'; import crypto from 'crypto';
import path from 'path'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const { Model, encodeMessage, decodeMessage, parseHeader, ALPHABET } = await import(path.join(root, 'src/codec.js'));
const { segment, nonGsmChars, normalizePunct } = await import(path.join(root, 'src/sms.js'));

const LANGS = ['eng_Latn', 'hin_Deva', 'amh_Ethi', 'arb_Arab', 'jpn_Jpan', 'ibo_Latn', 'yor_Latn', 'zho_Hans'];
const langList = fs.readFileSync(path.join(root, 'site/data/langs.txt'), 'utf8').split(/\s+/).filter(Boolean);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const enc8 = new TextEncoder();

const EDGE = [
  '', ' ', 'a', '\n', '@', '€', '😀', '😀👍🏽🇳🇬', 'ẹ̀ṣọ́', 'Hello, 世界! नमस्ते ሰላም مرحبا 😀',
  'MiXeD ScRiPtS: Ελληνικά, русский, עברית, ไทย, 한국어, 日本語',
  '\u0000\u0001\t\r\n\u001b', '\ud83d', 'a\udc00b', '￿�', '“smart” — quotes…',
  'Reminder: your child is due for the measles vaccine on Monday at the health centre.',
  '0123456789'.repeat(30), '€[]{}|^~\\'.repeat(5),
];
const rec = { generator: 'python/tests/make_vectors.mjs', alphabet: ALPHABET.join(''), languages: [], scratch: null, sms: [] };

function msgRecord(text, m, id) {
  const e = encodeMessage(text, m, id);
  const back = decodeMessage(e, m);
  const r = { text, encoded: e, header: parseHeader(e),
    seg: segment(text, 'default'), segN: segment(text, 'national'), segEnc: segment(e, 'default').segments };
  // decode output differs from input only for lone surrogates (TextEncoder -> U+FFFD)
  if (back !== text) r.decoded = back;
  return r;
}

for (const code of LANGS) {
  const f = path.join(root, 'site/models', code + '.bin.gz');
  const ft = path.join(root, 'data/flores200_dataset/devtest', code + '.devtest');
  if (!fs.existsSync(f) || !fs.existsSync(ft)) { console.error('skip', code); continue; }
  const raw = new Uint8Array(zlib.gunzipSync(fs.readFileSync(f)));
  const m = Model.deserialize(raw);
  const id = langList.indexOf(code);
  const lines = fs.readFileSync(ft, 'utf8').split('\n').filter(Boolean);
  const texts = [];
  for (let i = 0; i < 28; i++) texts.push(lines[(i * 37) % lines.length]);
  texts.push(lines.slice(100, 105).join(' '));            // ~5 sentences
  texts.push(lines.slice(200, 215).join('\n'));           // very long, multi-line
  texts.push(lines[3] + ' 😀 ' + EDGE[9]);                 // mixed scripts
  texts.push(normalizePunct(lines[7]));
  for (const t of EDGE) texts.push(t);
  const msgs = texts.map(t => msgRecord(t, m, id));
  // learn() equivalence on a real prior: adapt the model on some text and hash its state
  const m2 = Model.deserialize(raw); m2.learn(enc8.encode(lines.slice(0, 3).join('\n'))); m2.resetHistory();
  rec.languages.push({ code, modelId: id, modelSha256: sha(raw), learnText: lines.slice(0, 3).join('\n'),
    learnedSha256: sha(m2.serialize()), learnedEncoded: encodeMessage(lines[50], m2, id), learnedText: lines[50], messages: msgs });
  console.error(code, msgs.length);
}

// model trained from scratch
{
  const train = 'The quick brown fox jumps over the lazy dog. '.repeat(20);
  const m = new Model(14); m.learn(enc8.encode(train)); m.resetHistory();
  const train2 = 'Ọ̀rọ̀ àti 中文 😀 — mixed training text. '.repeat(5);
  const mB = new Model(12); mB.learn(enc8.encode(train2)); mB.resetHistory();
  const pool = ['a', 'b', ' ', 'é', 'ñ', 'ị', 'अ', 'ि', '中', '😀', '\n', '@', '€', 'ẹ̀', 'ሀ', 'ကို'];
  let seed = 12345; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed % n; };
  const fuzz = [];
  for (let t = 0; t < 300; t++) {
    let s = ''; const n = rnd(t < 10 ? 3 : 200); for (let i = 0; i < n; i++) s += pool[rnd(pool.length)];
    fuzz.push({ text: s, modelId: t % 1024, encoded: encodeMessage(s, m, t % 1024) });
  }
  for (const id of [0, 1, 511, 1023]) fuzz.push({ text: 'header ' + id, modelId: id, encoded: encodeMessage('header ' + id, m, id) });
  rec.scratch = { bits: 14, train, sha256: sha(m.serialize()), fuzz,
    model2: { bits: 12, train: train2, sha256: sha(mB.serialize()), encoded: EDGE.map(t => encodeMessage(t, mB, 7)), texts: EDGE } };
}

// SMS segmentation vectors
{
  const S = [];
  const add = s => S.push({ text: s, seg: segment(s, 'default'), segN: segment(s, 'national'), nonGsm: nonGsmChars(s), norm: normalizePunct(s) });
  for (const n of [0, 1, 69, 70, 71, 134, 135, 153, 154, 159, 160, 161, 306, 307]) { add('a'.repeat(n)); add('á'.repeat(n)); }
  for (const n of [34, 35, 36, 67]) { add('😀'.repeat(n)); add('a' + '😀'.repeat(n)); }
  add('€'.repeat(80)); add('€'.repeat(81)); add('a'.repeat(152) + '€' + 'a'.repeat(152));
  add('ğış'); add('नमस्ते'); add('canción'); add('Ça ç €'); add('“a”—b…'); add(' x y​z­');
  add('কেমন আছেন'); add('ગુજરાતી'); add('ಕನ್ನಡ'); add('മലയാളം'); add('ଓଡ଼ିଆ'); add('ਪੰਜਾਬੀ'); add('தமிழ்'); add('తెలుగు'); add('اردو');
  add('Olá, você está bem? Ação'); add('Şişli’de güneş'); add('\ud83d'); add('x\udc00'); add('😀\ud83d');
  let seed = 99; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed % n; };
  const pool = [...'abc €[]^{}|~\\ńçéàüößğış', 'अ', 'ि', 'ক', 'த', '😀', '\n', '’', '—', '…', ' ', '\ud83d'];
  for (let t = 0; t < 150; t++) { let s = ''; const n = rnd(400); for (let i = 0; i < n; i++) s += pool[rnd(pool.length)]; add(s); }
  for (const L of rec.languages) for (const msg of L.messages.slice(0, 20)) add(msg.text);
  rec.sms = S;
}

const out = path.join(here, 'vectors.json');
fs.writeFileSync(out, JSON.stringify(rec));
console.error('wrote', out, fs.statSync(out).size, 'bytes');
