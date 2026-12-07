import fs from 'fs';
import { Model, encodeMessage, decodeMessage, parseHeader } from '../src/codec.js';
import { segment } from '../src/sms.js';
const D = 'data/flores200_dataset';
const langs = process.argv.slice(2);
for (const L of langs) {
  const t0 = Date.now();
  const train = fs.readFileSync(`${D}/dev/${L}.dev`, 'utf8');
  const m = new Model(16); m.learn(new TextEncoder().encode(train)); m.resetHistory();
  const test = fs.readFileSync(`${D}/devtest/${L}.devtest`, 'utf8').trim().split('\n');
  let plain = 0, comp = 0, chars = 0, bad = 0;
  const N = Math.min(test.length, +process.env.N || 200);
  for (let i = 0; i < N; i++) {
    const s = test[i]; plain += segment(s).segments;
    const e = encodeMessage(s, m, 7); chars += e.length; comp += segment(e).segments;
    if (i < 30 && decodeMessage(e, m) !== s) bad++;
  }
  console.log(L, 'plainSeg', plain, 'codecSeg', comp, 'avgCodecChars', (chars / N).toFixed(1), 'roundtripBad', bad, 'ms', Date.now() - t0);
}
