# fairsms (Python)

A pure-Python (3.9+, standard library only) port of the fairsms SMS codec and the
GSM-7/UCS-2 segment counter. Its output matches the JavaScript reference
(`../src/codec.js`, `../src/sms.js`) bit for bit, so messages encoded by either one
decode with the other. The wire format is described in [`../FORMAT.md`](../FORMAT.md).

## Install

    pip install ./python        # or just put python/ on PYTHONPATH

The language priors are **not** bundled. Point the code at a directory of
`<code>.bin.gz` files, such as `site/models/` in this repo.

## Command line

    python -m fairsms encode --lang hin_Deva --models ../site/models "नमस्ते, आप कैसे हैं?"
    python -m fairsms decode --models ../site/models "<encoded message>"
    python -m fairsms segments "Hello 😀"            # JSON: encoding, segments, septets/units, ...
    python -m fairsms segments --national "नमस्ते"     # also try national language tables

* `decode` reads the language from the message header. Use `--lang` to override it.
* `--models` defaults to `$FAIRSMS_MODELS`, or `./models` if that is unset.
* Pass `-` as the text to read from stdin.
* `encode --stats` prints the plain vs. fairsms segment counts to stderr.

## Library

```python
import fairsms

prior = fairsms.load_model("hin_Deva", "../site/models")   # Model.deserialize(gunzip(file))
msg = fairsms.encode_message("नमस्ते", prior, fairsms.model_id_for("hin_Deva"))
hdr = fairsms.parse_header(msg)                            # {'version': 1, 'modelId': ...}
text = fairsms.decode_message(msg, fairsms.load_model(fairsms.code_for_id(hdr["modelId"]), "../site/models"))

fairsms.segment("Hello 😀")             # same dict keys as the JS segment()
fairsms.segment("ğış", "national")
fairsms.non_gsm_chars("Ça ç €")         # ['ç']
fairsms.normalize_punct("“a”—b…")       # '"a"-b...'

m = fairsms.Model(14); m.learn(b"training text"); m.resetHistory()   # train from scratch
blob = m.serialize(); m2 = fairsms.Model.deserialize(blob)
```

The JS camelCase names (`encodeMessage`, `decodeMessage`, `parseHeader`, `nonGsmChars`,
`normalizePunct`) are also exported from `fairsms.codec` and `fairsms.sms`.

## Exactness notes

* The JS 32-bit operations (`Math.imul`, `>>> 0`) are done as masked Python ints.
* Every `Math.trunc(x/4096*3/16)`-style expression in the reference divides only by
  powers of two. The doubles are therefore exact, and exact integer truncation toward
  zero gives the same result.
* The counter update `trunc(a*2/(2n+3))` uses the same IEEE double division (`int(a / b)`).
* Int32 mixer weights wrap the way `Int32Array` stores do.
* Squash and stretch tables are built with JS `Math.round` semantics, which round ties
  toward +inf. The test vectors check them against node. The nearest raw value is
  3e-4 away from a rounding tie, so libm differences cannot change them.
* Strings are handled as UTF-16 code units, the way JS does it: astral characters count
  as 2 units, and a lone surrogate becomes U+FFFD in UTF-8, as with `TextEncoder`.

## Tests

    cd python
    python -m unittest discover -s tests            # or: pytest tests
    FAIRSMS_TIMING=1 python -m unittest discover -s tests   # prints ms/message

`tests/vectors.json` is produced by the JS reference:

    node python/tests/make_vectors.mjs

The vectors include, for each language with a model in `site/models`:

* ~50 messages: FLORES devtest sentences plus edge cases such as the empty string,
  emoji, mixed scripts, lone surrogates and very long text.
* For each message: the exact encoded string, the round-trip result, and `segment()`
  in both modes.
* A learn() state hash on the real prior.

They also include Model(14)/Model(12) priors trained from scratch (with learned-state
SHA-256 and 304 fuzz messages) and about 250 segmentation cases.

## Performance

The codec is pure Python, at roughly 25-30 µs of CPU per coded bit (8 bits per UTF-8
byte). A typical FLORES sentence (125-320 UTF-8 bytes) takes about 30-70 ms of CPU time
to encode, and decode costs the same. Loading a model takes about 70 ms. The first
encode in a process spends about 30 ms more building a lookup table.
