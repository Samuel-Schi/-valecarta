// Acesso às APIs externas: identificação, intervalo mínimo por site e cache.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const UA = process.env.APP_USER_AGENT || 'Valecarta/1.0.0';
const DIR = process.env.CACHE_DIR || path.join(import.meta.dirname, '..', '.cache');
export const DAY = 24 * 3600e3;

const GAP = { 'api.scryfall.com': 510, 'tcgcsv.com': 110, 'db.ygoprodeck.com': 100, 'api.tcgdex.net': 30, 'api.lorcast.com': 100 };
const nextSlot = new Map();

async function getJson(url) {
  const { host } = new URL(url);
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(host) ?? 0);
  if (at - now > 60e3) throw new Error(`fila cheia para ${host}`);
  nextSlot.set(host, at + (GAP[host] ?? 100));
  if (at > now) await new Promise(r => setTimeout(r, at - now));
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15e3) });
  // 400/404 = "não existe essa carta" nestas APIs
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`${host} respondeu ${res.status}`);
  return res.json();
}

const mem = new Map();
const flying = new Map();
const fileFor = key => path.join(DIR, createHash('sha1').update(key).digest('hex') + '.json');

/** Guarda o resultado de `make` por `ttl`. Se a API cair, usa a cópia antiga. */
export async function cached(key, ttl, make) {
  let hit = mem.get(key);
  if (!hit) {
    try { hit = JSON.parse(await readFile(fileFor(key), 'utf8')); } catch { /* sem cópia em disco */ }
  }
  if (hit && Date.now() - hit.at < ttl) { remember(key, hit); return hit.value; }
  if (flying.has(key)) return flying.get(key);
  const job = (async () => {
    try {
      const entry = { at: Date.now(), value: await make() };
      remember(key, entry);
      try {
        await mkdir(DIR, { recursive: true });
        const tmp = `${fileFor(key)}.${process.pid}.tmp`;
        await writeFile(tmp, JSON.stringify(entry));
        await rename(tmp, fileFor(key));
      } catch { /* disco somente leitura: segue só na memória */ }
      return entry.value;
    } catch (err) {
      if (hit) return hit.value;
      throw err;
    } finally { flying.delete(key); }
  })();
  flying.set(key, job);
  return job;
}

function remember(key, entry) {
  mem.delete(key);
  mem.set(key, entry);
  if (mem.size > 3000) mem.delete(mem.keys().next().value);
}

export const getCached = (url, ttl = DAY) => cached(url, ttl, () => getJson(url));
