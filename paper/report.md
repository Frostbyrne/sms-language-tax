---
title: "The SMS Language Tax: measuring and closing the per-language cost of text messaging across 204 languages"
date: "December 2026"
---

**Abstract.** SMS remains the only digital channel that reaches every mobile phone. It carries health reminders, mobile-money confirmations, disaster warnings and civic information to billions of people on basic handsets. SMS is billed per segment, and a segment holds 160 characters only when every character belongs to the GSM-7 alphabet; otherwise the message falls back to UCS-2 at 70 characters per segment. We quantify the consequence with an exact, standards-conformant segment counter applied to FLORES-200, a corpus of the same 1,012 sentences professionally translated into 204 language varieties. **143 of 203 non-English languages need at least 1.5× as many segments as English to carry the same content, and 65 need at least 2×** (median 1.91×). Spanish pays 2.33× because GSM-7 lacks *á, í, ó, ú*. Every non-Latin script except the dense CJK scripts pays 1.3–2.8×. The 3GPP national language shift tables would remove the penalty for only a handful of languages. Accent-stripping "smart encoding" restores the price at the cost of altering up to 27% of characters. We release *fairsms*, an open codec that compresses text with a per-language context-mixing prior and transmits the result as ordinary GSM-7 text. It largely removes the disparity: with fairsms it ranges 0.38–0.62× (10th–90th percentile 0.43–0.52×; median 0.46×), still measured against *plain* English.

# 1. Background

GSM 03.38 / 3GPP TS 23.038 defines the 7-bit default alphabet: 128 characters covering basic Latin, digits, common punctuation, a set of Western European letters (é è ù ì ò Ç Ø ø Å å Ä Ö Ñ Ü ä ö ñ ü à ß Æ æ É) and some Greek capitals, plus an extension table reached by an escape (€ [ ] { } \ ~ ^ |). A single SMS carries 140 octets, which is 160 septets in GSM-7 or 70 UTF-16 code units in UCS-2. Concatenated messages lose 6 octets per part to the user-data header, which leaves 153 septets or 67 code units per segment. If any character falls outside GSM-7 and its extension table, the entire message is encoded as UCS-2. Releases 8 and 9 added 13 national locking and single-shift tables (Turkish, Spanish, Portuguese, Bengali, Gujarati, Hindi, Kannada, Malayalam, Oriya, Punjabi, Tamil, Telugu, Urdu). They are signalled in the header, and their availability depends on handset, network and platform support.

Earlier work on language-dependent pricing has focused on LLM tokenizers: the same content costs more tokens in some languages. To our knowledge this is the first exact, corpus-scale measurement of the same effect in SMS, a medium that is far older and far more widely used by the populations it penalizes.

# 2. Method

**Corpus.** FLORES-200 devtest (NLLB Team, 2022): 1,012 English sentences from Wikinews, Wikivoyage and Wikibooks, with professional translations into 203 other varieties. Consecutive sentences from the same source article are joined into one message, giving 281 messages per language with a median length of a few hundred characters, similar to a long informational SMS. Results for per-sentence messages are in the released data and show the same pattern.

**Normalization.** Typographic punctuation (curly quotes, dashes, ellipses, non-breaking and zero-width spaces) is mapped to ASCII for all languages before counting. This keeps typesetting artefacts from inflating the result, so the measurement reflects only what the orthography requires.

