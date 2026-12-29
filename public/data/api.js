// Consultas que a tela faz. Rodam em segundo plano (Web Worker), para a câmera não travar.
import { lookup } from './lookup.js';
import { browse, cardsById, versions } from './providers.js';
import { info } from './info.js';
import { getCached, sweep, DAY } from './http.js';

export const api = {
  async config() {
    let fx = await getCached('https://open.er-api.com/v6/latest/USD', DAY / 2).catch(() => null);
    if (!fx?.rates) { // câmbio reserva, do Banco Central Europeu
      const f = await getCached('https://api.frankfurter.dev/v1/latest?base=USD', DAY / 2).catch(() => null);
      if (f?.rates) fx = { rates: { USD: 1, ...f.rates }, time_last_update_unix: Date.parse(f.date) / 1000 };
    }
    return { rates: fx?.rates ?? null, ratesAt: fx?.time_last_update_unix ?? null };
  },
  lookup,
  info: async card => ({ info: await info(card) }),
  versions: async ({ game, name = '', ids }) => ({ cards: ids ? await cardsById(game, ids) : await versions(game, name.trim()) }),
  browse: ({ game, page }) => browse(game, page),
};

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data: { id, name, data } }) => {
    try { self.postMessage({ id, out: await api[name](data) }); }
    catch (err) { console.error(err); self.postMessage({ id, failed: true }); }
  };
  setTimeout(() => sweep().catch(() => {}), 20e3);
}
