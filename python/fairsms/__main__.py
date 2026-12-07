"""Command-line interface.

  python -m fairsms encode --lang hin_Deva --models DIR "text"
  python -m fairsms decode --models DIR "<encoded>"
  python -m fairsms segments [--national] "text"
"""

import argparse
import json
import os
import sys

from . import code_for_id, load_model, model_id_for
from .codec import decode_message, encode_message, parse_header
from .sms import non_gsm_chars, segment


def _text(arg):
    return sys.stdin.read() if arg == "-" else arg


def main(argv=None):
    ap = argparse.ArgumentParser(prog="python -m fairsms", description="fairsms SMS codec")
    sub = ap.add_subparsers(dest="cmd", required=True)
    default_models = os.environ.get("FAIRSMS_MODELS", "models")

    e = sub.add_parser("encode", help="compress text into a GSM-7-safe fairsms message")
    e.add_argument("--lang", required=True, help="FLORES-200 code, e.g. hin_Deva")
    e.add_argument("--models", default=default_models,
                   help="directory with <code>.bin.gz priors (default: $FAIRSMS_MODELS or ./models)")
    e.add_argument("--stats", action="store_true", help="print segment comparison to stderr")
    e.add_argument("text", help="text to encode ('-' reads stdin)")

    d = sub.add_parser("decode", help="decode a fairsms message (language read from header)")
    d.add_argument("--models", default=default_models)
    d.add_argument("--lang", help="override the language from the header")
    d.add_argument("message", help="encoded message ('-' reads stdin)")

    s = sub.add_parser("segments", help="count SMS segments for plain text")
    s.add_argument("--national", action="store_true", help="also allow national language tables")
    s.add_argument("text", help="text ('-' reads stdin)")

    a = ap.parse_args(argv)
    if a.cmd == "encode":
        text = _text(a.text)
        if a.text == "-" and text.endswith("\n"):
            text = text[:-1]
        msg = encode_message(text, load_model(a.lang, a.models), model_id_for(a.lang))
        print(msg)
        if a.stats:
            plain, coded = segment(text), segment(msg)
            print("plain: %d segment(s) %s; fairsms: %d segment(s), %d chars"
                  % (plain["segments"], plain["encoding"], coded["segments"], len(msg)),
                  file=sys.stderr)
    elif a.cmd == "decode":
        msg = _text(a.message).strip()
        hdr = parse_header(msg)
        code = a.lang or code_for_id(hdr["modelId"])
        if code is None:
            ap.error("unknown model id %d in header" % hdr["modelId"])
        if hdr["version"] != 1:
            ap.error("unsupported format version %d" % hdr["version"])
        print(decode_message(msg, load_model(code, a.models)))
    else:
        text = _text(a.text)
        r = segment(text, "national" if a.national else "default")
        r["nonGsmChars"] = non_gsm_chars(text)
        print(json.dumps(r, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
