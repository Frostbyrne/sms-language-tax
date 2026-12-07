// Language list, model ids, and model loading (fetch + gunzip + deserialize), with caching.
import { Model } from './codec.js';

let langsPromise = null;
/** Sorted language codes; a code's index is its fairsms model id (written into the message header). */
export function loadLangs() {
  if (!langsPromise) {
    langsPromise = fetch('data/langs.txt')
      .then(r => { if (!r.ok) throw new Error(`langs.txt: HTTP ${r.status}`); return r.text(); })
      .then(t => t.split(/\r?\n/).map(s => s.trim()).filter(Boolean).sort());
  }
  return langsPromise;
}

export async function modelIdFor(code) {
  const langs = await loadLangs();
  const i = langs.indexOf(code);
  if (i < 0) throw new Error(`Unknown language code ${code}`);
  return i;
}

export async function codeForId(id) {
  const langs = await loadLangs();
  return langs[id];
}

async function gunzip(buf) {
  const u8 = new Uint8Array(buf);
  // If the server already decoded it (Content-Encoding: gzip), the gzip magic is gone.
  if (!(u8[0] === 0x1f && u8[1] === 0x8b)) return u8;
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser lacks DecompressionStream; please use a current browser.');
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const cache = new Map();
/**
 * Load the fairsms prior for a language. Resolves to a Model; rejects with err.code === 'missing'
 * if no model file exists for that language.
 */
export function loadModel(code) {
  if (!cache.has(code)) {
    const p = (async () => {
      const r = await fetch(`models/${encodeURIComponent(code)}.bin.gz`);
      if (!r.ok) {
        const e = new Error(r.status === 404 ? `No fairsms model is published for ${code} yet.` : `Model download failed (HTTP ${r.status}).`);
        e.code = r.status === 404 ? 'missing' : 'http';
        throw e;
      }
      const raw = await gunzip(await r.arrayBuffer());
      return Model.deserialize(raw);
    })();
    p.catch(() => cache.delete(code)); // allow retry
    cache.set(code, p);
  }
  return cache.get(code);
}

export function isModelCached(code) { return cache.has(code); }
