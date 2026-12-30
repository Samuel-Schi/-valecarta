// Cada jogo devolve cartas no mesmo formato:
// { game, id, name, set, number, rarity, image, url, source, prices: [{ label, amount, currency }] }
import { cached, getCached, getJson, DAY } from './http.js';
import { plain, similarity } from '../parse.js';

const enc = encodeURIComponent;
const num = v => (Number(v) > 0 ? Number(v) : null);
const settled = async jobs => (await Promise.allSettled(jobs)).flatMap(r => (r.status === 'fulfilled' && r.value ? [r.value] : []));
const price = (label, amount, currency) => (num(amount) ? [{ label, amount: num(amount), currency }] : []);

const collator = new Intl.Collator('en', { numeric: true });
const natural = (a, b) => collator.compare(String(a), String(b));
const today = () => new Date().toISOString().slice(0, 10);
/** Mais novos primeiro; o que ainda não foi lançado fica no fim, porque quase nunca tem preço. */
const newestFirst = (list, dateOf) => {
  const now = today(), date = x => String(dateOf(x) ?? '').slice(0, 10), late = x => date(x) > now;
  return [...list].sort((a, b) => late(a) - late(b) || date(b).localeCompare(date(a)));
};

/* ---------- Pokémon (TCGdex) ---------- */
export const DEX = 'https://api.tcgdex.net/v2';
const isPocket = id => /^(A\d|B\d|P-[AB])/.test(id); // Pokémon Pocket: cartas só digitais
const DEX_LABEL = { normal: 'Normal', holofoil: 'Holo', 'reverse-holofoil': 'Reverse holo', '1st-edition-holofoil': '1ª edição holo', '1st-edition': '1ª edição', 'unlimited-holofoil': 'Unlimited holo', unlimited: 'Unlimited' };

async function pokemonCard(id) {
  const c = await getCached(`${DEX}/en/cards/${enc(id)}`, DAY / 2);
  if (!c?.name) return null;
  const { tcgplayer: tp, cardmarket: cm } = c.pricing ?? {};
  const prices = Object.entries(tp ?? {}).filter(([, v]) => v && typeof v === 'object')
    .flatMap(([k, v]) => price(DEX_LABEL[k] ?? k, v.marketPrice ?? v.midPrice ?? v.lowPrice, 'USD'));
  if (cm) prices.push(...price('Europa (Cardmarket)', cm.trend || cm.avg30 || cm.avg, 'EUR'), ...price('Europa, holo', cm['trend-holo'] || cm['avg30-holo'], 'EUR'));
  // O TCGdex não tem imagem de algumas coleções; a foto do produto no TCGplayer cobre a falta.
  const variants = (c.variants_detailed ?? []).filter(v => v.thirdParty?.tcgplayer);
  const product = Object.values(tp ?? {}).find(v => v?.productId)?.productId ?? (variants.find(v => v.size === 'standard') ?? variants[0])?.thirdParty.tcgplayer;
  const photo = product ? `https://tcgplayer-cdn.tcgplayer.com/product/${product}_in_1000x1000.jpg` : null;
  return {
    game: 'pokemon', id: c.id, name: c.name, set: c.set?.name ?? '', number: c.set?.cardCount?.official ? `${c.localId}/${c.set.cardCount.official}` : c.localId,
    rarity: c.rarity ?? '', image: c.image ? `${c.image}/low.webp` : photo, imageAlt: c.image ? photo : null,
    url: tp ? tcgUrl(Object.values(tp).find(v => v?.productId)?.productId) : null, source: 'TCGplayer e Cardmarket, via TCGdex', prices,
  };
}
const tcgUrl = id => (id ? `https://www.tcgplayer.com/product/${id}` : null);

