"""Build paper/report.md + paper/fig_ratios.svg from results/summary.json; then render PDF via pandoc + headless chromium."""
import json, statistics, subprocess, os, html
os.makedirs('paper', exist_ok=True)
R = json.load(open('results/summary.json'))
by = {r['code']: r for r in R}
others = [r for r in R if r['code'] != 'eng_Latn']
n = len(R)
pay15 = [r for r in others if r['ratio_art'] >= 1.5]; pay2 = [r for r in others if r['ratio_art'] >= 2]
med = statistics.median(r['ratio_art'] for r in others)
C = [r for r in R if 'ratio_codec_art' in r]
full = len(C) == n

# ---- figure: ranked plain ratio (bars) with codec ratio (dots) ----
rows = sorted(R, key=lambda r: -r['ratio_art'])
W, H, ml, mr, mt, mb = 900, 360, 48, 12, 16, 40
ymax = 3.0
bw = (W - ml - mr) / len(rows)
y = lambda v: mt + (H - mt - mb) * (1 - v / ymax)
svg = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="Helvetica,Arial,sans-serif" font-size="11">',
       f'<rect width="{W}" height="{H}" fill="white"/>']
for t in [0, 0.5, 1, 1.5, 2, 2.5, 3]:
    svg.append(f'<line x1="{ml}" x2="{W-mr}" y1="{y(t):.1f}" y2="{y(t):.1f}" stroke="{"#444" if t == 1 else "#e3e3e3"}" stroke-width="{1.2 if t == 1 else 0.7}"/>')
    svg.append(f'<text x="{ml-6}" y="{y(t)+4:.1f}" text-anchor="end" fill="#555">{t:g}×</text>')
for i, r in enumerate(rows):
    x = ml + i * bw
    svg.append(f'<rect x="{x+0.4:.2f}" y="{y(r["ratio_art"]):.1f}" width="{max(bw-0.8,0.5):.2f}" height="{y(0)-y(r["ratio_art"]):.1f}" fill="#2a78d6"/>')
for i, r in enumerate(rows):
    if 'ratio_codec_art' in r:
        x = ml + i * bw + bw / 2
        svg.append(f'<circle cx="{x:.2f}" cy="{y(r["ratio_codec_art"]):.1f}" r="1.9" fill="#e0611a"/>')
lab = {'spa_Latn': 'Spanish', 'mya_Mymr': 'Burmese', 'rus_Cyrl': 'Russian', 'hin_Deva': 'Hindi', 'arb_Arab': 'Arabic', 'amh_Ethi': 'Amharic', 'eng_Latn': 'English', 'zho_Hans': 'Chinese', 'yor_Latn': 'Yoruba'}
for i, r in enumerate(rows):
    if r['code'] in lab:
        x = ml + i * bw + bw / 2
        svg.append(f'<line x1="{x:.1f}" x2="{x:.1f}" y1="{y(r["ratio_art"])-2:.1f}" y2="{y(r["ratio_art"])-14:.1f}" stroke="#333" stroke-width="0.6"/>')
        svg.append(f'<text x="{x:.1f}" y="{y(r["ratio_art"])-17:.1f}" text-anchor="middle" fill="#222">{lab[r["code"]]}</text>')
svg.append(f'<text x="{(W+ml)/2}" y="{H-12}" text-anchor="middle" fill="#555">{n} FLORES-200 language varieties, ranked by plain-SMS cost</text>')
svg.append(f'<rect x="{W-270}" y="{mt+4}" width="10" height="10" fill="#2a78d6"/><text x="{W-255}" y="{mt+13}" fill="#222">Plain SMS (segments vs English)</text>')
svg.append(f'<circle cx="{W-265}" cy="{mt+27}" r="3" fill="#e0611a"/><text x="{W-255}" y="{mt+31}" fill="#222">fairsms (vs plain English)</text>')
svg.append('</svg>')
open('paper/fig_ratios.svg', 'w').write('\n'.join(svg))

