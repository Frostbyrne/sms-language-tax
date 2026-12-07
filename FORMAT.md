# fairsms wire format, version 1

A fairsms message is an ordinary SMS text made only of characters from the **GSM-7 default alphabet**. Every character costs exactly one septet, so the message never triggers UCS-2 and never uses the escape/extension table. That means it travels unchanged through any GSM-7 SMS path: handsets, SMSCs and bulk-SMS HTTP APIs.

The reference implementation is [`src/codec.js`](src/codec.js). It uses integer-only arithmetic and is therefore bit-exact on every JavaScript engine. A port to another language must reproduce it bit for bit. The test vectors in `test/` are the conformance check.

## 1. Alphabet (K = 123)

Take the 128 code points of the GSM 03.38 default alphabet in table order (0x00 to 0x7F) and remove five of them:

| removed | why |
|---|---|
| 0x00 `@` | some gateways and C APIs treat it as NUL |
| 0x0A LF, 0x0D CR | line-ending normalization |
| 0x1B ESC | escape to the extension table |
| 0x20 space | trimming by gateways and UIs |

The remaining 123 characters, in table order, are digits 0 to 122.

## 2. Message layout

```
[h0][h1][d0 d1 ... dn]
```

* `h0 h1` form the header, a 2-digit base-123 number `H = h0*123 + h1`, with `version = H >> 10` (currently 1) and `modelId = H & 1023`. `modelId` is the index of the language code in the sorted list `site/data/langs.txt` (the FLORES-200 language list). It tells the receiver which prior model to load.
* `d0...dn` form the payload, the big-endian base-123 digits of the integer `V`. Writing `V` in binary gives `1 b1 b2 ... bm`: a sentinel `1` followed by the arithmetic-coder output bits.

## 3. Arithmetic-coded content

The bit stream encodes a sequence of steps. Before each UTF-8 byte comes a binary *more* flag (1 means another byte follows, 0 means end of message). The flag is coded with its own adaptive probability: start at `pm = 64000/65536`, then `pm += more ? (65535-pm)>>5 : -(pm>>5)`, with a floor of 512.

Each byte is then coded MSB-first, 8 binary decisions. Their probabilities come from the language model (§4).

The coder is a 32-bit binary arithmetic coder with 16-bit probabilities:

```
xmid = x1 + floor((x2-x1)/65536)*p + floor(((x2-x1) mod 65536)*p/65536)
bit==1 -> x2 = xmid      bit==0 -> x1 = xmid+1
while top bits of x1 and x2 agree: emit the bit, shift x1 left (shifting in 0) and x2 left (shifting in 1)
```

At the end the encoder emits a single `1` bit. The decoder reads zeros past the end of the stream.

## 4. Language model

The model is a bitwise context-mixing predictor:

* hashed context models of orders 1 to 6 and a word context (2^16 slots each), plus an order-0 table
* adaptive-rate 16-bit probability counters
* a gated linear mixer in the logistic domain, with weights selected by the partial byte
* an APM/SSE stage on a hash of the previous byte and the partial byte

**Prior:** the model state after reading the FLORES-200 `dev` split of the language, serialized and gzipped as `site/models/<code>.bin.gz`. Encoder and decoder both start every message from a fresh copy of this prior. History is reset to zeros, and the model keeps adapting inside the message.

The exact update rules are normative and are defined by `src/codec.js`.

## 5. Capacity

A single SMS carries 160 characters. Two characters go to the header, which leaves 158 × log2(123) ≈ 1097 payload bits. Each segment of a concatenated message carries 153 characters, or about 1062 bits.
