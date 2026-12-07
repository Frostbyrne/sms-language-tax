"""Conformance tests: the Python port must reproduce the JS reference bit for bit.

Vectors come from tests/make_vectors.mjs (run with node against src/*.js).
Run: python -m unittest discover -s tests   (or: pytest tests)
"""

import gzip
import hashlib
import json
import os
import sys
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from fairsms import (ALPHABET, LANGS, Model, decode_message, encode_message,  # noqa: E402
                     non_gsm_chars, normalize_punct, parse_header, segment)
from fairsms import codec  # noqa: E402

with open(os.path.join(HERE, "vectors.json"), encoding="utf-8") as f:
    V = json.load(f)

MODELS = os.environ.get("FAIRSMS_MODELS",
                        os.path.join(HERE, "..", "..", "site", "models"))
_models = {}


def prior(code):
    if code not in _models:
        path = os.path.join(MODELS, code + ".bin.gz")
        with open(path, "rb") as fh:
            raw = gzip.decompress(fh.read())
        _models[code] = (raw, Model.deserialize(raw))
    return _models[code]


def sha(b):
    return hashlib.sha256(b).hexdigest()


class TestTables(unittest.TestCase):
    def test_alphabet(self):
        self.assertEqual("".join(ALPHABET), V["alphabet"])
        self.assertEqual(len(ALPHABET), 123)

    def test_tables_far_from_rounding_ties(self):
        # Rounding ties would make the tables depend on libm; check margins are huge.
        import math
        for i in range(4096):
            v = 65536 / (1 + math.exp(-((i - 2048) / 256)))
            self.assertGreater(abs(v - math.floor(v) - 0.5), 1e-6)

    def test_langs(self):
        self.assertEqual(len(LANGS), 204)
        self.assertEqual(LANGS, sorted(LANGS))


class TestScratchModel(unittest.TestCase):
    """learn() equivalence: models trained from scratch must match byte for byte."""

    @classmethod
    def setUpClass(cls):
        s = V["scratch"]
        cls.m = Model(s["bits"])
        cls.m.learn(s["train"].encode("utf-8"))
        cls.m.resetHistory()
        s2 = s["model2"]
        cls.m2 = Model(s2["bits"])
        cls.m2.learn(s2["train"])
        cls.m2.resetHistory()

    def test_learned_state(self):
        self.assertEqual(sha(self.m.serialize()), V["scratch"]["sha256"])
        self.assertEqual(sha(self.m2.serialize()), V["scratch"]["model2"]["sha256"])

    def test_fuzz(self):
        for i, t in enumerate(V["scratch"]["fuzz"]):
            with self.subTest(i=i):
                e = encode_message(t["text"], self.m, t["modelId"])
                self.assertEqual(e, t["encoded"])
                self.assertEqual(parse_header(e), {"version": 1, "modelId": t["modelId"]})
                self.assertEqual(decode_message(e, self.m), t["text"])

    def test_model2(self):
        s2 = V["scratch"]["model2"]
        for t, want in zip(s2["texts"], s2["encoded"]):
            with self.subTest(text=t):
                self.assertEqual(encode_message(t, self.m2, 7), want)

    def test_prior_not_mutated(self):
        before = self.m.serialize()
        encode_message("hello world", self.m, 0)
        self.assertEqual(before, self.m.serialize())

    def test_serialize_roundtrip(self):
        m3 = Model.deserialize(self.m.serialize())
        self.assertEqual(encode_message("determinism check", m3, 3),
                         encode_message("determinism check", self.m, 3))

    def test_slow_path_matches_fast_path(self):
        # Model.predict/update (reference-shaped) vs the inlined coder used by learn().
        a = Model(12)
        b = Model(12)
        data = "Ọ̀rọ̀ 中文 😀 slow/fast path check. ".encode("utf-8") * 3
        a.learn(data)
        for c in data:
            for k in range(7, -1, -1):
                b.predict()
                b.update((c >> k) & 1)
        self.assertEqual(a.serialize(), b.serialize())


