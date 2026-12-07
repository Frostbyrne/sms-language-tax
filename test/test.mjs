import assert from 'assert/strict';
import fs from 'fs'; import zlib from 'zlib';
import { segment, nonGsmChars, normalizePunct } from '../src/sms.js';
import { Model, encodeMessage, decodeMessage, parseHeader, ALPHABET } from '../src/codec.js';
const seg = (s, m) => segment(s, m).segments;
// GSM-7 boundaries
assert.equal(seg('a'.repeat(160)), 1); assert.equal(seg('a'.repeat(161)), 2);
assert.equal(seg('a'.repeat(306)), 2); assert.equal(seg('a'.repeat(307)), 3);
// extension chars cost 2 septets and are never split across segments
assert.equal(seg('€'.repeat(80)), 1); assert.equal(seg('€'.repeat(81)), 2);
assert.equal(seg('a'.repeat(152) + '€' + 'a'.repeat(152)), 3); // 306 septets but escape pair cannot straddle segments
// UCS-2 boundaries
assert.equal(seg('á'.repeat(70)), 1); assert.equal(seg('á'.repeat(71)), 2);
assert.equal(seg('á'.repeat(134)), 2); assert.equal(seg('á'.repeat(135)), 3);
assert.equal(segment('á').encoding, 'UCS-2'); assert.equal(segment('é').encoding, 'GSM-7');
// surrogate pairs: 2 units, not split
assert.equal(seg('😀'.repeat(35)), 1); assert.equal(seg('😀'.repeat(36)), 2);
assert.equal(seg('a' + '😀'.repeat(33)), 1); // 67 units
// grapheme-aware UCS-2 split (AOSP findNextUnicodePosition): 'क्षि' cluster must not straddle the 67-unit boundary
assert.equal(seg('á'.repeat(65) + 'क्षि' + 'a'.repeat(67)), 3); assert.equal(seg('á'.repeat(63) + 'क्षि' + 'a'.repeat(67)), 2);
// national tables
assert.equal(segment('ğış', 'national').encoding, 'GSM-7');
assert.equal(segment('नमस्ते', 'national').table, 'Hindi/Default');
assert.equal(segment('canción', 'national').encoding, 'GSM-7');
assert.deepEqual(nonGsmChars('Ça ç €'), ['ç']);
assert.equal(normalizePunct('“a”—b…'), '"a"-b...');
assert.equal(ALPHABET.length, 123); assert.equal(new Set(ALPHABET).size, 123);
assert.ok(ALPHABET.every(c => segment(c).encoding === 'GSM-7' && segment(c).septets === 1));
// codec round-trip fuzz
const m = new Model(14); m.learn(new TextEncoder().encode('The quick brown fox jumps over the lazy dog. '.repeat(20))); m.resetHistory();
const pool = ['a', 'b', ' ', 'é', 'ñ', 'ị', 'अ', 'ि', '中', '😀', '\n', '@', '€', 'ẹ̀', 'ሀ', 'ကို'];
let seed = 12345; const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed % n; };
for (let t = 0; t < 300; t++) {
  let s = ''; const n = rnd(t < 10 ? 3 : 200); for (let i = 0; i < n; i++) s += pool[rnd(pool.length)];
  const e = encodeMessage(s, m, t % 1024);
  assert.equal(parseHeader(e).modelId, t % 1024); assert.equal(parseHeader(e).version, 1);
  assert.ok([...e].every(c => ALPHABET.includes(c)));
  assert.equal(decodeMessage(e, m), s, `roundtrip ${t}`);
}
// prior is not mutated by encoding
const before = Buffer.from(m.serialize()); encodeMessage('hello world', m, 0); assert.ok(before.equals(Buffer.from(m.serialize())));
// serialize/deserialize gives identical output
const m2 = Model.deserialize(m.serialize()); assert.equal(encodeMessage('determinism check', m2, 3), encodeMessage('determinism check', m, 3));
// shipped model files decode (if present)
if (fs.existsSync('site/models/eng_Latn.bin.gz')) {
  const em = Model.deserialize(new Uint8Array(zlib.gunzipSync(fs.readFileSync('site/models/eng_Latn.bin.gz'))));
  const msg = 'Reminder: your child is due for the measles vaccine on Monday at the health centre.';
  const e = encodeMessage(msg, em, 0); assert.equal(decodeMessage(e, em), msg);
  console.log('eng model:', msg.length, 'chars ->', e.length, 'codec chars');
}
console.log('all tests passed');