/** Cartas físicas com esse nome. Se nada bater, aceita o nome mais parecido, porque a câmera troca letras. */
async function dexByName(name) {
  const near = (list, by) => list.filter(c => !isPocket(c.id)).sort((a, b) => similarity(b.name, by) - similarity(a.name, by));
  // As duas línguas juntas: nem toda carta saiu em português.
  const both = await settled(['en', 'pt'].map(lang => getCached(`${DEX}/${lang}/cards?name=${enc(name)}`)));
  const list = near([...new Map(both.flat().reverse().map(c => [c.id, c])).values()], name);
  if (list.length) return list;
  const all = (await getCached(`${DEX}/en/cards`)) ?? [], tries = [name, ...name.split(/\s+/).filter(w => w.length >= 5)];
  let best = null, top = .74;
  for (const n of new Set(all.map(c => c.name))) for (const t of tries) { const s = similarity(n, t); if (s > top) { top = s; best = n; } }
  return best ? near(all.filter(c => c.name.includes(best)), best).map(c => ({ ...c, matchedName: best })) : [];
}
/** Lista leve (sem preço) de todas as versões, para a câmera comparar a arte. Os outros jogos já vêm completos na busca. */
export async function versions(game, name) {
  if (!name) return [];
  if (game === 'pokemon') return (await dexByName(name)).filter(c => c.image).slice(0, 260).map(c => ({ game, id: c.id, image: `${c.image}/low.webp` }));
  if (game === 'magic') return (await magicPrints(name)).map(c => ({ game, id: c.id, image: (c.image_uris ?? c.card_faces?.[0]?.image_uris)?.small })).filter(c => c.image).slice(0, 260);
  return [];
}
export async function cardsById(game, ids) {
  if (game === 'pokemon') return settled(ids.slice(0, 8).map(pokemonCard));
  if (game === 'magic') return (await settled(ids.slice(0, 8).map(id => getCached(`${SCRY}/cards/${enc(id)}`, DAY / 2)))).map(magicCard);
  return [];
}

async function pokemon({ number, total, name }) {
  if (number && total) {
    const sets = (await getCached(`${DEX}/en/sets`)) ?? [];
    const ids = sets.filter(s => !isPocket(s.id) && s.cardCount?.official === +total);
    const locals = [...new Set([number, String(+number), String(+number).padStart(3, '0')])];
    const found = await settled(ids.flatMap(s => locals.map(l => pokemonCard(`${s.id}-${l}`))));
    return [...new Map(found.map(c => [c.id, c])).values()];
  }
  if (!name) return [];
  const list = await dexByName(name);
  return settled(list.slice(0, 16).map(async c => { const card = await pokemonCard(c.id); return card && c.matchedName ? { ...card, matchedName: c.matchedName } : card; }));
}

/* ---------- Magic (Scryfall) ---------- */
export const SCRY = 'https://api.scryfall.com';
const magicCard = c => ({
  game: 'magic', id: c.id, name: c.name, set: c.set_name, number: `${c.set.toUpperCase()} ${c.collector_number}`, rarity: c.rarity ?? '',
  image: c.image_uris?.normal ?? c.card_faces?.[0]?.image_uris?.normal ?? null, url: c.scryfall_uri, source: 'TCGplayer e Cardmarket, via Scryfall',
  prices: [...price('Normal', c.prices?.usd, 'USD'), ...price('Foil', c.prices?.usd_foil, 'USD'), ...price('Foil etched', c.prices?.usd_etched, 'USD'),
    ...price('Europa (Cardmarket)', c.prices?.eur, 'EUR'), ...price('Europa, foil', c.prices?.eur_foil, 'EUR')],
});

async function magic({ set, number, name }) {
  if (set && number) {
    const c = await getCached(`${SCRY}/cards/${enc(set.toLowerCase())}/${enc(number)}`, DAY / 2);
    return c?.id ? [magicCard(c)] : [];
  }
  return name ? (await magicPrints(name)).slice(0, 24).map(magicCard).map(m => ({ ...m, matchedName: name })) : [];
}
/** Todas as impressões da carta, da mais nova para a mais antiga. */
async function magicPrints(name) {
  let c = await getCached(`${SCRY}/cards/named?fuzzy=${enc(name)}`);
  // Nome impresso em outro idioma, português incluído
  if (!c) c = (await getCached(`${SCRY}/cards/search?include_multilingual=true&q=${enc(`lang:any "${name.replace(/["\\]/g, '')}"`)}`))?.data?.[0];
  if (!c?.oracle_id) return [];
  const prints = await getCached(`${SCRY}/cards/search?order=released&unique=prints&q=${enc(`oracleid:${c.oracle_id} game:paper`)}`, DAY / 2);
  return prints?.data ?? [c];
}