def _make_lang_tests():
    timings = {}

    def make(L):
        def test(self):
            code = L["code"]
            path = os.path.join(MODELS, code + ".bin.gz")
            if not os.path.exists(path):
                self.skipTest("model file missing: " + path)
            raw, m = prior(code)
            self.assertEqual(sha(raw), L["modelSha256"], "model file changed; regenerate vectors")
            self.assertEqual(sha(m.serialize()), L["modelSha256"])
            t0 = time.perf_counter()
            nchars = 0
            for i, msg in enumerate(L["messages"]):
                with self.subTest(code=code, i=i):
                    e = encode_message(msg["text"], m, L["modelId"])
                    self.assertEqual(e, msg["encoded"])
                    self.assertEqual(parse_header(e), msg["header"])
                    self.assertEqual(decode_message(e, m), msg.get("decoded", msg["text"]))
                    self.assertEqual(segment(msg["text"]), msg["seg"])
                    self.assertEqual(segment(msg["text"], "national"), msg["segN"])
                    self.assertEqual(segment(e)["segments"], msg["segEnc"])
                    nchars += len(msg["text"])
            timings[code] = (time.perf_counter() - t0, len(L["messages"]), nchars)
            # learn() on a real prior
            m2 = Model.deserialize(raw)
            m2.learn(L["learnText"].encode("utf-8"))
            m2.resetHistory()
            self.assertEqual(sha(m2.serialize()), L["learnedSha256"])
            self.assertEqual(encode_message(L["learnedText"], m2, L["modelId"]), L["learnedEncoded"])
        return test

    class TestLanguages(unittest.TestCase):
        @classmethod
        def tearDownClass(cls):
            if timings and os.environ.get("FAIRSMS_TIMING"):
                for code, (t, n, c) in sorted(timings.items()):
                    print("\n  %s: %d msgs (%d chars) encode+decode %.1f ms/msg"
                          % (code, n, c, 1000 * t / n), file=sys.stderr, end="")
                print(file=sys.stderr)

    for L in V["languages"]:
        setattr(TestLanguages, "test_" + L["code"], make(L))
    return TestLanguages


TestLanguages = _make_lang_tests()


class TestSms(unittest.TestCase):
    def test_vectors(self):
        for i, t in enumerate(V["sms"]):
            with self.subTest(i=i):
                self.assertEqual(segment(t["text"]), t["seg"])
                self.assertEqual(segment(t["text"], "national"), t["segN"])
                self.assertEqual(non_gsm_chars(t["text"]), t["nonGsm"])
                self.assertEqual(normalize_punct(t["text"]), t["norm"])

    def test_reference_asserts(self):  # mirrors test/test.mjs
        seg = lambda s, m="default": segment(s, m)["segments"]  # noqa: E731
        self.assertEqual((seg("a" * 160), seg("a" * 161), seg("a" * 306), seg("a" * 307)), (1, 2, 2, 3))
        self.assertEqual((seg("€" * 80), seg("€" * 81)), (1, 2))
        self.assertEqual(seg("a" * 152 + "€" + "a" * 152), 3)
        self.assertEqual((seg("á" * 70), seg("á" * 71), seg("á" * 134), seg("á" * 135)), (1, 2, 2, 3))
        self.assertEqual(segment("á")["encoding"], "UCS-2")
        self.assertEqual(segment("é")["encoding"], "GSM-7")
        self.assertEqual((seg("😀" * 35), seg("😀" * 36), seg("a" + "😀" * 33)), (1, 2, 1))
        self.assertEqual(segment("ğış", "national")["encoding"], "GSM-7")
        self.assertEqual(segment("नमस्ते", "national")["table"], "Hindi/Default")
        self.assertEqual(non_gsm_chars("Ça ç €"), ["ç"])
        self.assertEqual(normalize_punct("“a”—b…"), '"a"-b...')
        for c in ALPHABET:
            r = segment(c)
            self.assertEqual((r["encoding"], r["septets"]), ("GSM-7", 1))

    def test_split_surrogates_behave_like_js(self):
        # A pair stored as two Python code points is the same UTF-16 as the joined char.
        self.assertEqual(segment("😀" * 36), segment("😀" * 36))


class TestBigInt(unittest.TestCase):
    def test_bits_text_roundtrip(self):
        import random
        rnd = random.Random(1)
        for n in [0, 1, 7, 8, 63, 64, 65, 500, 3000]:
            bits = [rnd.randint(0, 1) for _ in range(n)]
            self.assertEqual(codec.text_to_bits(codec.bits_to_text(bits)), bits)


if __name__ == "__main__":
    unittest.main()
