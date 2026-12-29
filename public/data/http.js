// Acesso às APIs externas, direto do aparelho: intervalo mínimo por site e cache.
export const DAY = 24 * 3600e3;

// Estas fontes não aceitam acesso direto do navegador; passam pela ponte em worker/index.js.
const BRIDGE = { 'tcgcsv.com': '/p/csv', 'api.swu-db.com': '/p/swu' };
const GAP = { 'api.scryfall.com': 110, 'tcgcsv.com': 60, 'db.ygoprodeck.com': 100, 'api.tcgdex.net': 30, 'api.lorcast.com': 100 };
const nextSlot = new Map();

export async function getJson(url) {
  const { host, pathname } = new URL(url), bridge = BRIDGE[host];
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(host) ?? 0);
  if (at - now > 60e3) throw new Error(`fila cheia para ${host}`);
  nextSlot.set(host, at + (GAP[host] ?? 100));
  if (at > now) await new Promise(r => setTimeout(r, at - now));
  const target = bridge ? new URL(bridge + pathname, globalThis.location?.origin ?? 'http://localhost') : url;
  const res = await fetch(target, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20e3) });
  // 400/404 = "não existe essa carta" nestas APIs
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`${host} respondeu ${res.status}`);
  return res.json();
}

const mem = new Map();
const flying = new Map();

/* Cópia guardada no aparelho, para a próxima visita abrir na hora. */
const STORE = 'valecarta-dados-1', KEEP = 8 * DAY;
const store = globalThis.caches?.open(STORE).catch(() => null) ?? Promise.resolve(null);
const keyFor = key => 'https://cache.valecarta/' + encodeURIComponent(key);
async function readCopy(key) {
  const r = await (await store)?.match(keyFor(key));
  return r ? { at: +r.headers.get('x-at'), value: await r.json() } : null;
}
const writeCopy = async (key, { at, value }) => (await store)?.put(keyFor(key), new Response(JSON.stringify(value), { headers: { 'x-at': String(at) } }));
/** Apaga o que já venceu, para não encher o aparelho. */
export async function sweep() {
  const c = await store;
  for (const req of (await c?.keys()) ?? []) { const r = await c.match(req); if (r && Date.now() - r.headers.get('x-at') > KEEP) await c.delete(req); }
}

/** Guarda o resultado de `make` por `ttl`. Se a API cair, usa a cópia antiga. */
export async function cached(key, ttl, make) {
  if (flying.has(key)) return flying.get(key);
  const job = (async () => {
    const hit = mem.get(key) ?? await readCopy(key).catch(() => null);
    if (hit && Date.now() - hit.at < ttl) { remember(key, hit); return hit.value; }
    try {
      const entry = { at: Date.now(), value: await make() };
      remember(key, entry);
      writeCopy(key, entry).catch(() => {}); // sem espaço no aparelho: segue só na memória
      return entry.value;
    } catch (err) {
      if (hit) return hit.value;
      throw err;
    }
  })().finally(() => flying.delete(key));
  flying.set(key, job);
  return job;
}

function remember(key, entry) {
  mem.delete(key);
  mem.set(key, entry);
  if (mem.size > 1500) mem.delete(mem.keys().next().value);
}

export const getCached = (url, ttl = DAY) => cached(url, ttl, () => getJson(url));
