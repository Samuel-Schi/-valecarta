// Ponte para as fontes que não aceitam acesso direto do navegador.
// O site em si é entregue pela Cloudflare, sem passar por aqui.
const SOURCES = [
  [/^\/p\/csv(\/tcgplayer\/\d{1,4}(?:\/groups|\/\d{1,9}\/(?:products|prices)))$/, 'https://tcgcsv.com'],
  [/^\/p\/swu(\/cards\/[a-z0-9]{1,8}\/[A-Za-z0-9]{1,8})$/, 'https://api.swu-db.com'],
];
const HOURS = 12 * 3600;
const fail = (status, error) => Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

export default {
  async fetch(request, env) {
    if (request.method !== 'GET') return fail(405, 'Método não aceito.');
    const { pathname } = new URL(request.url);
    const [target] = SOURCES.flatMap(([re, base]) => { const m = re.exec(pathname); return m ? [base + m[1]] : []; });
    if (!target) return fail(404, 'Não encontrado.');

    // Baixar um jogo inteiro usa cerca de 220 pedidos.
    const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
    if (env.LIMITE && !(await env.LIMITE.limit({ key: ip })).success) return fail(429, 'Muitas consultas seguidas. Espere um minuto.');

    try {
      const res = await fetch(target, {
        headers: { 'User-Agent': 'Valecarta/1.0.0', Accept: 'application/json' }, signal: AbortSignal.timeout(15e3),
        cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': HOURS, 404: 3600, '500-599': 0 } },
      });
      if (!res.ok) { await res.body?.cancel(); return fail(res.status === 404 || res.status === 400 ? 404 : 502, 'A fonte não respondeu.'); }
      return new Response(res.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
    } catch (err) {
      console.error(JSON.stringify({ message: 'fonte fora do ar', target, error: String(err) }));
      return fail(502, 'A fonte não respondeu.');
    }
  },
};
