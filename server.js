import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { lookup } from './lib/lookup.js';
import { browse, cardsById, versions } from './lib/providers.js';
import { info } from './lib/info.js';
import { getCached, DAY } from './lib/http.js';
import { GAMES } from './public/parse.js';

const PORT = process.env.PORT || 3000;
const ROOT = path.join(import.meta.dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.gz': 'application/octet-stream', '.webmanifest': 'application/manifest+json' };
const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Permissions-Policy': 'camera=(self), microphone=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' data: blob:; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
};

// Limite por visitante, para ninguém gastar a cota das APIs sozinho.
const hits = new Map();
setInterval(() => hits.clear(), 60e3).unref();
const allow = (req, kind, max) => {
  const ip = (process.env.TRUST_PROXY ? req.headers['x-forwarded-for']?.split(',').at(-1)?.trim() : null) || req.socket.remoteAddress;
  const n = (hits.get(kind + ip) ?? 0) + 1;
  hits.set(kind + ip, n);
  return n <= max;
};

const json = (res, status, body) => { res.writeHead(status, { ...SECURITY, 'Content-Type': TYPES['.js'].replace('text/javascript', 'application/json'), 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
async function body(req, max) {
  const parts = []; let size = 0;
  for await (const p of req) { size += p.length; if (size > max) throw Object.assign(new Error('grande demais'), { status: 413 }); parts.push(p); }
  try { return JSON.parse(Buffer.concat(parts).toString()) ?? {}; } catch { throw Object.assign(new Error('JSON inválido'), { status: 400 }); }
}
const clean = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

const api = {
  'GET /api/config': async (req, res) => {
    let fx = await getCached('https://open.er-api.com/v6/latest/USD', DAY / 2).catch(() => null);
    if (!fx?.rates) { // câmbio reserva, do Banco Central Europeu
      const f = await getCached('https://api.frankfurter.dev/v1/latest?base=USD', DAY / 2).catch(() => null);
      if (f?.rates) fx = { rates: { USD: 1, ...f.rates }, time_last_update_unix: Date.parse(f.date) / 1000 };
    }
    json(res, 200, { rates: fx?.rates ?? null, ratesAt: fx?.time_last_update_unix ?? null });
  },
  'POST /api/lookup': async (req, res) => {
    if (!allow(req, 'l', 90)) return json(res, 429, { error: 'Muitas consultas seguidas. Espere um minuto.' });
    const b = await body(req, 8e3);
    json(res, 200, await lookup({ text: clean(b.text, 1500), name: clean(b.name, 80).trim(), game: b.game in GAMES ? b.game : 'auto', loose: b.loose === true }));
  },
  'POST /api/info': async (req, res) => {
    if (!allow(req, 'i', 90)) return json(res, 429, { error: 'Muitas consultas seguidas. Espere um minuto.' });
    const b = await body(req, 2e3);
    if (typeof b.game !== 'string' || !Object.hasOwn(GAMES, b.game)) return json(res, 400, { error: 'Jogo inválido.' });
    json(res, 200, { info: await info({ game: b.game, id: clean(b.id, 80), number: clean(b.number, 40), set: clean(b.set, 120) }) });
  },
  'POST /api/versions': async (req, res) => {
    if (!allow(req, 'v', 60)) return json(res, 429, { error: 'Muitas consultas seguidas. Espere um minuto.' });
    const b = await body(req, 2e3);
    const ids = Array.isArray(b.ids) ? b.ids.filter(i => typeof i === 'string' && /^[\w.!?-]{1,40}$/.test(i)) : null;
    json(res, 200, { cards: ids ? await cardsById(b.game, ids) : await versions(b.game, clean(b.name, 80).trim()) });
  },
  'POST /api/browse': async (req, res) => {
    if (!allow(req, 'b', 60)) return json(res, 429, { error: 'Muitas páginas seguidas. Espere um minuto.' });
    const b = await body(req, 1e3);
    if (typeof b.game !== 'string' || !Object.hasOwn(GAMES, b.game)) return json(res, 400, { error: 'Jogo inválido.' });
    const page = Number.isInteger(b.page) ? Math.min(Math.max(b.page, 1), 5000) : 1;
    json(res, 200, await browse(b.game, page));
  },
};

http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://x');
    const route = api[`${req.method} ${pathname}`];
    if (route) return await route(req, res);
    if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, { error: 'Método não aceito.' });
    const file = path.join(ROOT, path.normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname)));
    if (!file.startsWith(ROOT + path.sep)) return json(res, 404, { error: 'Não encontrado.' });
    const data = await readFile(file).catch(() => null);
    if (!data) return json(res, 404, { error: 'Não encontrado.' });
    res.writeHead(200, { ...SECURITY, 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': /vendor|fonts/.test(file) ? 'public, max-age=2592000' : 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (err) {
    if (!err.status) console.error(err);
    if (!res.headersSent) json(res, err.status ?? 502, { error: 'Não consegui consultar agora. Tente de novo.' });
    else res.end();
  }
}).listen(PORT, () => console.log(`Valecarta em http://localhost:${PORT}`));
