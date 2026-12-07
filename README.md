# The SMS Language Tax

**Same message, different price.** An SMS segment costs the same whatever it carries, but it holds 160 characters only if every character is in the 1980s GSM-7 alphabet. A single `á`, `ş`, `ọ`, or any Hindi, Arabic, Amharic, Burmese, Russian or Greek letter switches the *whole* message to UCS-2, and every segment shrinks to 70 characters.

We measured what that costs, exactly, across **204 languages**, using the FLORES-200 parallel corpus: the same 1,012 sentences, professionally translated.

**→ Interactive site: <https://frostbyrne.github.io/sms-language-tax/>** (calculator, decoder, full leaderboard)

## Findings

<!-- HEADLINE:START -->
- **143 of 204 languages need ≥1.5× as many SMS segments as English for the same content; 63 need ≥2×.** The median language pays 1.91×.
- Some of the hardest hit: Spanish 2.33×, Portuguese 2.14×, French 2.10×, Russian 2.12×, Turkish 2.05×, Polish 2.09×, Vietnamese 2.07×, Hindi 1.97×, Bengali 1.95×, Urdu 1.94×, Arabic 1.77×, Tamil 2.28×, Burmese 2.42×, Greek 2.34×, Yoruba 1.91×, Igbo 2.02×, Hausa 1.90×.
- Spanish has `é` and `ñ` in GSM-7 but not `á í ó ú`, so 100% of Spanish test messages go out as UCS-2.
- The 3GPP *national language shift tables* (Rel-8/9) would fix Portuguese (1.06×), Turkish (1.01×) and Hindi (1.00×). They don't help Arabic, Persian, Russian, Greek, Amharic, Burmese, Thai, Vietnamese or any African language.
- The usual workaround, "smart encoding" that strips accents, restores the price but changes **27% of Yoruba characters** and **21% of Vietnamese characters**, including the tone marks that carry meaning.
<!-- HEADLINE:END -->

Full per-language table: [`results/RESULTS.md`](results/RESULTS.md). Machine-readable: [`results/summary.json`](results/summary.json).

## fairsms: an open codec that evens it out

`fairsms` compresses a message with a small context-mixing model primed on the sender's language. It then writes the result using 123 GSM-7-safe characters, so it travels as a **plain GSM-7 SMS on any network**, and only the two endpoints need the software.

<!-- CODEC:START -->
*(Codec evaluation results are being finalized.)*
<!-- CODEC:END -->

- Wire format: [`FORMAT.md`](FORMAT.md). Reference implementation: [`src/codec.js`](src/codec.js) (dependency-free ES module, integer-only, so it is bit-exact everywhere).
- Per-language priors: `site/models/<code>.bin.gz`, trained only on FLORES-200 `dev` and evaluated on `devtest` (no shared articles).

```js
import { Model, encodeMessage, decodeMessage } from './src/codec.js';
const model = Model.deserialize(gunzip(await fetch('site/models/hin_Deva.bin.gz')));
const sms = encodeMessage('आपके बच्चे का टीकाकरण सोमवार को है।', model, modelId); // GSM-7-safe text
decodeMessage(sms, model); // → original text, bit-exact
```

## Reproduce

```sh
curl -LO https://dl.fbaipublicfiles.com/nllb/flores200_dataset.tar.gz && tar xzf flores200_dataset.tar.gz -C data/
for i in 0 1 2; do SHARD=$i/3 node tools/analyze.mjs data/flores200_dataset results/shards/raw$i.json & done; wait
node tools/strip.mjs data/flores200_dataset
xargs node tools/codeceval.mjs < results/langs.txt      # trains priors, evaluates codec, verifies round-trip
python -m venv .venv && .venv/bin/pip install langcodes language_data
.venv/bin/python tools/summarize.py && .venv/bin/python tools/findings.py
node test/test.mjs
```

| Path | What |
|---|---|
| `src/sms.js` | Exact SMS segment counter (3GPP TS 23.038/23.040; GSM-7 + extension, UCS-2, 13 national tables), mirroring Android's `GsmAlphabet` |
| `src/gsm_tables.js` | GSM 7-bit tables extracted from AOSP `GsmAlphabet.java` (Apache-2.0) by `tools/extract_tables.py` |
| `src/codec.js` | fairsms codec |
| `tools/` | analysis pipeline |
| `site/` | static website (no dependencies, works offline) |

## Limitations

FLORES-200 is formal text translated from English. Real SMS is shorter and more informal, and it is often already transliterated into Latin script, which is itself a response to this tax. Carrier pricing, national-table support and handset "smart encoding" vary by country and are not modelled. Segment counts are what bulk-SMS platforms bill on. Speaker counts are CLDR estimates and include second-language speakers.

## License

Code: MIT. Data and derived results: CC BY-SA 4.0 (FLORES-200 by the NLLB Team, Meta AI). GSM tables: Apache-2.0 (AOSP).
