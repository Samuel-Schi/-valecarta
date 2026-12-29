// Ficha da carta: tipo, texto, força e artista. Em português quando a fonte tem.
// Devolve { facts: [[rótulo, valor]], text: [{ title, body }], lang, source } ou null.
import { getCached, DAY } from './http.js';
import { CSV, CATEGORY, DEX, LOR, SCRY, YGO, groupsOf } from './providers.js';

const enc = encodeURIComponent, WEEK = 7 * DAY;
const facts = list => list.filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : String(v)]);
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** As fontes mandam HTML solto no texto; aqui vira texto puro. */
export const clean = s => String(s ?? '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&(#\d+|\w+);/g, (m, e) => (e[0] === '#' ? String.fromCodePoint(Math.min(+e.slice(1), 0x10ffff)) : ENTITY[e] ?? m)).replace(/[ \t\r]+/g, ' ').replace(/ ?\n\s*/g, '\n').trim();
const texts = list => list.map(([title, body]) => ({ title: clean(title), body: clean(body) })).filter(t => t.title || t.body);

async function pokemon({ id }) {
  const get = lang => getCached(`${DEX}/${lang}/cards/${enc(id)}`, WEEK).catch(() => null);
  const pt = await get('pt'), c = pt?.name ? pt : await get('en');
  if (!c?.name) return null;
  return {
    lang: c === pt ? 'pt' : 'en', source: 'TCGdex',
    facts: facts([['Tipo', c.types], ['PS', c.hp], ['Estágio', c.stage], ['Evolui de', c.evolveFrom], ['Fraqueza', c.weaknesses?.map(w => `${w.type} ${w.value ?? ''}`.trim())], ['Recuo', c.retreat], ['Artista', c.illustrator]]),
    text: texts([...(c.abilities ?? []).map(a => [a.name, a.effect]), ...(c.attacks ?? []).map(a => [[a.name, a.damage].filter(Boolean).join(' · '), a.effect]), ...(c.effect ? [['', c.effect]] : [])]),
  };
}

async function magic({ id, number }) {
  const [set, n] = String(number).split(' ');
  const pt = set && n ? await getCached(`${SCRY}/cards/${enc(set.toLowerCase())}/${enc(n)}/pt`, WEEK).catch(() => null) : null;
  const c = pt?.id ? pt : await getCached(`${SCRY}/cards/${enc(id)}`, WEEK);
  if (!c?.id) return null;
  const faces = c.card_faces ?? [c];
  return {
    lang: c === pt ? 'pt' : 'en', source: 'Scryfall',
    facts: facts([['Tipo', faces[0].printed_type_line ?? c.type_line], ['Custo', faces[0].mana_cost], ['Força e resistência', faces[0].power != null ? `${faces[0].power}/${faces[0].toughness}` : null], ['Lealdade', faces[0].loyalty], ['Artista', c.artist]]),
    text: texts(faces.map(f => [faces.length > 1 ? f.printed_name ?? f.name : '', f.printed_text ?? f.oracle_text])),
  };
}

async function yugioh({ id }) {
  const code = parseInt(id), get = tail => getCached(`${YGO}/cardinfo.php?id=${code}${tail}`, WEEK).catch(() => null);
  if (!code) return null;
  const pt = (await get('&language=pt'))?.data?.[0], c = pt ?? (await get(''))?.data?.[0];
  if (!c) return null;
  return {
    lang: pt ? 'pt' : 'en', source: 'YGOPRODeck',
    facts: facts([['Nome impresso', pt && pt.name !== pt.name_en ? pt.name : null], ['Tipo', c.humanReadableCardType ?? c.type], ['Atributo', c.attribute], ['Nível', c.level], ['Ataque', c.atk], ['Defesa', c.def], ['Arquétipo', c.archetype]]),
    text: texts([['', c.desc]]),
  };
}

async function lorcana({ number }) {
  const [n, set] = String(number).split(' · ');
  if (!n || !set) return null;
  const c = await getCached(`${LOR}/cards/${enc(set)}/${enc(n)}`, WEEK);
  if (!c?.id) return null;
  return {
    lang: 'en', source: 'Lorcast',
    facts: facts([['Tipo', c.type], ['Tinta', c.inks ?? c.ink], ['Custo', c.cost], ['Força', c.strength], ['Vontade', c.willpower], ['Lore', c.lore], ['Artista', c.illustrators]]),
    text: texts([['', c.text]]),
  };
}

const LABEL = { CardType: 'Tipo', 'Card Type': 'Tipo', Class: 'Classe', Color: 'Cor', Element: 'Elemento', Domain: 'Domínio', Aspect: 'Aspecto', Level: 'Nível', 'Level (Lv.)': 'Nível', Cost: 'Custo', 'Play Cost': 'Custo', PlayCost: 'Custo', RequiredEnergy: 'Energia', Life: 'Vida', Power: 'Poder', DP: 'DP', BattlePointBP: 'BP', 'Attack Points': 'Ataque', 'Hit Points': 'Vida', HP: 'Vida', Might: 'Poder', Counterplus: 'Counter', Attribute: 'Atributo', Subtypes: 'Subtipo', Trait: 'Traço', Traits: 'Traços', SpecialTrait: 'Traço', Job: 'Classe', SeriesName: 'Série', Era: 'Era', Artist: 'Artista' };
const csv = async ({ game, id, set }) => {
  const g = (await groupsOf(game)).find(x => x.name === set);
  const p = g && (await getCached(`${CSV}/${CATEGORY[game]}/${g.groupId}/products`))?.results?.find(x => String(x.productId) === String(id));
  if (!p) return null;
  const ext = p.extendedData ?? [], used = new Set();
  return {
    lang: 'en', source: 'TCGCSV',
    facts: facts(ext.flatMap(e => (LABEL[e.name] && !used.has(LABEL[e.name]) && used.add(LABEL[e.name]) ? [[LABEL[e.name], clean(e.value)]] : []))),
    text: texts(ext.filter(e => ['Description', 'CardText', 'Trigger', 'Effect'].includes(e.name)).map(e => ['', e.value])),
  };
};

const INFO = { pokemon, magic, yugioh, lorcana };
export async function info(card) {
  const out = await (INFO[card.game] ?? csv)(card);
  return out && (out.facts.length || out.text.length) ? out : null;
}
