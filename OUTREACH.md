# Outreach log

## Done (self-published)

| Date | What | URL | Status |
|---|---|---|---|
| 2026-12-07 | Public repo: description, 10 topics, MIT license, CITATION.cff | https://github.com/Frostbyrne/sms-language-tax | live |
| 2026-12-07 | Interactive site: calculator, decoder, leaderboard, findings with limitations | https://frostbyrne.github.io/sms-language-tax/ | live |
| 2026-12-07 | Tagged release v1.0 with technical report PDF and per-language data | https://github.com/Frostbyrne/sms-language-tax/releases/tag/v1.0 | live |

## Upstream issues: none filed (no confirmed bugs)

I cross-checked the segment counter on 672 messages against two npm packages: `sms-segments-calculator` 1.3.0 (Twilio's open-source calculator) and `split-sms` 0.1.7.

- **Twilio:** after I fixed *my* counter to split UCS-2 at grapheme boundaries, as Android's `findNextUnicodePosition` does, the two agree on all 672 messages. Nothing to report.
- **split-sms:** differs on one Burmese message, because it splits on code points instead of graphemes. That is a design choice, the package was last published in 2022, and it doesn't warrant an issue.

## Ready to file (these need the owner's accounts, so not filed)

### 1. arXiv preprint (cs.CL, cross-list cs.CY)
* **Title:** The SMS Language Tax: Measuring and Closing the Per-Language Cost of Text Messaging Across 204 Languages
* **Abstract:** use the abstract of `paper/report.md`. PDF: `paper/report.pdf` (release asset).
* Note: needs an arXiv account and possibly an endorsement for cs.CL.

### 2. Zenodo DOI
* Enable the Zenodo GitHub integration for `Frostbyrne/sms-language-tax` at https://zenodo.org/account/settings/github/, then re-publish release v1.0. This mints a citable DOI; add it to CITATION.cff and the README.

### 3. Hacker News: Show HN
* **Title:** Show HN: The SMS language tax – 143 of 204 languages pay 1.5×+ to send the same text
* **URL:** https://frostbyrne.github.io/sms-language-tax/
* **First comment:** "SMS segments are billed the same regardless of content, but GSM-7 only holds 160 chars if every character is in a 1980s alphabet. One á/ş/ọ or any non-Latin letter drops the whole message to UCS-2 (70 chars). I ran the FLORES-200 parallel corpus (same 1,012 sentences in 204 languages) through an exact segment counter (mirrors Android's GsmAlphabet; cross-checked against Twilio's calculator). Spanish pays 2.33× English (GSM-7 has é and ñ but not á í ó ú), Hindi 1.98×, Burmese 2.43×. 3GPP national shift tables help ~10 languages. I also built fairsms, a lossless context-mixing codec that outputs GSM-7-safe text: every language drops below plain-English cost (0.38–0.62×), with 0 round-trip failures on held-out text. Code (MIT), data and limitations are on the site."

### 4. Communities where the data is directly useful (one post each, no cross-posting spam)
* **Masakhane** (African NLP community, https://www.masakhane.io/): post the per-language table for African languages. Hausa, Yoruba, Igbo, Kikuyu and Northern Sotho pay 1.9 to 2.3×.
* **Digital Square / Principles for Digital Development, mHealth implementers** (e.g. the RapidPro/TextIt community forum https://community.rapidpro.io/): practical note that UCS-2 doubles campaign cost in many languages, with a link to the calculator.
* **Unicode mailing list** (unicode@corp.unicode.org): the measurement relates to the 2012 thread on national shift tables (https://unicode.org/mail-arch/unicode-ml/y2012-m04/0118.html).
