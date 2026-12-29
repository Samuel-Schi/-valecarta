// Lê o texto do OCR e descobre quais códigos de carta aparecem nele.
// Usado no navegador (para saber se vale consultar o preço) e no servidor.

export const GAMES = {
  pokemon:   'Pokémon',
  magic:     'Magic',
  yugioh:    'Yu-Gi-Oh!',
  onepiece:  'One Piece',
  lorcana:   'Lorcana',
  digimon:   'Digimon',
  dbfusion:  'Dragon Ball Fusion World',
  fab:       'Flesh and Blood',
  starwars:  'Star Wars Unlimited',
  gundam:    'Gundam',
  riftbound: 'Riftbound',
  dbsuper:   'Dragon Ball Super (Masters)',
  unionarena: 'Union Arena',
  finalfantasy: 'Final Fantasy',
  grandarchive: 'Grand Archive',
};

const LANG = '(?:EN|PT|ES|FR|DE|IT|JP|JA|KR|SP|PH)';
const SWU = new Set(['SOR', 'SHD', 'TWI', 'JTL', 'LOF', 'SEC', 'IBH', 'LAW']);
const D = '[0-9OQILSB]'; // dígitos e as letras que o OCR costuma trocar por eles
const digits = s => s.replace(/[OQ]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8');

export const plain = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function similarity(a, b) {
  a = plain(a); b = plain(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

/** Devolve [{ game, code | set, number, total | passcode }] do mais provável ao menos provável. */
export function parseCodes(raw, game = 'auto') {
  const text = String(raw ?? '').toUpperCase().replace(/[–—_~]/g, '-').replace(/\s*-\s*/g, '-').replace(/\s*\/\s*/g, '/');
  const out = [];
  const seen = new Set();
  const add = c => {
    if (game !== 'auto' && c.game !== game) return;
    const key = JSON.stringify(c);
    if (!seen.has(key)) { seen.add(key); out.push(c); }
  };
  const each = (re, fn) => { for (const m of text.matchAll(re)) fn(m); };

  // Bandai: PREFIXO00-000. O ícone de raridade colado no fim costuma virar mais um ou dois dígitos: BT5-1090.
  each(new RegExp(`(?<![A-Z0-9])([0OQ]P|EB|PRB|ST|BT|EX|RB|LM|FB|FS|SB|GD|[G6S][D0OQ](?=[0OQ][1-9IL]-))(${D}{1,2})-(?:(${D}{3})(?!\\d{3})|(${D}{2})(?!\\d))`, 'g'), m => {
    // "GD01" sai muito como "6001", porque o G e o D são quadrados.
    const p = m[1].replace(/^[0Q]P$/, 'OP').replace(/^[G6S][D0OQ]$/, 'GD'), set = digits(m[2]);
    let num = digits(m[3] ?? m[4]);
    if (p !== 'ST' && num.length < 3) return; // faltou um dígito na leitura
    if (p === 'ST' && set.length === 1) num = num.slice(0, 2); // Digimon: ST1-03
    const code = `${p}${set}-${num}`;
    if (['OP', 'EB', 'PRB'].includes(p)) add({ game: 'onepiece', code });
    else if (['BT', 'EX', 'RB', 'LM'].includes(p)) add({ game: 'digimon', code });
    else if (['FB', 'FS', 'SB'].includes(p)) add({ game: 'dbfusion', code });
    else if (p === 'GD') add({ game: 'gundam', code });
    else if (num.length === 2) add({ game: 'digimon', code });
    // ST01-001 existe em One Piece e em Gundam: os dois viram candidatos.
    else { add({ game: 'onepiece', code }); add({ game: 'gundam', code }); }
  });
  if (game === 'onepiece' || game === 'digimon')
    each(/(?<![A-Z0-9])P-(\d{3})(?!\d)/g, m => add({ game, code: `P-${m[1]}` }));

  // Estes repetem o formato de outros jogos, então só valem com o jogo escolhido.
  if (game === 'dbsuper') each(new RegExp(`(?<![A-Z0-9])(BT|EX|EB|SD|TB|XD|DB|P)(${D}{0,2})-(${D}{2,3})(?!\\d)`, 'g'), m => add({ game, code: `${m[1]}${digits(m[2])}-${digits(m[3])}` }));
  if (game === 'unionarena') each(/(?<![A-Z0-9])([A-Z]{2,3}\d{2}(?:BT|ST|NC))\/([A-Z0-9]{2,4}-\d-\d{3})/g, m => add({ game, set: m[1], number: `${m[1]}/${m[2]}` }));
  if (game === 'finalfantasy') each(/(?<![A-Z0-9])(\d{1,2})-(\d{3})([CRHLS])(?![A-Z])/g, m => add({ game, code: `${m[1]}-${m[2]}${m[3]}` }));

  // Riftbound: OGN-001/298
  each(/(?<![A-Z0-9])(OG[NS]|SFD|UNL|[A-Z]{3})\s*[-•·.*]?\s*(\d{3}[A-Z]?)\/(\d{3})(?!\d)/g, m => {
    if (game === 'riftbound' || /^(OG[NS]|SFD|UNL)$/.test(m[1])) add({ game: 'riftbound', set: m[1], number: m[2], total: m[3] });
  });

  // Yu-Gi-Oh!: MRD-EN071 (o código em português tem o mesmo número do inglês)
  each(new RegExp(`(?<![A-Z0-9])([A-Z0-9]{3,4})-${LANG}([A-Z]?)(${D}{2,3})(?![0-9])`, 'g'), m => add({ game: 'yugioh', code: `${m[1]}-EN${m[2]}${digits(m[3])}` }));

  // Lorcana: 43/204 • EN • 9
  each(new RegExp(`(\\d{1,3})\\/(204|207|216|222|223|\\d{3})\\D{0,4}${LANG}\\D{1,4}(\\d{1,2})(?!\\d|\\/)`, 'g'), m => add({ game: 'lorcana', number: String(+m[1]), total: m[2], set: String(+m[3]) }));
  const isLorcana = out.some(c => c.game === 'lorcana') && game === 'auto';

  // Sigla da coleção junto do idioma: "DSK • EN", "MEW PT", "SOR EN"
  const sets = [...text.matchAll(new RegExp(`(?<![A-Z0-9])([A-Z0-9]{3,4})\\s*[•·.*:«»+-]?\\s*${LANG}(?![A-Z0-9])`, 'g'))]
    .map(m => m[1]).filter(s => /[A-Z]/.test(s));
  const fractions = [...text.matchAll(/(?<!\d)(\d{1,3})\/(\d{2,3})(?!\d)/g)].map(m => ({ number: m[1], total: m[2] }));

  if (!isLorcana) {
    for (const f of fractions) {
      for (const s of sets) if (SWU.has(s) || game === 'starwars') add({ game: 'starwars', set: s, number: f.number, total: f.total });
      if (!sets.some(s => SWU.has(s)) && !out.some(c => c.game === 'riftbound')) add({ game: 'pokemon', ...f });
    }
    for (const s of sets) {
      if (SWU.has(s)) continue;
      // Número do Magic (nunca o ano do ©): 0123 ou 123/281, às vezes com a letra da raridade colada
      const n = text.match(/(?<![\d/])(?:[CURMTSL]\s*)?(?!(?:199|20[0-3])\d)(\d{3,4})(?![\d/])/)?.[1] ?? fractions[0]?.number;
      if (n) add({ game: 'magic', set: s, number: String(+n) });
    }
  }

  // Flesh and Blood: WTR001 / 1HP001
  each(/(?<![A-Z0-9-])([A-Z0-9][A-Z]{2}|[A-Z]{2}\d)([\dOQ]\d{2}|\d[OQ]\d)(?![\dA-Z/-])/g, m => add({ game: 'fab', code: m[1] + digits(m[2]) }));

  // Yu-Gi-Oh!: senha de 8 dígitos no canto inferior esquerdo
  each(/(?<!\d)(\d{8})(?!\d)/g, m => add({ game: 'yugioh', passcode: String(+m[1]) }));

  return out.slice(0, 5);
}

/** Aproveita a linha mais parecida com um nome de carta no topo. */
export function guessName(raw) {
  const lines = String(raw ?? '').split('\n')
    .map(l => l.replace(/\b(BASIC|STAGE\s*\d|B[ÁA]SICO|EST[ÁA]GIO\s*\d|HP|PS)\b.*$/i, '')
      .replace(/[^\p{L}\p{N}'’.,\- &]/gu, ' ').replace(/(^|\s)\d{3,}(?=\s|$)/g, ' ').replace(/(^|\s)\S(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(l => (l.match(/\p{L}/gu) ?? []).length >= 4);
  return lines.sort((a, b) => b.length - a.length)[0]?.slice(0, 60) ?? '';
}