/* ---------- Yu-Gi-Oh! (YGOPRODeck) ---------- */
export const YGO = 'https://db.ygoprodeck.com/api/v7';
async function yugioh({ code, passcode, name }) {
  let query, printed;
  if (code) {
    printed = await getCached(`${YGO}/cardsetsinfo.php?setcode=${enc(code)}`);
    if (Array.isArray(printed)) printed = printed[0];
    if (!printed?.name) return [];
    query = `name=${enc(printed.name)}`;
  } else if (passcode) query = `id=${enc(passcode)}`;
  else if (name) query = `fname=${enc(name)}`;
  else return [];
  let data = (await getCached(`${YGO}/cardinfo.php?${query}`))?.data;
  if (!data && name) data = (await getCached(`${YGO}/cardinfo.php?${query}&language=pt`))?.data;
  data = (data ?? []).slice();
  if (name && !code && !passcode) data.sort((a, b) => similarity(b.name, name) - similarity(a.name, name));
  const cards = data.slice(0, code || passcode ? 1 : 3).flatMap(c => {
    const p = c.card_prices?.[0] ?? {};
    const general = [...price('A partir de, qualquer edição', p.tcgplayer_price, 'USD'), ...price('Europa, qualquer edição', p.cardmarket_price, 'EUR')];
    const base = { game: 'yugioh', name: c.name, image: c.card_images?.[0]?.image_url_small ?? null, url: c.ygoprodeck_url, source: 'TCGplayer e Cardmarket, via YGOPRODeck' };
    const all = (c.card_sets ?? []).map((s, i) => ({ ...base, id: `${c.id}-${i}`, set: s.set_name, number: s.set_code, rarity: s.set_rarity, prices: [...price('Esta edição', s.set_price, 'USD'), ...general] }));
    return all.length ? all : [{ ...base, id: String(c.id), set: '', number: '', rarity: '', prices: general }];
  });
  if (code) {
    const mine = cards.filter(c => c.number === code);
    return mine.length ? mine : cards.slice(0, 1).map(c => ({ ...c, set: printed.set_name, number: code, rarity: printed.set_rarity }));
  }
  return cards.sort((a, b) => (b.prices[0]?.label === 'Esta edição') - (a.prices[0]?.label === 'Esta edição')).slice(0, 24);
}

/* ---------- Lorcana (Lorcast) ---------- */
export const LOR = 'https://api.lorcast.com/v0';
const lorcanaCard = c => ({
  game: 'lorcana', id: c.id, name: c.version ? `${c.name}, ${c.version}` : c.name, set: c.set?.name ?? '', number: `${c.collector_number} · ${c.set?.code ?? ''}`,
  rarity: c.rarity ?? '', image: c.image_uris?.digital?.normal ?? null, imageAlt: c.tcgplayer_id ? `https://tcgplayer-cdn.tcgplayer.com/product/${c.tcgplayer_id}_in_1000x1000.jpg` : null, url: tcgUrl(c.tcgplayer_id), source: 'TCGplayer, via Lorcast',
  prices: [...price('Normal', c.prices?.usd, 'USD'), ...price('Foil', c.prices?.usd_foil, 'USD')],
});
async function lorcana({ set, number, name }) {
  if (set && number) {
    const c = await getCached(`${LOR}/cards/${enc(set)}/${enc(number)}`, DAY / 2);
    return c?.id ? [lorcanaCard(c)] : [];
  }
  if (!name) return [];
  return ((await getCached(`${LOR}/cards/search?unique=prints&q=${enc(name)}`, DAY / 2))?.results ?? []).slice(0, 24).map(lorcanaCard);
}

