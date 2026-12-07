"""fairsms: bit-exact pure-Python port of the fairsms SMS codec and segment counter.

Reference implementation: src/codec.js and src/sms.js (JavaScript). Wire format: FORMAT.md.
"""

import os

from .codec import (ALPHABET, K, ORDERS, VERSION, Model, compress_bits, decode_message,
                    decompress_bits, encode_message, parse_header)
from .sms import non_gsm_chars, normalize_punct, segment

__version__ = "1.0.0"

__all__ = [
    "ALPHABET", "K", "ORDERS", "VERSION", "Model", "compress_bits", "decompress_bits",
    "encode_message", "decode_message", "parse_header", "segment", "non_gsm_chars",
    "normalize_punct", "LANGS", "model_id_for", "code_for_id", "load_model",
]

with open(os.path.join(os.path.dirname(__file__), "langs.txt"), encoding="utf-8") as _f:
    #: FLORES-200 language codes in model-id order (index == modelId in the header).
    LANGS = _f.read().split()


def model_id_for(code):
    """Header model id for a FLORES-200 language code (e.g. 'hin_Deva')."""
    try:
        return LANGS.index(code)
    except ValueError:
        raise KeyError("unknown language code %r" % code) from None


def code_for_id(model_id):
    """Language code for a header model id, or None."""
    return LANGS[model_id] if 0 <= model_id < len(LANGS) else None


def load_model(code, models_dir):
    """Load the prior for language ``code`` from ``models_dir/<code>.bin.gz``."""
    path = os.path.join(models_dir, code + ".bin.gz")
    if not os.path.exists(path) and os.path.exists(os.path.join(models_dir, code + ".bin")):
        path = os.path.join(models_dir, code + ".bin")
    return Model.load(path)