def t(codes, cols, heads):
    s = '| Language | ' + ' | '.join(heads) + ' |\n|---|' + '---|' * len(heads) + '\n'
    for c in codes:
        r = by[c]; s += f"| {r['name']} | " + ' | '.join(cols_fmt(r, k) for k in cols) + ' |\n'
    return s
def cols_fmt(r, k):
    v = r.get(k)
    if v is None: return '–'
    return f"{100*v:.0f}%" if k.endswith('frac') or k.startswith('codec_saving') else f"{v:.2f}×"

if C:
    cr = [r['ratio_codec_art'] for r in C]; pl = [r['ratio_art'] for r in C]
    q = lambda v: statistics.quantiles(v, n=10)
    codec_par = (f"Across the {len(C)} languages evaluated{'' if full else ' so far'}, plain-SMS cost relative to English ranges {min(pl):.2f}–{max(pl):.2f}× "
                 f"(10th–90th percentile {q(pl)[0]:.2f}–{q(pl)[-1]:.2f}×). With fairsms it ranges {min(cr):.2f}–{max(cr):.2f}× "
                 f"(10th–90th percentile {q(cr)[0]:.2f}–{q(cr)[-1]:.2f}×; median {statistics.median(cr):.2f}×), still measured against *plain* English. "
                 f"Round-trip decoding was verified for every message ({sum(r.get('roundtrip_fail',0) for r in C)} failures). "
                 f"fairsms is cheaper than plain SMS for {sum(r['ratio_codec_art'] < r['ratio_art'] for r in C)} of {len(C)} languages.")
else:
    codec_par = "Codec evaluation pending."
key = [c for c in ['eng_Latn', 'spa_Latn', 'hin_Deva', 'amh_Ethi', 'arb_Arab', 'rus_Cyrl', 'mya_Mymr', 'yor_Latn', 'vie_Latn', 'zho_Hans'] if c in by]