/* ---------- Demais jogos (TCGCSV, cópia diária do TCGplayer) ---------- */
export const CSV = 'https://tcgcsv.com/tcgplayer';
export const CATEGORY = { onepiece: 68, digimon: 63, dbfusion: 80, fab: 62, starwars: 79, gundam: 86, riftbound: 89, dbsuper: 27, unionarena: 81, finalfantasy: 24, grandarchive: 74 };
const squash = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export const groupsOf = async game => newestFirst((await getCached(`${CSV}/${CATEGORY[game]}/groups`))?.results ?? [], g => g.publishedOn);
const groupCards = (game, g) => cached(`grupo2:${g.groupId}`, DAY, async () => {
  const base = `${CSV}/${CATEGORY[game]}/${g.groupId}`;
  const [products, prices] = await Promise.all([getJson(`${base}/products`), getJson(`${base}/prices`)]); // o bruto é grande; guarda só o resultado
  const byId = new Map();
  for (const p of prices?.results ?? []) byId.set(p.productId, [...(byId.get(p.productId) ?? []), ...price(p.subTypeName, p.marketPrice ?? p.midPrice ?? p.lowPrice, 'USD')]);
  return (products?.results ?? []).flatMap(p => {
    const ext = Object.fromEntries((p.extendedData ?? []).map(e => [e.name, e.value]));
    if (!ext.Number) return []; // caixas e boosters não têm número
    return [{ game, id: String(p.productId), name: p.name, set: g.name, number: ext.Number, rarity: ext.Rarity ?? '', image: p.imageUrl, url: p.url, source: 'TCGplayer, via TCGCSV', prices: byId.get(p.productId) ?? [] }];
  }).sort((a, b) => natural(a.number, b.number));
});

const syncing = new Map();
/** Baixa o jogo inteiro uma vez por dia para permitir busca por nome. */
function fullIndex(game) {
  let job = syncing.get(game);
  if (job && Date.now() - job.at < DAY) return job;
  job = { at: Date.now(), done: 0, total: 0, cards: null };
  syncing.set(game, job);
  (async () => {
    const groups = await groupsOf(game);
    job.total = groups.length;
    const cards = [];
    const parts = Array(groups.length), left = groups.keys();
    await Promise.all(Array.from({ length: 6 }, async () => { for (const i of left) { parts[i] = await groupCards(game, groups[i]).catch(() => []); job.done++; } }));
    cards.push(...parts.flat());
    if (!cards.length) throw new Error('lista vazia');
    job.cards = cards;
  })().catch(() => syncing.delete(game));
  return job;
}

/** A carta traz "BT5", a fonte escreve "BT-05"; e "BT01-03" reúne BT1, BT2 e BT3. */
function sameSet(abbreviation, prefix) {
  const r = /^([A-Z]+)-?(\d+)(?:-(\d+))?(?!\d)/.exec(abbreviation ?? ''), p = /^([A-Z]+)(\d+)$/.exec(prefix);
  return !!r && !!p && r[1] === p[1] && +p[2] >= +r[2] && +p[2] <= +(r[3] ?? r[2]);
}

const byPlainVersion = (a, b) => a.name.length - b.name.length;
const csvGame = game => async ({ code, set, number, name }) => {
  if (code || number) {
    const want = squash(code ?? number);
    const prefix = squash(set ?? (code.includes('-') ? code.split('-')[0] : code.slice(0, 3)));
    // "BT5-090 R" e "010/252": só interessa o que vem antes do espaço ou da barra.
    const hit = c => { const n = squash(String(c.number).trim().split(/[\/\s]/)[0]); return n === want || squash(c.number) === want || (set && n === squash(set) + want); };
    const all = await groupsOf(game), exact = all.filter(g => sameSet(g.abbreviation, prefix));
    const near = all.filter(g => !exact.includes(g) && (squash(g.abbreviation).includes(prefix) || squash(g.name).startsWith(prefix)));
    const groups = [...exact, ...near].slice(0, 8);
    let found = (await settled(groups.map(g => groupCards(game, g)))).flat().filter(hit);
    if (!found.length && code) found = (syncing.get(game)?.cards ?? []).filter(hit);
    return found.sort(byPlainVersion).slice(0, 24);
  }
  if (!name) return [];
  const job = fullIndex(game);
  if (!job.cards) return Object.assign([], { warming: { game, done: job.done, total: job.total } });
  const q = plain(name);
  return job.cards.map(c => ({ c, s: plain(c.name).includes(q) ? 1 : similarity(c.name, name) })).filter(x => x.s > 0.6)
    .sort((a, b) => b.s - a.s || byPlainVersion(a.c, b.c)).slice(0, 24).map(x => x.c);
};

