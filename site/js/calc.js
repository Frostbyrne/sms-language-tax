// "Try it" calculator and the fairsms decoder.
import { segment, nonGsmChars, normalizePunct } from './sms.js';
import { encodeMessage, decodeMessage, parseHeader, VERSION, ALPHABET } from './codec.js';
import { loadModel, modelIdFor, codeForId, loadLangs } from './models.js';
import { h, fmtInt, fmtPct, fmtRatio, codepoint, showChar, debounce, plural } from './util.js';

const $ = id => document.getElementById(id);
const SEGBAR_MAX = 24;

function segbar(el, n) {
  el.replaceChildren();
  for (let i = 0; i < Math.min(n, SEGBAR_MAX); i++) el.append(h('span'));
  if (n > SEGBAR_MAX) el.append(h('span', { class: 'more' }, `+${n - SEGBAR_MAX}`));
}

function segWord(n) { return plural(n, 'segment'); }

/** Segment count with the empty message treated as zero. */
function countSegments(t) {
  if (!t.length) return { encoding: 'GSM-7', segments: 0, septets: 0 };
  return segment(t);
}

export function initCalculator({ rows, examples, onLangChange }) {
  const byCode = new Map(rows.map(r => [r.code, r]));
  const msg = $('msg'), langSel = $('lang'), norm = $('norm');
  let exampleCode = null;          // set while the textarea holds an untouched example
  let token = 0;                   // guards against out-of-order async encodes
  let lastEncoded = '';

  // Language selector: every language that has data, by name.
  const opts = [...rows].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  for (const r of opts) langSel.append(h('option', { value: r.code }, `${r.name} (${r.code})`));

  // Example chips.
  const exWrap = $('examples');
  for (const code of examples.featured) {
    if (!examples.texts[code] || !byCode.has(code)) continue;
    exWrap.append(h('button', {
      type: 'button', class: 'chip', 'data-code': code, 'aria-pressed': 'false',
      onclick: () => loadExample(code, true),
    }, byCode.get(code).name.replace(/ \(.*\)$/, '')));
  }

  function markChips() {
    for (const b of exWrap.querySelectorAll('.chip')) b.setAttribute('aria-pressed', String(b.dataset.code === exampleCode));
  }

  function loadExample(code, focus) {
    msg.value = examples.texts[code] || '';
    exampleCode = code;
    if (langSel.value !== code) { langSel.value = code; onLangChange?.(code); }
    markChips();
    update();
    if (focus) msg.focus({ preventScroll: true });
  }

  function text() { return norm.checked ? normalizePunct(msg.value) : msg.value; }

  // ---- plain SMS ----
  function renderPlain(t) {
    const r = countSegments(t);
    const ucs = r.encoding === 'UCS-2';
    $('plain-seg').textContent = r.segments;
    $('plain-seg-u').textContent = segWord(r.segments);
    const enc = $('plain-enc');
    enc.textContent = r.encoding;
    enc.classList.toggle('ucs2', ucs);
    segbar($('plain-bar'), r.segments);
    const chars = [...t].length;
    $('plain-meta').replaceChildren(...(ucs
      ? [h('b', {}, fmtInt(r.units)), ' UTF-16 units. UCS-2 fits 70 in a single SMS, 67 per part when split.']
      : [h('b', {}, fmtInt(r.septets)), ` septets for ${fmtInt(chars)} characters. GSM-7 fits 160 in a single SMS, 153 per part when split.`]));

    // Characters forcing UCS-2.
    const trig = nonGsmChars(t);
    $('trig-wrap').hidden = !trig.length;
    if (trig.length) {
      const set = new Set(trig);
      const counts = new Map();
      for (const ch of t) if (set.has(ch)) counts.set(ch, (counts.get(ch) || 0) + 1);
      const sorted = [...counts].sort((a, b) => b[1] - a[1]);
      const nTrig = sorted.reduce((a, [, c]) => a + c, 0);
      $('trig-count').textContent = `${fmtInt(nTrig)} of ${fmtInt(chars)} characters (${sorted.length} distinct) are outside GSM-7 and force UCS-2:`;
      const chips = sorted.slice(0, 12).map(([ch, c]) => h('span', { class: 't', title: `${codepoint(ch)} appears ${c}×` },
        h('span', { class: 'c' }, showChar(ch)), h('span', { class: 'cp' }, `${codepoint(ch)} ×${c}`)));
      if (sorted.length > 12) chips.push(h('span', { class: 't' }, `+${sorted.length - 12} more`));
      $('triggers').replaceChildren(...chips);
      // Highlighted preview (DOM nodes, never innerHTML). Skipped when nearly everything is a trigger.
      const preview = $('preview');
      preview.hidden = nTrig / Math.max(1, chars) > 0.4;
      const frag = document.createDocumentFragment();
      let run = '';
      for (const ch of t) {
        if (set.has(ch)) { if (run) { frag.append(run); run = ''; } frag.append(h('mark', {}, ch)); } else run += ch;
      }
      if (run) frag.append(run);
      preview.replaceChildren(frag);
    }

    // Compare with the English version of the same example.
    const cmp = $('eng-compare');
    if (exampleCode && exampleCode !== 'eng_Latn' && examples.texts.eng_Latn) {
      const e = countSegments(norm.checked ? normalizePunct(examples.texts.eng_Latn) : examples.texts.eng_Latn).segments;
      cmp.hidden = false;
      cmp.replaceChildren('The same paragraph in English needs ', h('b', {}, `${e} ${segWord(e)}`),
        r.segments && e ? `, so this costs ${fmtRatio(r.segments / e, 1)} as much.` : '.');
    } else cmp.hidden = true;
    return r;
  }

  // ---- fairsms ----
  const status = $('codec-status'), body = $('codec-body');
  function setStatus(kind, textOrNodes) {
    status.className = 'status' + (kind === 'err' ? ' err' : '');
    status.replaceChildren(...(kind === 'load' ? [h('span', { class: 'spinner', 'aria-hidden': 'true' })] : []), textOrNodes || '');
    status.hidden = !textOrNodes;
  }

  async function renderCodec(t, plain) {
    const my = ++token;
    const code = langSel.value;
    const row = byCode.get(code);
    if (!t.length) { body.hidden = true; $('codec-card').removeAttribute('aria-busy'); setStatus('info', 'Type a message to see the fairsms encoding.'); return; }
    let model;
    const slow = setTimeout(() => { if (my === token) setStatus('load', `Loading the ${row?.name || code} model (about 1 MB, cached after the first time)…`); }, 120);
    try { model = await loadModel(code); }
    catch (e) {
      clearTimeout(slow);
      if (my !== token) return;
      body.hidden = true; $('codec-card').removeAttribute('aria-busy'); setStatus('err', e.code === 'missing' ? `No fairsms model is published for ${row?.name || code} yet. Pick another language to try the codec.` : e.message); return;
    }
    clearTimeout(slow);
    if (my !== token) return;
    let enc, ok;
    try {
      const id = await modelIdFor(code);
      enc = encodeMessage(t, model, id);
      ok = decodeMessage(enc, model) === t;
    } catch (e) {
      if (my !== token) return;
      body.hidden = true; setStatus('err', `Encoding failed: ${e.message}`); return;
    }
    if (my !== token) return;
    body.classList.remove('pending'); $('codec-card').removeAttribute('aria-busy');
    lastEncoded = enc;
    const r = segment(enc);
    setStatus('info', '');
    body.hidden = false;
    $('codec-seg').textContent = r.segments;
    $('codec-seg-u').textContent = segWord(r.segments);
    segbar($('codec-bar'), r.segments);
    $('codec-meta').replaceChildren(h('b', {}, fmtInt(enc.length)), ` GSM-7 characters (2 header + ${fmtInt(enc.length - 2)} payload). `,
      ok ? 'Verified: decodes back exactly.' : h('strong', { class: 'na' }, 'Warning: round-trip check failed.'));
    $('encoded').value = enc;

    const p = plain.segments, c = r.segments, v = $('codec-verdict');
    if (c < p) v.replaceChildren(h('strong', {}, `Saves ${p - c} of ${p} ${segWord(p)} (${fmtPct(1 - c / p)}).`),
      ` Both sides need the fairsms decoder; the network just sees ordinary GSM-7 text.`);
    else if (c === p) v.replaceChildren(h('strong', {}, 'Same cost as plain SMS.'), ' For this message, plain SMS is just as cheap and needs no decoder.');
    else v.replaceChildren(h('strong', {}, 'Plain SMS is cheaper here.'),
      ` fairsms pays off on longer messages and on text that would otherwise go out as UCS-2. Check that the model matches the language of the text.`);
  }

  const codecSoon = debounce((t, plain) => renderCodec(t, plain), 160);
  function update() {
    const t = text();
    const plain = renderPlain(t);
    body.classList.add('pending'); $('codec-card').setAttribute('aria-busy', 'true');
    if (!t.length) renderCodec(t, plain); else codecSoon(t, plain);
  }

  msg.addEventListener('input', () => { if (exampleCode) { exampleCode = null; markChips(); } update(); });
  norm.addEventListener('change', update);
  langSel.addEventListener('change', () => {
    const code = langSel.value;
    // An untouched example follows the language; edited text stays.
    if ((exampleCode || !msg.value.trim()) && examples.texts[code]) loadExample(code, false);
    else update();
    onLangChange?.(code);
  });

  $('copy-enc').addEventListener('click', async e => {
    const b = e.currentTarget;
    try { await navigator.clipboard.writeText(lastEncoded); b.textContent = 'Copied'; }
    catch { $('encoded').select(); b.textContent = 'Press Ctrl+C'; }
    setTimeout(() => { b.textContent = 'Copy'; }, 1500);
  });
  $('to-decoder').addEventListener('click', () => {
    $('dec-in').value = lastEncoded;
    document.getElementById('decode').scrollIntoView({ block: 'start' });
    runDecode();
    $('dec-in').focus({ preventScroll: true });
  });

  // ---- decoder ----
  const decStatus = $('dec-status'), decOut = $('dec-out');
  function decSet(kind, msgText) {
    decStatus.className = 'status' + (kind === 'err' ? ' err' : '');
    decStatus.replaceChildren(...(kind === 'load' ? [h('span', { class: 'spinner', 'aria-hidden': 'true' })] : []), msgText || '');
  }
  let decToken = 0;
  async function runDecode() {
    const my = ++decToken;
    const s = $('dec-in').value.replace(/\s+/g, '');
    decOut.textContent = '';
    if (!s) { decSet('info', ''); return; }
    if (s.length < 3) { decSet('err', 'That is too short to be a fairsms message.'); return; }
    const alpha = new Set(ALPHABET);
    const hdr = alpha.has(s[0]) && alpha.has(s[1]) ? parseHeader(s) : null;
    if (!hdr) { decSet('err', 'Not a fairsms message: the header characters are not in the fairsms alphabet.'); return; }
    if (hdr.version !== VERSION) { decSet('err', `This does not look like a fairsms message: its header reads as format version ${hdr.version}, and this page decodes version ${VERSION}.`); return; }
    const langs = await loadLangs();
    const code = await codeForId(hdr.modelId);
    if (!code) { decSet('err', `Unknown language model id ${hdr.modelId} (this page knows ${langs.length} languages).`); return; }
    const name = byCode.get(code)?.name || code;
    decSet('load', `Language: ${name} (${code}). Loading model…`);
    let model;
    try { model = await loadModel(code); }
    catch (e) { if (my === decToken) decSet('err', e.message); return; }
    if (my !== decToken) return;
    try {
      const out = decodeMessage(s, model);
      decOut.textContent = out;
      decSet('info', out.includes('�')
        ? `Language: ${name} (${code}). Some bytes did not decode cleanly; the message may have been altered in transit.`
        : `Language: ${name} (${code}). ${fmtInt([...out].length)} characters decoded from ${fmtInt(s.length)}.`);
    } catch (e) {
      const m = /^bad char (.*)$/s.exec(e.message);
      decSet('err', m ? `The message contains “${m[1]}” (${codepoint(m[1])}), which is not in the fairsms alphabet. It may have been altered in transit.` : `Decoding failed: ${e.message}`);
    }
  }
  $('dec-btn').addEventListener('click', runDecode);
  $('dec-in').addEventListener('paste', () => setTimeout(runDecode, 0));

  return {
    setLang(code) {
      if (!byCode.has(code)) return;
      langSel.value = code;
      if ((exampleCode || !msg.value.trim()) && examples.texts[code]) loadExample(code, false); else update();
    },
    start(code) { loadExample(code, false); },
  };
}
