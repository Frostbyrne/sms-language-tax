// For each language: train prior on FLORES dev, write model, evaluate on devtest (sentence + article messages), verify round-trip.
import fs from 'fs'; import zlib from 'zlib';
import { Model, encodeMessage, decodeMessage } from '../src/codec.js';
import { segment, normalizePunct } from '../src/sms.js';
const D = 'data/flores200_dataset';
const meta = fs.readFileSync(`${D}/metadata_devtest.tsv`, 'utf8').trim().split('\n').slice(1).map(l => l.split('\t')[0]);
const groups = []; meta.forEach((u, i) => { if (i && meta[i - 1] === u) groups[groups.length - 1].push(i); else groups.push([i]); });
fs.mkdirSync('results/codec', { recursive: true }); fs.mkdirSync('site/models', { recursive: true });
for (const L of process.argv.slice(2)) {
  if (fs.existsSync(`results/codec/${L}.json`)) continue;
  const m = new Model(16); m.learn(new TextEncoder().encode(normalizePunct(fs.readFileSync(`${D}/dev/${L}.dev`, 'utf8')))); m.resetHistory();
  const gz = zlib.gzipSync(m.serialize(), { level: 9 }); fs.writeFileSync(`site/models/${L}.bin.gz`, gz);
  const sents = fs.readFileSync(`${D}/devtest/${L}.devtest`, 'utf8').replace(/\n$/, '').split('\n').map(normalizePunct);
  const arts = groups.map(g => g.map(i => sents[i]).join(' '));
  const r = { code: L, model_gz_bytes: gz.length, roundtrip_fail: 0 };
  for (const [u, msgs] of [['sent', sents], ['art', arts]]) {
    let seg = 0, chars = 0;
    for (const s of msgs) {
      const e = encodeMessage(s, m, 0); chars += e.length; seg += segment(e).segments;
      if (decodeMessage(e, m) !== s) r.roundtrip_fail++;
    }
    r[`seg_codec_${u}`] = seg; r[`codec_chars_${u}`] = chars;
  }
  fs.writeFileSync(`results/codec/${L}.json`, JSON.stringify(r)); console.log(L, r.seg_codec_sent, r.seg_codec_art, r.roundtrip_fail);
}