/* ---------- Fontes reservas ----------
   Só entram quando a principal falha ou não conhece o código. */
const reserve = {
  async onepiece({ code }) {
    const r = code && await getCached(`https://optcgapi.com/api/${code.startsWith('ST') ? 'decks' : 'sets'}/card/${enc(code)}/`, DAY / 2);
    return (Array.isArray(r) ? r : []).map(c => ({ game: 'onepiece', id: `opt-${c.card_image_id}`, name: c.card_name, set: c.set_name, number: c.card_set_id, rarity: c.rarity ?? '', image: c.card_image, url: null, source: 'OPTCG API', prices: price('Preço de mercado', c.market_price, 'USD') }));
  },
  async starwars({ set, number }) {
    const c = set && number && await getCached(`https://api.swu-db.com/cards/${enc(set.toLowerCase())}/${enc(number)}`, DAY / 2);
    return c?.Name ? [{ game: 'starwars', id: `swu-${c.Set}-${c.Number}`, name: [c.Name, c.Subtitle].filter(Boolean).join(' - '), set: c.Set, number: c.Number, rarity: c.Rarity ?? '', image: c.FrontArt, url: tcgUrl(c.tcgplayerId), source: 'TCGplayer, via SWU-DB', prices: price(c.VariantType ?? 'Normal', c.MarketPrice ?? c.LowPrice, 'USD') }] : [];
  },
  async digimon({ code }) {
    const r = code && await getCached(`https://digimoncard.io/api-public/search?card=${enc(code)}`, DAY);
    return (Array.isArray(r) ? r : []).slice(0, 1).map(c => ({ game: 'digimon', id: `dgm-${c.id}`, name: c.name, set: [].concat(c.set_name ?? '')[0], number: c.id, rarity: (c.rarity ?? '').toUpperCase(), image: `https://images.digimoncard.io/images/cards/${c.id}.jpg`, url: null, source: 'Digimoncard.io (sem preço)', prices: [] }));
  },
  async riftbound({ set, number, total }) {
    const r = set && total && await getCached(`https://api.riftcodex.com/cards/riftbound/${enc(`${set}-${number}-${total}`.toLowerCase())}`, DAY);
    return (Array.isArray(r) ? r : []).map(c => ({ game: 'riftbound', id: `rift-${c.id}`, name: c.name, set: c.set?.label ?? '', number: `${set}-${number}/${total}`, rarity: c.classification?.rarity ?? '', image: c.media?.image_url ?? null, url: tcgUrl(c.tcgplayer_id), source: 'Riftcodex (sem preço)', prices: [] }));
  },
};
const withReserve = (game, main) => async q => {
  let failure = null, found = [];
  try { found = await main(q); } catch (e) { failure = e; }
  if (found.length || found.warming) return found;
  const spare = await reserve[game](q).catch(() => []);
  if (!spare.length && failure) throw failure;
  return spare;
};

export const PROVIDERS = { pokemon, magic, yugioh, lorcana, ...Object.fromEntries(Object.keys(CATEGORY).map(g => [g, reserve[g] ? withReserve(g, csvGame(g)) : csvGame(g)])) };

/* ---------- Navegar por jogo, em páginas ----------
   Cada função devolve { cards, total }; total é null enquanto a fonte ainda não informou. */
export const PAGE = 30;
const slice = (list, page) => list.slice((page - 1) * PAGE, page * PAGE);