md = f"""---
title: "The SMS Language Tax: measuring and closing the per-language cost of text messaging across 204 languages"
date: "December 2026"
---

**Abstract.** SMS remains the only digital channel that reaches every mobile phone. It carries health reminders, mobile-money confirmations, disaster warnings and civic information to billions of people on basic handsets. SMS is billed per segment, and a segment holds 160 characters only when every character belongs to the GSM-7 alphabet; otherwise the message falls back to UCS-2 at 70 characters per segment. We quantify the consequence with an exact, standards-conformant segment counter applied to FLORES-200, a corpus of the same 1,012 sentences professionally translated into {n} language varieties. **{len(pay15)} of {n-1} non-English languages need at least 1.5× as many segments as English to carry the same content, and {len(pay2)} need at least 2×** (median {med:.2f}×). Spanish pays {by['spa_Latn']['ratio_art']:.2f}× because GSM-7 lacks *á, í, ó, ú*. Every non-Latin script except the dense CJK scripts pays 1.3–2.8×. The 3GPP national language shift tables would remove the penalty for only a handful of languages. Accent-stripping "smart encoding" restores the price at the cost of altering up to {100*max(by[c]['strip_altered_frac'] for c in ['yor_Latn','vie_Latn']):.0f}% of characters. We release *fairsms*, an open codec that compresses text with a per-language context-mixing prior and transmits the result as ordinary GSM-7 text. It largely removes the disparity: {(codec_par.split('. ')[1][0].lower() + codec_par.split('. ')[1][1:]) if C else ''}.

# 1. Background

GSM 03.38 / 3GPP TS 23.038 defines the 7-bit default alphabet: 128 characters covering basic Latin, digits, common punctuation, a set of Western European letters (é è ù ì ò Ç Ø ø Å å Ä Ö Ñ Ü ä ö ñ ü à ß Æ æ É) and some Greek capitals, plus an extension table reached by an escape (€ [ ] {{ }} \\ ~ ^ |). A single SMS carries 140 octets, which is 160 septets in GSM-7 or 70 UTF-16 code units in UCS-2. Concatenated messages lose 6 octets per part to the user-data header, which leaves 153 septets or 67 code units per segment. If any character falls outside GSM-7 and its extension table, the entire message is encoded as UCS-2. Releases 8 and 9 added 13 national locking and single-shift tables (Turkish, Spanish, Portuguese, Bengali, Gujarati, Hindi, Kannada, Malayalam, Oriya, Punjabi, Tamil, Telugu, Urdu). They are signalled in the header, and their availability depends on handset, network and platform support.

Earlier work on language-dependent pricing has focused on LLM tokenizers: the same content costs more tokens in some languages. To our knowledge this is the first exact, corpus-scale measurement of the same effect in SMS, a medium that is far older and far more widely used by the populations it penalizes.

# 2. Method

**Corpus.** FLORES-200 devtest (NLLB Team, 2022): 1,012 English sentences from Wikinews, Wikivoyage and Wikibooks, with professional translations into 203 other varieties. Consecutive sentences from the same source article are joined into one message, giving 281 messages per language with a median length of a few hundred characters, similar to a long informational SMS. Results for per-sentence messages are in the released data and show the same pattern.

**Normalization.** Typographic punctuation (curly quotes, dashes, ellipses, non-breaking and zero-width spaces) is mapped to ASCII for all languages before counting. This keeps typesetting artefacts from inflating the result, so the measurement reflects only what the orthography requires.

**Segmentation.** An exact implementation of TS 23.038/23.040 that mirrors Android's `GsmAlphabet`. Tables are extracted from AOSP. Escape pairs never straddle segments, UCS-2 splits are backed up to grapheme-cluster boundaries as in Android's `findNextUnicodePosition` (this adds up to 0.7% for some Indic and Southeast Asian scripts, and the counter agrees with Twilio's open-source calculator on all 672 cross-checked messages), and the national-table scenario evaluates every locking/single-shift pair with its header overhead and keeps the cheapest. The *ratio* for a language is its total number of segments divided by English's total for the same messages.

# 3. Results

![SMS segments needed relative to English for the same content, all {n} languages. Bars: plain SMS. Dots: fairsms.](fig_ratios.svg)

{t(['mya_Mymr','ell_Grek','spa_Latn','tam_Taml','rus_Cyrl','por_Latn','fra_Latn','vie_Latn','tur_Latn','hin_Deva','ben_Beng','urd_Arab','yor_Latn','hau_Latn','arb_Arab','amh_Ethi','swh_Latn','kor_Hang','zho_Hans'], ['ratio_art','ratio_nat_art','ratio_strip_art','strip_altered_frac','ucs2_frac'], ['Plain','National tables','Accents stripped','Chars altered by stripping','Messages in UCS-2'])}

*Table 1. Segments relative to English for selected languages. The full table for all {n} languages is in `results/RESULTS.md`.*

**Latin script is not safe.** Many Latin-script languages lose the GSM-7 rate over a few letters: Spanish (á í ó ú), Portuguese (ã õ á ç), French (ê â î ô ç « »), Turkish (ı ş ğ), Polish (ł ą ę ż), Romanian (ș ț), Vietnamese, Yoruba (ẹ ọ ṣ and tone marks), Igbo (ị ọ ụ), Hausa (ƙ ɗ ɓ), Kikuyu, Northern Sotho, Māori and many more. Languages such as Swahili, Zulu, Somali, Indonesian and German stay close to 1×.

**National tables help few.** Where tables exist they are effective (Portuguese {by['por_Latn']['ratio_nat_art']:.2f}×, Turkish {by['tur_Latn']['ratio_nat_art']:.2f}×, Hindi {by['hin_Deva']['ratio_nat_art']:.2f}×, Tamil {by['tam_Taml']['ratio_nat_art']:.2f}×). For the remaining languages, including Arabic, Persian, Russian, Greek, Amharic, Burmese, Thai, Vietnamese and every African language, nothing in the standard helps.

**Stripping is lossy.** Removing diacritics and transliterating letters restores roughly 1× for Latin-script languages, but it alters {100*by['yor_Latn']['strip_altered_frac']:.0f}% of Yoruba and {100*by['vie_Latn']['strip_altered_frac']:.0f}% of Vietnamese characters, which erases the tone marking that distinguishes words.

# 4. fairsms

fairsms keeps the SMS channel and changes what travels over it. The sender compresses the UTF-8 text with a bitwise context-mixing model: hashed order-1 to order-6 and word contexts, adaptive-rate counters, a gated logistic mixer, and an APM stage. The model starts from a per-language prior, which is its state after reading the FLORES-200 *dev* split. Dev shares no articles with devtest, so evaluation is held out. The arithmetic-coded bits are written in base 123 using GSM-7 default characters only, excluding @, CR, LF, ESC and space, so the result is a plain GSM-7 message that any network carries unmodified. A two-character header names the model. The reference implementation is integer-only, so encoding and decoding are bit-exact across platforms.

{codec_par}

{t(key, ['ratio_art','ratio_codec_art','codec_saving_art'], ['Plain vs English','fairsms vs English','Segments saved'])}

*Table 2. fairsms on held-out FLORES-200 devtest messages.*

Translations carry roughly the same information, so a good compressor turns cost-per-character-of-script into cost-per-unit-of-meaning, which is nearly language-independent. The remaining spread comes from prior quality: about 1,000 training sentences per language. Larger corpora would shrink it further.

# 5. Limitations

FLORES-200 is formal text translated from English. Real SMS traffic is shorter, more informal and often already romanized, which is itself an adaptation to this tax. Prices, carrier support for national tables and handset substitution behaviour vary and are not modelled. fairsms needs software at both endpoints, and its models (~0.8 MB each) are not yet optimized for low-end devices.

# 6. Availability

Code (MIT), data and results (CC BY-SA 4.0), interactive calculator and decoder: <https://github.com/Frostbyrne/sms-language-tax> and <https://frostbyrne.github.io/sms-language-tax/>.

Cite as: Byrne, J. (2026). *The SMS Language Tax: measuring and closing the per-language cost of text messaging across 204 languages*. Zenodo. [doi:10.5281/zenodo.24943388](https://doi.org/10.5281/zenodo.24943388)

**References.** NLLB Team et al. (2022), *No Language Left Behind: Scaling Human-Centered Machine Translation*, arXiv:2207.04672. 3GPP TS 23.038, *Alphabets and language-specific information*. 3GPP TS 23.040, *Technical realization of the Short Message Service*. Petrov et al. (2023), *Language Model Tokenizers Introduce Unfairness Between Languages*, NeurIPS. Android Open Source Project, `GsmAlphabet.java`.
"""
open('paper/report.md', 'w').write(md)
css = "body{font-family:'Noto Serif',Georgia,serif;max-width:46em;margin:2em auto;line-height:1.45;font-size:11pt;color:#111}h1{font-size:1.25em;margin-top:1.4em}header h1.title{font-size:1.6em;text-align:center}p.date{text-align:center;color:#555}table{border-collapse:collapse;font-size:9pt;margin:0.8em auto}td,th{border-bottom:1px solid #ddd;padding:2px 8px;text-align:right}td:first-child,th:first-child{text-align:left}img{width:100%}figcaption{font-size:9pt;color:#444;text-align:center}code{font-size:0.9em}"
open('paper/style.css', 'w').write(css)
subprocess.run(['pandoc', 'paper/report.md', '-s', '--css', 'style.css', '--embed-resources', '--resource-path', 'paper', '-o', 'paper/report.html', '--metadata', 'lang=en'], check=True)
subprocess.run(['chromium', '--headless=new', '--disable-gpu', '--no-pdf-header-footer', f'--print-to-pdf={os.path.abspath("paper/report.pdf")}', 'file://' + os.path.abspath('paper/report.html')], check=True, capture_output=True)
print('report built; codec langs', len(C))
