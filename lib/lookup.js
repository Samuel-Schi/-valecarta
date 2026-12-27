import { parseCodes, similarity } from '../public/parse.js';
import { PROVIDERS } from './providers.js';

const nameOnly = s => s.replace(/\s*\(.*$/, '');

/** Junta código lido + nome lido e devolve as cartas mais prováveis. */
export async function lookup({ text = '', name = '', game = 'auto', loose = false }) {
  const codes = parseCodes(text, game);
  const failures = [];
  const run = async (g, q) => {
    try { return await PROVIDERS[g](q); } catch (e) { failures.push(e.message); return []; }
  };

  let groups = await Promise.all(codes.map(c => run(c.game, c)));
  let cards = groups.flat();
  if (name && cards.length > 1) {
    // O nome desempata, por exemplo, duas coleções de Pokémon com 165 cartas.
    const scored = cards.map((c, i) => ({ c, i, s: similarity(nameOnly(c.name), name) }));
    const best = Math.max(...scored.map(x => x.s));
    if (best >= 0.5) cards = scored.filter(x => x.s >= best - 0.15).sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.c);
  }

  let warming = null;
  if (!cards.length && name) {
    // "Automático" só tenta por nome nos jogos que respondem na hora.
    const games = game === 'auto' ? ['magic', 'pokemon', 'yugioh', 'lorcana'] : [game];
    groups = await Promise.all(games.map(g => run(g, { name })));
    warming = groups.find(g => g.warming)?.warming ?? null;
    const score = c => similarity(nameOnly(c.name), c.matchedName ?? name);
    const ranked = groups.map(g => ({ g, s: Math.max(0, ...g.map(score)) })).filter(x => x.g.length && (loose || x.s >= 0.75)).sort((a, b) => b.s - a.s);
    cards = loose ? ranked.flatMap(x => x.g) : (ranked[0]?.g ?? []);
  }

  const unique = [...new Map(cards.map(c => [`${c.game}:${c.id}`, c])).values()].slice(0, 40).map(({ matchedName, ...c }) => c);
  return { cards: unique, exact: codes.length > 0 && unique.length > 0, warming, sourceDown: !unique.length && failures.length > 0 };
}