**Segmentation.** An exact implementation of TS 23.038/23.040 that mirrors Android's `GsmAlphabet`. Tables are extracted from AOSP. Escape pairs never straddle segments, UCS-2 splits are backed up to grapheme-cluster boundaries as in Android's `findNextUnicodePosition` (this adds up to 0.7% for some Indic and Southeast Asian scripts, and the counter agrees with Twilio's open-source calculator on all 672 cross-checked messages), and the national-table scenario evaluates every locking/single-shift pair with its header overhead and keeps the cheapest. The *ratio* for a language is its total number of segments divided by English's total for the same messages.

# 3. Results

![SMS segments needed relative to English for the same content, all 204 languages. Bars: plain SMS. Dots: fairsms.](fig_ratios.svg)

| Language | Plain | National tables | Accents stripped | Chars altered by stripping | Messages in UCS-2 |
|---|---|---|---|---|---|
| Burmese | 2.43× | 2.43× | – | – | 100% |
| Greek | 2.34× | 2.34× | – | – | 100% |
| Spanish | 2.33× | 1.40× | 1.11× | 2% | 100% |
| Tamil | 2.29× | 1.13× | – | – | 100% |
| Russian | 2.12× | 2.12× | – | – | 100% |
| Portuguese | 2.14× | 1.06× | 1.05× | 3% | 100% |
| French | 2.10× | 1.64× | 1.11× | 3% | 78% |
| Vietnamese | 2.07× | 2.07× | 1.01× | 21% | 100% |
| Turkish | 2.05× | 1.01× | 0.99× | 9% | 100% |
| Hindi | 1.98× | 1.00× | – | – | 100% |
| Bangla | 1.95× | 1.92× | – | – | 100% |
| Urdu | 1.94× | 1.93× | – | – | 100% |
| Yoruba | 1.91× | 1.91× | 0.89× | 27% | 100% |
| Hausa | 1.90× | 1.90× | 1.01× | 1% | 79% |
| Standard Arabic (Arabic) | 1.77× | 1.77× | – | – | 100% |
| Amharic | 1.35× | 1.35× | – | – | 100% |
| Swahili | 0.99× | 0.98× | 0.99× | 0% | 1% |
| Korean | 1.06× | 1.06× | – | – | 100% |
| Chinese (Simplified) | 0.74× | 0.74× | – | – | 100% |


*Table 1. Segments relative to English for selected languages. The full table for all 204 languages is in `results/RESULTS.md`.*

**Latin script is not safe.** Many Latin-script languages lose the GSM-7 rate over a few letters: Spanish (á í ó ú), Portuguese (ã õ á ç), French (ê â î ô ç « »), Turkish (ı ş ğ), Polish (ł ą ę ż), Romanian (ș ț), Vietnamese, Yoruba (ẹ ọ ṣ and tone marks), Igbo (ị ọ ụ), Hausa (ƙ ɗ ɓ), Kikuyu, Northern Sotho, Māori and many more. Languages such as Swahili, Zulu, Somali, Indonesian and German stay close to 1×.

**National tables help few.** Where tables exist they are effective (Portuguese 1.06×, Turkish 1.01×, Hindi 1.00×, Tamil 1.13×). For the remaining languages, including Arabic, Persian, Russian, Greek, Amharic, Burmese, Thai, Vietnamese and every African language, nothing in the standard helps.

**Stripping is lossy.** Removing diacritics and transliterating letters restores roughly 1× for Latin-script languages, but it alters 27% of Yoruba and 21% of Vietnamese characters, which erases the tone marking that distinguishes words.

# 4. fairsms

fairsms keeps the SMS channel and changes what travels over it. The sender compresses the UTF-8 text with a bitwise context-mixing model: hashed order-1 to order-6 and word contexts, adaptive-rate counters, a gated logistic mixer, and an APM stage. The model starts from a per-language prior, which is its state after reading the FLORES-200 *dev* split. Dev shares no articles with devtest, so evaluation is held out. The arithmetic-coded bits are written in base 123 using GSM-7 default characters only, excluding @, CR, LF, ESC and space, so the result is a plain GSM-7 message that any network carries unmodified. A two-character header names the model. The reference implementation is integer-only, so encoding and decoding are bit-exact across platforms.

Across the 204 languages evaluated, plain-SMS cost relative to English ranges 0.69–2.78× (10th–90th percentile 1.06–2.17×). With fairsms it ranges 0.38–0.62× (10th–90th percentile 0.43–0.52×; median 0.46×), still measured against *plain* English. Round-trip decoding was verified for every message (0 failures). fairsms is cheaper than plain SMS for 204 of 204 languages.

| Language | Plain vs English | fairsms vs English | Segments saved |
|---|---|---|---|
| English | 1.00× | 0.43× | 57% |
| Spanish | 2.33× | 0.48× | 80% |
| Hindi | 1.98× | 0.50× | 75% |
| Amharic | 1.35× | 0.47× | 65% |
| Standard Arabic (Arabic) | 1.77× | 0.47× | 74% |
| Russian | 2.12× | 0.53× | 75% |
| Burmese | 2.43× | 0.57× | 77% |
| Yoruba | 1.91× | 0.47× | 75% |
| Vietnamese | 2.07× | 0.45× | 78% |
| Chinese (Simplified) | 0.74× | 0.47× | 37% |


*Table 2. fairsms on held-out FLORES-200 devtest messages.*

Translations carry roughly the same information, so a good compressor turns cost-per-character-of-script into cost-per-unit-of-meaning, which is nearly language-independent. The remaining spread comes from prior quality: about 1,000 training sentences per language. Larger corpora would shrink it further.

# 5. Limitations

FLORES-200 is formal text translated from English. Real SMS traffic is shorter, more informal and often already romanized, which is itself an adaptation to this tax. Prices, carrier support for national tables and handset substitution behaviour vary and are not modelled. fairsms needs software at both endpoints, and its models (~0.8 MB each) are not yet optimized for low-end devices.

# 6. Availability

Code (MIT), data and results (CC BY-SA 4.0), interactive calculator and decoder: <https://github.com/Frostbyrne/sms-language-tax> and <https://frostbyrne.github.io/sms-language-tax/>.

Cite as: Byrne, J. (2026). *The SMS Language Tax: measuring and closing the per-language cost of text messaging across 204 languages*. Zenodo. [doi:10.5281/zenodo.24943388](https://doi.org/10.5281/zenodo.24943388)

**References.** NLLB Team et al. (2022), *No Language Left Behind: Scaling Human-Centered Machine Translation*, arXiv:2207.04672. 3GPP TS 23.038, *Alphabets and language-specific information*. 3GPP TS 23.040, *Technical realization of the Short Message Service*. Petrov et al. (2023), *Language Model Tokenizers Introduce Unfairness Between Languages*, NeurIPS. Android Open Source Project, `GsmAlphabet.java`.
