import json, glob, os, langcodes
raw = {}
for f in sorted(glob.glob('results/shards/raw*.json')): raw.update(json.load(open(f)))
raw = dict(sorted(raw.items()))
strip = json.load(open('results/strip.json'))
for c in raw: raw[c]['seg_strip_art'] = strip[c]['seg_strip_art']; raw[c]['strip_altered_frac'] = strip[c]['strip_altered_frac']
codec = {os.path.basename(f)[:-5]: json.load(open(f)) for f in glob.glob('results/codec/*.json')}
E = raw['eng_Latn']; EC = codec.get('eng_Latn')
rows = []
MACRO = dict(plt='mlg', gaz='orm', als='sqi', ydd='yid', khk='mon', ory='ori', lvs='lav', npi='nep', ayr='aym', pes='fas', pbt='pus',
             quy='que', zsm='msa', uzn='uzb', swh='swa', arb='ara')
HARD = dict(azj=10e6, azb=24e6, kmr=15e6, cjk=1.3e6, lus=0.9e6, kbp=1.0e6, taq=0.9e6, knc=4.0e6, dik=1.4e6)
# rows whose speakers are already counted in another row (dialects, second scripts) -> weight 0 in population-weighted stats
ZERO_W = {'acm_Arab','acq_Arab','aeb_Arab','ajp_Arab','apc_Arab','ars_Arab','ary_Arab','arz_Arab','arb_Latn','zho_Hant','ace_Arab','bjn_Arab',
          'min_Arab','kas_Deva','knc_Arab','taq_Latn','twi_Latn'}
from collections import Counter
namecount = Counter(langcodes.get(c.split('_')[0]).display_name() for c in raw)
for c, r in raw.items():
    lang, script = c.split('_')
    L = langcodes.get(lang)
    name = L.display_name().replace(' (individual language)', '')
    if namecount[L.display_name()] > 1:
        name = langcodes.get(f"{lang}-{script}").display_name().replace(' (individual language)', '')
    try: pop = langcodes.get(MACRO.get(lang, lang)).speaking_population()
    except Exception: pop = 0
    if lang in HARD: pop = HARD[lang]
    row = dict(code=c, name=name, script=script, speakers=pop, weight=0 if c in ZERO_W else pop,
        ratio_sent=r['seg_default_sent']/E['seg_default_sent'], ratio_art=r['seg_default_art']/E['seg_default_art'],
        ratio_nat_art=r['seg_national_art']/E['seg_default_art'], ratio_strip_art=r['seg_strip_art']/E['seg_default_art'],
        ucs2_frac=r['ucs2_frac_default_art'], strip_altered_frac=r['strip_altered_frac'], ucs2_frac_sent=r['ucs2_frac_default_sent'], sent_ucs2_le3=r['sent_ucs2_le3'],
        trigger_char_frac=r['trigger_char_frac'], triggers=r['triggers'][:8], tables=r.get('tables_art'),
        seg_art=r['seg_default_art'], seg_sent=r['seg_default_sent'], seg_nat_art=r['seg_national_art'], seg_strip_art=r['seg_strip_art'],
        chars=r['chars'], utf16=r['utf16'], utf8=r['utf8'])
    if c in codec and EC:
        k = codec[c]
        row.update(seg_codec_art=k['seg_codec_art'], seg_codec_sent=k['seg_codec_sent'], ratio_codec_art=k['seg_codec_art']/E['seg_default_art'],
                   codec_saving_art=1-k['seg_codec_art']/r['seg_default_art'], model_gz_bytes=k['model_gz_bytes'], roundtrip_fail=k['roundtrip_fail'],
                   codec_chars_art=k['codec_chars_art'])
    if script != 'Latn':
        row['ratio_strip_art'] = None; row['strip_altered_frac'] = None; row['seg_strip_art'] = None
    rows.append(row)
rows.sort(key=lambda x: -x['ratio_art'])
json.dump(rows, open('results/summary.json','w'), ensure_ascii=False, indent=0)
print(f"{'code':10} {'name':22} {'spk(M)':>7} {'art':>5} {'sent':>5} {'nat':>5} {'strip':>5} {'ucs2%':>5} {'codec':>5}")
for x in rows[:40] + [None] + rows[-15:]:
    if x is None: print('...'); continue
    print(f"{x['code']:10} {x['name'][:22]:22} {x['speakers']/1e6:7.1f} {x['ratio_art']:5.2f} {x['ratio_sent']:5.2f} {x['ratio_nat_art']:5.2f} {(x['ratio_strip_art'] or float('nan')):5.2f} {100*x['ucs2_frac']:5.0f} {x.get('ratio_codec_art',float('nan')):5.2f}")