let dexOrder = { from: null, list: [] }; // ordenar 20 mil cartas a cada página pesaria no aparelho
const BROWSE = {
  async pokemon(page) {
    const [sets, all] = await Promise.all([getCached(`${DEX}/en/sets`), getCached(`${DEX}/en/cards`)]);
    if (dexOrder.from !== all) {
      const order = new Map((sets ?? []).map((s, i) => [s.id, i])), setOf = c => c.id.slice(0, c.id.lastIndexOf('-'));
      dexOrder = { from: all, list: (all ?? []).filter(c => !isPocket(c.id)).sort((a, b) => (order.get(setOf(b)) ?? -1) - (order.get(setOf(a)) ?? -1) || natural(a.localId, b.localId)) };
    }
    const { list } = dexOrder;
    return { cards: await settled(slice(list, page).map(c => pokemonCard(c.id))), total: list.length };
  },
  async magic(page) {
    // O Scryfall entrega 175 por vez, então uma página nossa pode cair em duas deles.
    const from = (page - 1) * PAGE, first = Math.floor(from / 175), last = Math.floor((from + PAGE - 1) / 175);
    const get = n => getCached(`${SCRY}/cards/search?order=released&unique=prints&q=${enc(`game:paper date<=${today()}`)}&page=${n + 1}`, DAY);
    const a = await get(first);
    let data = a?.data ?? [];
    if (last > first && a?.has_more) data = data.concat((await get(last))?.data ?? []);
    return { cards: data.slice(from - first * 175, from - first * 175 + PAGE).map(magicCard), total: a?.total_cards ?? 0 };
  },
  async yugioh(page) {
    const r = await getCached(`${YGO}/cardinfo.php?num=${PAGE}&offset=${(page - 1) * PAGE}&sort=new&startdate=2002-01-01&enddate=${today()}&dateregion=tcg`);
    return { cards: (r?.data ?? []).map(c => {
      const s = c.card_sets?.[0], p = c.card_prices?.[0] ?? {};
      return { game: 'yugioh', id: s ? `${c.id}-0` : String(c.id), name: c.name, set: s?.set_name ?? '', number: s?.set_code ?? '', rarity: s?.set_rarity ?? '', image: c.card_images?.[0]?.image_url_small ?? null, url: c.ygoprodeck_url, source: 'TCGplayer e Cardmarket, via YGOPRODeck',
        prices: [...price('Esta edição', s?.set_price, 'USD'), ...price('A partir de, qualquer edição', p.tcgplayer_price, 'USD'), ...price('Europa, qualquer edição', p.cardmarket_price, 'EUR')] };
    }), total: r?.meta?.total_rows ?? 0 };
  },
  async lorcana(page) {
    const sets = newestFirst((await getCached(`${LOR}/sets`))?.results ?? [], s => s.released_at);
    const groups = await Promise.all(sets.map(async s => { const r = await getCached(`${LOR}/sets/${enc(s.id)}/cards`); return (Array.isArray(r) ? r : r?.results ?? []).sort((a, b) => natural(a.collector_number, b.collector_number)); }));
    const list = groups.flat();
    return { cards: slice(list, page).map(lorcanaCard), total: list.length };
  },
};
const browseCsv = game => async page => {
  // Navegar baixa só as coleções da página. A lista completa custa centenas de pedidos à ponte, então fica para a
  // busca por nome; se ela já foi baixada nesta visita, dá para mostrar também o total.
  const job = syncing.get(game);
  if (job?.cards) return { cards: slice(job.cards, page), total: job.cards.length };
  const list = [];
  for (const g of await groupsOf(game)) {
    list.push(...await groupCards(game, g).catch(() => []));
    if (list.length > page * PAGE) return { cards: slice(list, page), total: null };
  }
  return { cards: slice(list, page), total: list.length };
};
for (const g of Object.keys(CATEGORY)) BROWSE[g] = browseCsv(g);

export async function browse(game, page) {
  const { cards, total } = await BROWSE[game](page);
  return { cards, page, size: PAGE, total };
}
