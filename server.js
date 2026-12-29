// Servidor para rodar no computador (e reserva no Render). Na Cloudflare ele não é usado.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import bridge from './worker/index.js';

const PORT = process.env.PORT || 3000;
const ROOT = path.join(import.meta.dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.gz': 'application/octet-stream', '.webmanifest': 'application/manifest+json' };
// Mesmos cabeçalhos de segurança da Cloudflare: o primeiro bloco de public/_headers.
const HEADERS = Object.fromEntries((await readFile(path.join(ROOT, '_headers'), 'utf8')).split(/\r?\n\r?\n/)[0].split(/\r?\n/).slice(1).map(l => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));

const hits = new Map();
setInterval(() => hits.clear(), 60e3).unref();
const env = { LIMITE: { limit: async ({ key }) => { hits.set(key, (hits.get(key) ?? 0) + 1); return { success: hits.get(key) <= 900 }; } } };

http.createServer(async (req, res) => {
  const say = (status, text) => { res.writeHead(status, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text); };
  try {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname.startsWith('/p/')) {
      const ip = (process.env.TRUST_PROXY ? req.headers['x-forwarded-for']?.split(',').at(-1)?.trim() : null) || req.socket.remoteAddress;
      const r = await bridge.fetch(new Request(new URL(pathname, 'http://localhost'), { method: req.method, headers: { 'CF-Connecting-IP': ip } }), env);
      res.writeHead(r.status, Object.fromEntries(r.headers));
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (!['GET', 'HEAD'].includes(req.method)) return say(405, 'Método não aceito.');
    const file = path.join(ROOT, path.normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname)));
    const data = file.startsWith(ROOT + path.sep) && !file.endsWith('_headers') ? await readFile(file).catch(() => null) : null;
    if (!data) return say(404, 'Não encontrado.');
    res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': /vendor|fonts/.test(file) ? 'public, max-age=2592000' : 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) say(err instanceof URIError ? 400 : 500, 'Não consegui responder agora.'); else res.end();
  }
}).listen(PORT, () => console.log(`Valecarta em http://localhost:${PORT}`));
