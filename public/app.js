import { GAMES, parseCodes, similarity } from '/parse.js';
import { canvas, findInPhoto, locate, makeVotes, readCard, refine, sharpness, strip } from '/scan.js';
import { rankByArt } from '/match.js';
import { CURRENCIES, convert, format, cents } from '/money.js';

const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('valecarta:' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('valecarta:' + k, JSON.stringify(v)); } catch { /* navegação privada */ } },
};
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null)); return n; };
const icon = name => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS(s.namespaceURI, 'use'); u.setAttribute('href', '#i-' + name); s.setAttribute('aria-hidden', 'true'); s.append(u); return s; };
const button = (className, text, onclick, ico) => el('button', { className, type: 'button', onclick }, ico ? icon(ico) : null, text);

const state = {
  currency: store.get('currency', navigator.language === 'pt-BR' || !navigator.language.startsWith('pt') ? 'BRL' : 'EUR'),
  game: store.get('game', 'auto'), saved: store.get('history', []), recent: store.get('recent', []),
  rates: null, ratesAt: null, samples: [],
};
if (!CURRENCIES.some(c => c[0] === state.currency)) state.currency = 'BRL';
if (!(state.game in GAMES)) state.game = 'auto';

/* ---------- preços ---------- */
const inMine = p => (p ? convert(p.amount, p.currency, state.currency, state.rates) : null);
const show = p => { const v = inMine(p); return v == null ? (p ? format(p.amount, p.currency) : 'Sem preço') : format(v, state.currency); };
const converted = p => !!p && p.currency !== state.currency && inMine(p) != null;
/** Diz de onde o valor veio: convertido, original da fonte ou impossível de converter. */
function tag(p) {
  if (!p) return null;
  if (converted(p)) return el('span', { className: 'tag' }, icon('convert'), `Convertido de ${format(p.amount, p.currency)}`);
  return el('span', { className: 'tag plain', textContent: p.currency === state.currency ? 'Valor original' : 'Sem conversão' });
}
const priceTag = p => el('span', { className: 'price' + (p ? '' : ' none') }, el('b', { textContent: show(p) }), tag(p));
const day = () => (state.ratesAt ? ` de ${new Date(state.ratesAt * 1000).toLocaleDateString('pt-BR')}` : '');
const rate = from => `${format(1, from)} vale cerca de ${format(convert(1, from, state.currency, state.rates), state.currency)}`;
function origin(p) {
  if (converted(p)) return el('p', { className: 'origin' }, el('strong', {}, icon('convert'), 'Valor convertido'), `O preço original é ${format(p.amount, p.currency)}. Pelo câmbio${day()}, ${rate(p.currency)}.`);
  return p.currency === state.currency
    ? el('p', { className: 'origin same' }, el('strong', {}, 'Valor original'), 'Este é o preço da fonte, sem conversão.')
    : el('p', { className: 'origin same' }, el('strong', {}, 'Valor não convertido'), `O câmbio não está disponível agora, então o preço aparece em ${p.currency}.`);
}

/** Baixa uma biblioteca só quando ela é usada. Se falhar, a próxima chamada tenta de novo. */
const scripts = new Map();
function script(src) {
  if (!scripts.has(src)) scripts.set(src, new Promise((ok, no) => {
    const s = el('script', { src, onload: ok, onerror: () => { s.remove(); scripts.delete(src); no(new Error('Não consegui preparar a leitura. Verifique a internet.')); } });
    document.head.append(s);
  }));
  return scripts.get(src);
}

/* ---------- movimento (sem ele o site funciona igual) ---------- */
const calm = matchMedia('(prefers-reduced-motion: reduce)'), wide = matchMedia('(min-width: 60rem)');
const canMove = () => !calm.matches && !document.hidden;
const fadeIn = (nodes, frames, duration, gap) => nodes.forEach((n, i) => n.animate(frames, { duration, delay: i * gap, easing: 'ease-out', fill: 'backwards' }));
function revealGrid(list) {
  if (canMove()) fadeIn([...list.children].slice(0, 12), { opacity: [.2, 1], translate: ['0 10px', '0 0'] }, 220, 20);
}
function stick() {
  const s = $('detail').querySelector('.sticker');
  if (s && canMove()) s.animate({ scale: [1.25, 1], opacity: [.3, 1] }, { duration: 320, easing: 'cubic-bezier(.3,1.5,.6,1)' });
}
function tilt(node) {
  if (calm.matches || !matchMedia('(hover: hover)').matches) return;
  script('/vendor/vanilla-tilt.min.js').then(() => { if (node.isConnected) window.VanillaTilt.init(node, { max: 12, speed: 400, glare: true, 'max-glare': .3, gyroscope: false }); }).catch(() => {});
}

/* ---------- peças ---------- */
const keyOf = c => `${c.game}:${c.id}`;
const metaOf = (c, withGame = true) => [withGame ? GAMES[c.game] : null, c.set, c.number, c.rarity].filter(Boolean).join(' · ');
function picture(image, big, spare) {
  const none = () => el('span', { className: 'art noart', textContent: 'Sem imagem' });
  if (!image) return none();
  // O TCGdex tem a mesma imagem em tamanho maior; o TCGplayer, em tamanho menor.
  const fit = u => (big ? u?.replace(/\/low\.webp$/, '/high.webp') : u?.replace(/_in_1000x1000\.jpg$/, '_200w.jpg'));
  const [src, ...next] = [...new Set([fit(image), image, fit(spare), spare])].filter(Boolean);
  const img = el('img', { className: 'art', alt: '', loading: big ? 'eager' : 'lazy', referrerPolicy: 'no-referrer', src });
  img.onerror = () => { if (next.length) img.src = next.shift(); else img.replaceWith(none()); };
  return img;
}
const tile = (c, onclick) => el('button', { className: 'tile', type: 'button', onclick }, picture(c.image, false, c.imageAlt), el('span', { className: 'name', textContent: c.name }), el('span', { className: 'meta', textContent: metaOf(c) }), priceTag(c.prices[0]));
const bones = n => Array.from({ length: n }, () => {
  const line = () => el('span', { className: 'bone line' });
  return el('li', {}, el('div', { className: 'tile' }, el('span', { className: 'art bone' }), line(), line(), line()));
});
const photoButton = text => { const i = el('input', { type: 'file', accept: 'image/*' }); i.onchange = pickFile; return el('label', { className: 'quiet' }, icon('image-up'), text, i); };

let toastTimer;
function toast(text, undo) {
  clearTimeout(toastTimer);
  $('toast').replaceChildren(el('span', { textContent: text }), ...(undo ? [button('link', 'Desfazer', () => { undo(); $('toast').hidden = true; })] : []));
  // Com a câmera aberta, o aviso precisa ficar dentro da janela dela para aparecer.
  ($('cam').open ? $('cam') : document.body).append($('toast'));
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
}

/* ---------- navegação ----------
   Cada tela tem endereço próprio, então voltar, recarregar e compartilhar funcionam. */
const found = new Map(); // resultados desta visita, por número de busca
let route = { view: 'home' }, lastScroll = 0;
const urlOf = r => {
  if (r.view === 'list') return '/?lista=1';
  if (r.browse) return `/?jogo=${r.game}${r.page > 1 ? `&pagina=${r.page}` : ''}`;
  if (r.view === 'home' || !r.q) return '/';
  const p = new URLSearchParams({ q: r.q });
  if (r.game && r.game !== 'auto') p.set('jogo', r.game);
  return '/?' + p;
};
function go(next, how = 'push') {
  route = next;
  history[how === 'push' ? 'pushState' : 'replaceState'](route, '', urlOf(route));
  // Trocar só a carta ou o acabamento não redesenha a lista, para não perder o foco.
  if (how === 'replaceDetail') paintDetail(); else paint();
}
addEventListener('popstate', e => {
  const leaving = route;
  if ($('cam').open) $('cam').close();
  route = e.state ?? { view: 'home' };
  searchRun++;
  if (route.view === 'results' && !found.has(route.run)) return route.browse ? browse(route.game, route.page, 'replace') : route.q ? search(route.q, route.game, 'replace') : go({ view: 'home' }, 'replace');
  if (route.game) pick(route.game);
  else if (route.view === 'home') pick('auto');
  $('q').value = route.q ?? '';
  paint();
  if (leaving.sel && !route.sel && !wide.matches) { scrollTo(0, lastScroll); $('grid').querySelector(`[data-key="${CSS.escape(leaving.sel)}"]`)?.focus({ preventScroll: true }); }
});

function paint() {
  document.body.dataset.view = route.view;
  document.body.toggleAttribute('data-detail', route.view === 'results' && !!route.sel);
  for (const v of ['home', 'results', 'list']) $('v-' + v).hidden = v !== route.view;
  for (const [id, view] of [['navhome', 'home'], ['mylist', 'list']]) if (route.view === view) $(id).setAttribute('aria-current', 'page'); else $(id).removeAttribute('aria-current');
  document.title = route.view === 'list' ? 'Minha lista · Valecarta' : route.browse ? `Cartas de ${GAMES[route.game]} · Valecarta` : route.view === 'results' && route.q ? `${route.q} · Valecarta` : 'Valecarta: consulte o preço da sua carta por foto ou nome';
  if (route.view === 'home') paintHome();
  if (route.view === 'results') paintResults();
  if (route.view === 'list') paintList();
  paintCount();
}
function paintCount() {
  $('count').textContent = state.saved.length || '';
  $('mylist').setAttribute('aria-label', `Minha lista, ${state.saved.length} ${state.saved.length === 1 ? 'carta' : 'cartas'}`);
}

/* ---------- início ---------- */
function paintHome() {
  $('recent').hidden = !state.recent.length;
  $('recents').replaceChildren(...state.recent.map(r => button('quiet', r.q, () => { pick(r.game); $('q').value = r.q; search(r.q, r.game); })));
  if (!state.samples.length) return void loadSamples();
  $('samplegrid').replaceChildren(...state.samples.filter(s => s !== null).map(sampleItem));
}
/** Um exemplo na tela; enquanto a resposta não chega, o lugar dele fica guardado. */
function sampleItem(s) {
  if (!s.card) return s.item = bones(1)[0];
  return s.item = el('li', {}, tile(s.card, () => { pick('auto'); $('q').value = s.card.name; showCards(s.cards, { q: s.card.name, game: 'auto' }, true); }));
}
/** Só roda quando a tela inicial aparece. Cada exemplo entra assim que chega, sem esperar os outros. */
async function loadSamples() {
  const ask = [{ text: '199/165', name: 'Charizard ex', game: 'pokemon' }, { text: '', name: 'Lightning Bolt', game: 'magic', loose: true }, { text: '', name: 'Blue-Eyes White Dragon', game: 'yugioh', loose: true }, { text: 'OP01-001', name: '', game: 'onepiece' }, { text: '', name: 'Elsa', game: 'lorcana', loose: true }];
  state.samples = ask.map(() => ({}));
  paintHome();
  await Promise.all(ask.map(async (a, i) => {
    const o = await post('lookup', a).catch(() => null), card = o?.cards.find(c => c.image && c.prices.length), s = state.samples[i];
    if (!card) { state.samples[i] = null; return s.item.remove(); }
    const old = s.item;
    old.replaceWith(sampleItem(Object.assign(s, { card, cards: o.cards })));
  }));
  const ready = state.samples.filter(Boolean);
  $('samples').hidden = !ready.length;
  $('hand').replaceChildren(...ready.map(s => picture(s.card.image, false, s.card.imageAlt)));
  if (canMove()) fadeIn([...$('hand').children], { opacity: [0, 1] }, 300, 50);
}

/* ---------- resultados ---------- */
let painted = '';
function visible(cards) {
  const only = $('set').value, dir = { asc: 1, desc: -1 }[$('sort').value];
  const list = only ? cards.filter(c => c.set === only) : [...cards];
  // Carta sem preço vai sempre para o fim.
  return dir ? list.sort((a, b) => { const x = inMine(a.prices[0]) ?? null, y = inMine(b.prices[0]) ?? null; return x == null ? 1 : y == null ? -1 : (x - y) * dir; }) : list;
}
function message(title, text, ...acts) {
  $('say').textContent = `${title}. ${text}`;
  $('bar').hidden = $('split').hidden = $('pager').hidden = true;
  $('message').replaceChildren(el('div', { className: 'note' }, el('h2', { textContent: title }), el('p', { textContent: text }), acts.length ? el('div', { className: 'acts' }, ...acts) : null));
}
function loading(title) {
  $('say').textContent = title;
  painted = '';
  $('message').replaceChildren();
  $('bar').hidden = $('split').hidden = false; $('filters').hidden = $('pager').hidden = $('all').hidden = true;
  $('split').classList.remove('has');
  $('title').textContent = title; $('fx').textContent = 'Isso leva alguns segundos.';
  $('grid').replaceChildren(...bones(8));
}
function paintResults() {
  const got = found.get(route.run);
  if (!got) return;
  const { cards } = got;
  $('message').replaceChildren();
  $('bar').hidden = $('split').hidden = false;
  $('filters').hidden = cards.length < 2 || !!route.browse;
  $('all').hidden = !route.q || route.game === 'auto';
  $('all').textContent = `Ver todas as cartas de ${GAMES[route.game] ?? ''}`;
  if (painted !== route.run) {
    const sets = [...new Set(cards.map(c => c.set).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    $('set').replaceChildren(el('option', { value: '', textContent: 'Todas' }), ...sets.map(s => el('option', { value: s, textContent: s })));
    $('sort').value = '';
  }
  const list = visible(cards), n = list.length;
  $('title').textContent = route.browse ? `Cartas de ${GAMES[route.game]}` : route.photo && cards.length > 1 ? 'Qual destas é a sua carta?' : `${n} ${n === 1 ? 'carta encontrada' : 'cartas encontradas'}${route.q ? ` para “${route.q}”` : ''}`;
  const from = [...new Set(cards.map(c => c.prices[0]).filter(converted).map(p => p.currency))];
  $('fx').textContent = from.length ? `Valores convertidos pelo câmbio${day()}: ${from.map(rate).join('; ')}.` : 'Valores originais da fonte.';
  if (route.browse) $('fx').prepend(`${got.total ? `${got.total.toLocaleString('pt-BR')} cartas, das mais novas para as mais antigas` : 'Das mais novas para as mais antigas'}. `);
  paintPager(got);
  $('grid').replaceChildren(...list.map(c => { const b = tile(c, () => select(keyOf(c))); b.dataset.key = keyOf(c); return el('li', {}, b); }));
  // Foto com mais de uma carta possível: a pessoa escolhe antes de ver um preço em destaque.
  $('split').classList.toggle('has', !unsure());
  paintDetail();
  if (painted !== route.run) revealGrid($('grid'));
  painted = route.run;
}
const current = () => { const cards = found.get(route.run)?.cards ?? []; return cards.find(c => keyOf(c) === route.sel) ?? cards[0]; };
const unsure = () => !!route.photo && !route.sel && (found.get(route.run)?.cards.length ?? 0) > 1;
function select(sel) {
  if (wide.matches) { go({ ...route, sel, price: 0 }, 'replaceDetail'); return stick(); }
  lastScroll = scrollY;
  go({ ...route, sel, price: 0, inside: true });
  scrollTo(0, 0); $('detail').querySelector('h2').focus({ preventScroll: true }); stick();
}

function saveButton(c, i, className = 'primary') {
  const p = c.prices[i] ?? null, key = `${keyOf(c)}|${p?.label ?? ''}`;
  const on = state.saved.some(h => h.key === key);
  const b = button(className + (on ? ' on' : ''), on ? 'Na sua lista' : 'Guardar na lista', () => {
    const before = state.saved;
    state.saved = on ? before.filter(h => h.key !== key) : [{ key, name: c.name, detail: metaOf(c) + (p ? ` · ${p.label}` : ''), image: c.image, imageAlt: c.imageAlt, price: p, at: Date.now() }, ...before].slice(0, 500);
    persist();
    const again = saveButton(c, i, className); b.replaceWith(again); again.focus({ preventScroll: true });
    toast(on ? `${c.name} saiu da lista.` : `${c.name} está na sua lista.`);
  }, on ? 'check' : 'bookmark');
  if (on) b.className = 'quiet';
  b.setAttribute('aria-pressed', on);
  return b;
}
function paintDetail() {
  const c = current(), box = $('detail');
  if (!c || unsure()) return box.replaceChildren();
  $('split').classList.add('has');
  const at = Math.min(route.price ?? 0, Math.max(0, c.prices.length - 1)), p = c.prices[at];
  for (const b of $('grid').querySelectorAll('.tile')) b.setAttribute('aria-pressed', wide.matches && b.dataset.key === keyOf(c));
  box.querySelector('.tilt')?.vanillaTilt?.destroy();
  const art = el('div', { className: 'tilt' }, picture(c.image, true, c.imageAlt)), text = show(p);
  const sheet = el('article', { className: 'sheet' },
    el('div', { className: 'head' }, art, el('div', {}, el('h2', { textContent: c.name, tabIndex: -1 }), el('p', { className: 'meta', textContent: metaOf(c) }),
      el('p', { className: 'sticker' + (p ? text.length > 11 ? ' long' : '' : ' none'), textContent: text }))),
    p ? origin(p) : el('p', { className: 'origin same' }, 'A fonte não tem preço para esta versão. Veja se outra versão da lista serve de referência.'));
  if (c.prices.length > 1) sheet.append(el('div', { className: 'finish' }, el('h3', { id: 'finish', textContent: 'Acabamento e mercado' }), (() => {
    const g = el('div', {}, ...c.prices.map((x, i) => el('label', { className: 'opt' }, el('input', { type: 'radio', name: 'finish', checked: i === at, onchange: () => {
      go({ ...route, sel: route.sel, price: i }, 'replaceDetail'); $('detail').querySelectorAll('.opt input')[i].focus({ preventScroll: true }); stick();
      $('say').textContent = `${x.label}: ${show(x)}`;
    } }), el('span', { textContent: x.label }), priceTag(x))));
    g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-labelledby', 'finish');
    return g;
  })()));
  const acts = el('div', { className: 'do' }, saveButton(c, at));
  if (c.url?.startsWith('https://')) acts.append(el('a', { className: 'quiet', href: c.url, target: '_blank', rel: 'noopener' }, 'Ver na fonte', icon('external-link')));
  sheet.append(acts, about(c));
  if (p && state.rates) sheet.append(el('details', {}, el('summary', { textContent: 'Ver em outras moedas' }), el('ul', { className: 'money' }, ...CURRENCIES.filter(x => x[0] !== state.currency).flatMap(([code, name]) => {
    const v = convert(p.amount, p.currency, code, state.rates);
    return v == null ? [] : [el('li', {}, el('span', { textContent: name }), el('span', { className: 'price' }, el('b', { textContent: format(v, code) }), el('span', { className: 'tag' + (code === p.currency ? ' plain' : '') }, code === p.currency ? 'Valor original' : 'Convertido')))];
  }))));
  sheet.append(el('p', { className: 'source', textContent: `Preço: ${c.source}` }));
  const back = button('link back', 'Voltar aos resultados', () => (route.inside ? history.back() : go({ ...route, sel: null }, 'replace')), 'arrow-left');
  box.replaceChildren(...(found.get(route.run).cards.length > 1 ? [back] : []), sheet);
  tilt(art);
}
/** Ficha da carta (tipo, texto, artista). Aparece sozinha quando a resposta chega; sem dados, some. */
const sheets = new Map();
function about(c) {
  const box = el('section', { className: 'about' }, el('h3', { textContent: 'Sobre a carta' }), el('p', { className: 'bone line' }), el('p', { className: 'bone line' }));
  const key = keyOf(c);
  if (!sheets.has(key)) sheets.set(key, post('info', { game: c.game, id: c.id, number: c.number, set: c.set }).then(o => o.info).catch(() => { sheets.delete(key); return null; }));
  sheets.get(key).then(i => {
    if (!i) return box.remove();
    box.replaceChildren(el('h3', { textContent: 'Sobre a carta' }),
      ...(i.facts.length ? [el('dl', {}, ...i.facts.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))))] : []),
      ...i.text.map(t => el('div', { className: 'rule', lang: i.lang === 'pt' ? 'pt-BR' : 'en' }, t.title ? el('strong', { textContent: t.title }) : null, t.body ? el('p', { textContent: t.body }) : null)),
      el('p', { className: 'source', textContent: `Ficha: ${i.source}${i.lang === 'pt' ? '' : ', em inglês'}` }));
  });
  return box;
}
let runs = 0;
function paintPager({ total, cards }) {
  $('pager').hidden = !route.browse;
  if (!route.browse) return;
  const at = route.page, last = total ? Math.ceil(total / 30) : null, more = last ? at < last : cards.length === 30;
  const to = n => { browse(route.game, n); };
  // Primeira, última e as vizinhas da página atual; os buracos viram reticências.
  const near = [...new Set([1, at - 1, at, at + 1, last ?? (more ? at + 1 : at)])].filter(n => n >= 1 && (last ? n <= last : n <= at + more)).sort((a, b) => a - b);
  const prev = button('quiet', 'Anterior', () => to(at - 1), 'arrow-left'), next = button('quiet', 'Próxima', () => to(at + 1));
  prev.disabled = at === 1; next.disabled = !more;
  $('pager').replaceChildren(prev, el('ol', {}, ...near.flatMap((n, i) => {
    const b = button('quiet', n.toLocaleString('pt-BR'), () => to(n));
    b.setAttribute('aria-label', `Página ${n}`);
    if (n === at) b.setAttribute('aria-current', 'page');
    return [...(i && n - near[i - 1] > 1 ? [el('li', { textContent: '…' })] : []), el('li', {}, b)];
  })), next, el('p', { textContent: last ? `Página ${at.toLocaleString('pt-BR')} de ${last.toLocaleString('pt-BR')}` : `Página ${at}` }));
}
function showCards(cards, base, open, extra) {
  const run = `${Date.now()}-${++runs}`;
  found.set(run, { cards, ...extra });
  // Uma carta só: no celular já abre nos detalhes.
  const sel = open || cards.length === 1 ? keyOf(cards[0]) : null;
  go({ view: 'results', run, sel, ...base }, base.how ?? 'push');
  scrollTo(0, 0);
  $('say').textContent = `${cards.length} resultados. ${cards[0].name}: ${show(cards[0].prices[0])}${converted(cards[0].prices[0]) ? ', valor convertido' : ''}.`;
}

/* ---------- minha lista ---------- */
const persist = () => { store.set('history', state.saved); paintCount(); if (route.view === 'list') paintList(); };
function paintList() {
  const list = state.saved, any = list.some(h => converted(h.price));
  const values = list.map(h => (h.price ? inMine(h.price) : 0));
  // Soma os valores já arredondados, para o total bater com o que está na tela.
  $('sum').textContent = !list.length || values.includes(null) ? '' : format(values.reduce((s, v) => s + cents(v), 0) / 100, state.currency);
  $('sumnote').textContent = !list.length ? '' : `${list.length} ${list.length === 1 ? 'carta' : 'cartas'}. ${any ? `Total com valores convertidos pelo câmbio${day()}.` : 'Total em valores originais.'}`;
  $('list').replaceChildren(...list.map(h => {
    const del = el('button', { className: 'icon', type: 'button', onclick: () => { const before = state.saved; state.saved = before.filter(x => x !== h); persist(); $('listtitle').focus(); toast(`${h.name} saiu da lista.`, () => { state.saved = before; persist(); }); } }, icon('trash-2'));
    del.setAttribute('aria-label', `Tirar ${h.name} da lista`);
    return el('li', {}, picture(h.image, false, h.imageAlt), el('span', { className: 'name' }, h.name, el('span', { className: 'meta', textContent: h.detail + (h.at ? ` · preço de ${new Date(h.at).toLocaleDateString('pt-BR')}` : '') })), priceTag(h.price), del);
  }));
  $('listfoot').replaceChildren(list.length
    ? button('link', 'Limpar lista', () => { const before = state.saved; state.saved = []; persist(); toast('Lista limpa.', () => { state.saved = before; persist(); }); })
    : el('div', { className: 'note' }, el('p', { textContent: 'Sua lista está vazia. Abra uma carta e toque em “Guardar na lista” para somar o valor dela aqui.' }), el('div', { className: 'acts' }, button('primary', 'Buscar uma carta', () => { go({ view: 'home' }); $('q').focus(); }))));
}

/* ---------- consultas (rodam em data/api.js, em segundo plano) ---------- */
const waiting = new Map();
let back = null, turn = 0;
function post(name, data) {
  if (!back) {
    back = new Worker('/data/api.js', { type: 'module' });
    back.onmessage = ({ data: { id, out, failed } }) => { const w = waiting.get(id); waiting.delete(id); failed ? w?.no(trouble()) : w?.ok(out); };
    back.onerror = () => { for (const w of waiting.values()) w.no(trouble()); waiting.clear(); back.terminate(); back = null; };
  }
  return new Promise((ok, no) => { waiting.set(++turn, { ok, no }); back.postMessage({ id: turn, name, data }); });
}
const trouble = () => new Error(navigator.onLine ? 'Não consegui consultar agora. Tente de novo.' : 'Sem conexão. Verifique a internet e tente de novo.');

/* ---------- câmera e leitura ---------- */
const video = $('video'), view = $('view');
const status = t => { if ($('status').textContent !== t) $('status').textContent = t; };
let stream = null, ocr = null, busy = false, locked = null, lastThumb = null, lastName = '', lastPlace = null, misses = 0, turns = 0, session = 0, offered = null;
const votes = makeVotes();

// Dois leitores em paralelo (código e nome) quando o aparelho aguenta; senão, um só.
const lanes = (navigator.hardwareConcurrency ?? 2) >= 4 && (navigator.deviceMemory ?? 4) >= 3 ? 2 : 1;
const loadOcr = () => (ocr ??= Promise.all([script('/vendor/tesseract.min.js'), warmOcr()]).then(() => Promise.all(Array.from({ length: lanes }, async () => ({
  w: await Tesseract.createWorker('eng', 1, { workerPath: '/vendor/worker.min.js', corePath: '/vendor', langPath: '/vendor', workerBlobURL: false }), mode: null, last: Promise.resolve(),
})))).then(all => { store.set('leitor', 1); return all; }).catch(e => { ocr = null; throw e; }));
/**
 * Na primeira vez, baixa os dois arquivos grandes do leitor ao mesmo tempo (sozinho ele baixa um depois do outro).
 * Ficam no cache do navegador, de onde o leitor pega. Se falhar, o leitor baixa do jeito dele.
 */
async function warmOcr() {
  if (store.get('leitor', 0)) return; // o leitor já guardou a cópia dele no aparelho
  const can = (...body) => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, ...body])); } catch { return false; } };
  // Os mesmos testes que o leitor faz para escolher a versão do motor.
  const kind = can(15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11) ? 'relaxedsimd-' : can(10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11) ? 'simd-' : '';
  await Promise.all([`tesseract-core-${kind}lstm.wasm.js`, 'eng.traineddata.gz'].map(f => fetch('/vendor/' + f).then(r => r.arrayBuffer()).catch(() => {})));
}

/** Onde o vídeo aparece na tela: escala e quanto sobra de cada lado (ele cobre a área toda). */
function placement() {
  const v = video.getBoundingClientRect(), vw = video.videoWidth, vh = video.videoHeight, k = Math.max(v.width / vw, v.height / vh);
  return { v, vw, vh, k, dx: (vw * k - v.width) / 2, dy: (vh * k - v.height) / 2 };
}
/** Tira do vídeo só a região pedida, na resolução original da câmera. */
function cut(x, y, w, h, k = 1) {
  const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(video.videoWidth, x + w), y1 = Math.min(video.videoHeight, y + h);
  const src = canvas((x1 - x0) * k, (y1 - y0) * k);
  src.getContext('2d', { willReadFrequently: true }).drawImage(video, x0, y0, x1 - x0, y1 - y0, 0, 0, src.width, src.height);
  return { src, x0, y0 };
}
/** Recorta a carta de onde ela estiver. Sem achar as bordas, usa a área da moldura. */
function grabCard() {
  const quad = locate(video, video.videoWidth, video.videoHeight);
  if (quad) {
    const xs = quad.map(p => p[0]), ys = quad.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    const gap = w * .2, k = Math.min(1, 1700 / w), { src, x0, y0 } = cut(x - gap, y - gap, w + gap * 2, h + gap * 2, k);
    return { src, quad: quad.map(([px, py]) => [(px - x0) * k, (py - y0) * k]) };
  }
  const g = document.querySelector('.guide').getBoundingClientRect(), { v, k, dx, dy } = placement(), w = g.width / k, h = g.height / k;
  const x = (g.left - v.left + dx) / k, y = (g.top - v.top + dy) / k, { src, x0, y0 } = cut(x - w * .13, y - w * .13, w * 1.26, h + w * .26);
  return { src, guide: { x: x - x0, y: y - y0, w, h } };
}
/** Pega três quadros seguidos e fica com o mais nítido, de preferência um em que a carta foi achada. */
async function grabSharp() {
  let best = null;
  for (let i = 0; i < 3; i++) {
    if (i) await sleep(70);
    if (!stream) return null;
    const shot = grabCard(), s = sharpness(shot.src);
    if (!best || (!!shot.quad === !!best.quad ? s > best.s : shot.quad)) best = { ...shot, s };
  }
  if (best.quad) best.quad = refine(best.src, best.quad);
  return best;
}
/** Miniatura da carta já endireitada: não muda quando a mão treme, só quando a carta é outra. */
function thumb({ src, guide: g, quad }) {
  const c = canvas(24, 34), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  if (quad) x.drawImage(strip(src.getContext('2d').getImageData(0, 0, src.width, src.height), quad, [0, 0, 1, 1], 96), 0, 0, 24, 34);
  else x.drawImage(src, g.x, g.y, g.w, g.h, 0, 0, 24, 34);
  const d = x.getImageData(0, 0, 24, 34).data;
  return Object.assign(Array.from({ length: 816 }, (_, i) => (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3), { exact: !!quad });
}
/** Contorno que acompanha a carta na tela, para a pessoa ver que ela foi achada. */
let goal = null, drawn = null;
function glide(mine) {
  if (stream !== mine) return;
  if (goal) {
    const jump = !drawn || calm.matches || Math.hypot(goal[0][0] - drawn[0][0], goal[0][1] - drawn[0][1]) > video.videoWidth * .25;
    drawn = jump ? goal : drawn.map((p, i) => [p[0] + (goal[i][0] - p[0]) * .3, p[1] + (goal[i][1] - p[1]) * .3]);
    const { k, dx, dy } = placement();
    $('edge').setAttribute('points', drawn.map(([x, y]) => `${(x * k - dx).toFixed(1)},${(y * k - dy).toFixed(1)}`).join(' '));
  } else drawn = null;
  requestAnimationFrame(() => glide(mine));
}
async function follow(mine) {
  let gone = 0;
  goal = drawn = null; glide(mine);
  while (stream === mine) {
    const t = performance.now();
    if (!document.hidden && video.videoWidth) {
      const quad = locate(video, video.videoWidth, video.videoHeight);
      gone = quad ? 0 : gone + 1;
      if (quad) goal = quad; else if (gone > 3) goal = null; // uma falha isolada não pisca o contorno
      view.toggleAttribute('data-seen', !!goal);
    }
    await sleep(Math.max(70, (performance.now() - t) * 2)); // em aparelho lento, sobra tempo para a leitura
  }
}
/** Tocar na imagem foca naquele ponto, nos aparelhos que permitem. */
view.addEventListener('click', e => {
  const track = stream?.getVideoTracks()[0], caps = track?.getCapabilities?.() ?? {};
  if (e.target.closest('button') || !caps.focusMode?.includes('single-shot')) return;
  const { v, vw, vh, k, dx, dy } = placement(), point = { x: (e.clientX - v.left + dx) / k / vw, y: (e.clientY - v.top + dy) / k / vh };
  track.applyConstraints({ advanced: [{ focusMode: 'single-shot', pointsOfInterest: [point] }] }).catch(() => {});
  if (caps.focusMode.includes('continuous')) setTimeout(() => { if (track.readyState === 'live') track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}); }, 4000);
});
// Semelhança mínima para sugerir uma versão, para afirmar que é ela, e distância que separa duas versões.
const ART = .6, SURE = .75, NEAR = .06;
const diff = (a, b) => (a && b ? a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length : 255);

async function readText(image, sparse, lane = 0) {
  const all = await loadOcr(), o = all[lane % all.length], mode = sparse ? '11' : '6';
  const job = o.last.then(async () => { // um texto por vez em cada leitor, com o modo certo
    if (o.mode !== mode) { await o.w.setParameters({ tessedit_pageseg_mode: mode }); o.mode = mode; }
    return (await o.w.recognize(image)).data.text;
  });
  o.last = job.catch(() => {});
  return job;
}

/**
 * Confere a leitura pela arte e escolhe a versão certa. Sem certeza, devolve só as versões parecidas
 * e `exact: false`, para a pessoa escolher.
 */
const allOf = new Map();
async function byArt(shot, out, name) {
  if (!shot.quad || !out?.cards.length || out.cards[0].game === 'yugioh') return out; // no Yu-Gi-Oh! a arte é a mesma em todas as edições
  const game = out.cards[0].game, light = !out.exact && (game === 'pokemon' || game === 'magic');
  let pool = out.cards;
  if (light) {
    const key = `${game}:${out.cards[0].name}`;
    if (!allOf.has(key)) allOf.set(key, post('versions', { game, name: out.cards[0].name }).then(r => r.cards).catch(() => { allOf.delete(key); return []; }));
    // A lista leve traz todas as versões; o nome lido pode ter achado alguma a mais.
    const more = await allOf.get(key), have = new Set(more.map(c => c.id));
    pool = [...more, ...out.cards.filter(c => !have.has(c.id))];
  }
  const rank = await rankByArt(shot.src, shot.quad, pool);
  // Nome lido errado: a arte não parece com nenhuma versão. Melhor continuar lendo do que sugerir outra carta.
  if (!out.exact && rank.length >= pool.length * .7 && rank[0]?.score < .35) return { ...out, cards: [] };
  if (!rank.length || rank[0].score < ART) return out;
  let close = rank.filter(r => r.score > rank[0].score - NEAR).slice(0, 8);
  if (light) {
    const full = [...out.cards, ...((await post('versions', { game, ids: close.map(r => r.card.id) }).catch(() => null))?.cards ?? [])];
    close = close.flatMap(r => { const card = full.find(c => c.id === r.card.id); return card ? [{ ...r, card }] : []; });
    if (!close.length) return out;
  }
  // Só afirma a versão pela arte com semelhança alta e sem candidata faltando, senão a segunda mais parecida venceria.
  const only = close.length === 1 && rank[0].score >= SURE && (rank.complete || out.exact), first = close.map(r => r.card), keys = new Set(first.map(keyOf));
  return { ...out, picked: only, exact: out.exact || only, sure: only || !out.exact || out.sure || rank[0].score >= SURE, cards: [...first, ...(out.exact || only ? out.cards.filter(c => !keys.has(keyOf(c))) : [])] };
}

/**
 * Uma tentativa de leitura, por dois caminhos ao mesmo tempo: nome + arte e código impresso.
 * O primeiro que tiver certeza responde. `force` = consulta mesmo com um nome duvidoso.
 */
async function attempt(shot, force, turn = 0) {
  const { src, guide, quad } = shot, certain = o => !!o?.exact && o.sure;
  let onName, done = false;
  const look = async (text, name, judge) => {
    const out = await post('lookup', { text, name, game: state.game });
    if (!out.warming && !out.cards.length && out.sourceDown) throw new Error('A fonte de preços não respondeu. Tente de novo em instantes.');
    return out.warming ? out : byArt(shot, { ...out, sure: judge(out) }, name);
  };
  const byName = new Promise(resolve => {
    onName = name => {
      const steady = name.length >= 4 && similarity(name, lastName) > .8;
      lastName = name;
      resolve(name && (force || steady || (quad && /\p{Lu}\p{L}{3}/u.test(name))) ? look('', name, () => true).catch(error => ({ error })) : null);
    };
  });
  const byCode = readCard(readText, src, guide, state.game, turn, lastPlace, quad ?? undefined, { onName, alive: () => !done }).then(({ text, codes, name, place }) => {
    if (place) lastPlace = place;
    votes.add(codes);
    return codes.length && !done ? look(text, name, out => !out.exact || votes.sure(codes, name, out.cards)) : null;
  });
  byCode.catch(() => {});
  try {
    const quick = byName.then(o => (certain(o) ? o : byCode)), full = byCode.then(async o => (certain(o) ? o : (await byName) ?? o));
    const first = await Promise.race([quick, full]);
    const out = certain(first) ? first : await full;
    if (out?.error) throw out.error;
    return out;
  } finally { done = true; }
}
const forget = () => { misses = turns = 0; offered = null; lastName = ''; votes.clear(); };

const warmingText = w => (w.total ? `Baixando os preços de ${GAMES[w.game]}: ${w.done} de ${w.total} coleções` : `Baixando os preços de ${GAMES[w.game]}…`);

async function scan() {
  if (busy || !stream || !video.videoWidth) return;
  busy = true;
  try {
    const shot = await grabSharp();
    if (!shot) return;
    const t = thumb(shot);
    // Contorno e moldura dão miniaturas diferentes, então só se comparam as do mesmo tipo.
    const same = b => b && b.exact === t.exact, other = b => same(b) && diff(t, b) > 26;
    if (locked) { // já mostrou o preço: espera trocar a carta
      if (!other(locked)) return;
      locked = null; forget(); view.dataset.state = 'live';
    }
    const moving = !same(lastThumb) || diff(t, lastThumb) > 9;
    if (other(lastThumb)) forget(); // outra carta: os votos da anterior não valem
    lastThumb = t;
    // Com a carta achada, dá para ler mesmo com a mão tremendo. Sem ela, só com a imagem parada.
    if (!shot.quad && (moving || Math.max(...t) - Math.min(...t) < 40)) { status('Mostre a carta inteira, a um palmo da câmera'); return; }
    status(ocr ? 'Lendo a carta…' : 'Preparando a leitura…');
    const mine = session, out = await attempt(shot, misses >= 3, turns++); // depois de três falhas, tenta também só pelo nome
    if (mine !== session || locked) return; // trocou de jogo, ou a pessoa já escolheu a versão
    if (out?.cards.length && !out.sure) status('Confirmando a leitura…');
    else if (out?.cards.length > 1 && !out.exact) {
      // Só o nome foi lido: mostra as versões e continua tentando o código, que diz qual é.
      if (offered !== keyOf(out.cards[0])) { offered = keyOf(out.cards[0]); camFound(out.cards, -1); }
      status('Lendo o código para achar a versão…');
    } else if (out?.cards.length) {
      misses = 0; view.dataset.state = 'found'; camFound(out.cards); navigator.vibrate?.(60);
      locked = t;
      status('Pronto. Mostre a próxima carta.');
    } else if (out?.warming) status(warmingText(out.warming));
    else { misses++; status(misses < 3 ? 'Lendo a carta…' : misses % 2 ? 'Incline um pouco para tirar o reflexo' : 'Afaste até a imagem ficar nítida'); }
  } catch (e) { status(e.message || 'Não consegui ler. Tente de novo.'); await sleep(2500); }
  finally { busy = false; }
}

/** Carta lida: preço, versões e ficha aparecem na hora, sem sair da câmera, para ler várias em sequência. */
function camFound(cards, at = 0) {
  // at = -1: só o nome foi lido e há várias versões; a pessoa escolhe antes de ver um preço em destaque.
  const c = cards[at], p = c?.prices[0], text = show(p), box = $('found');
  const versions = cards.length > 1 ? el('div', { className: 'versions' }, el('h3', { textContent: at < 0 ? `${cards[0].name}: qual destas é a sua?` : `${cards.length} versões. Toque na sua:` }), el('div', { className: 'strip' }, ...cards.slice(0, 20).map((v, i) => {
    const b = el('button', { type: 'button', onclick: () => { locked = lastThumb; view.dataset.state = 'found'; status('Pronto. Mostre a próxima carta.'); const x = box.querySelector('.strip').scrollLeft; camFound(cards, i); const s = box.querySelector('.strip'); s.scrollLeft = x; s.children[i].focus({ preventScroll: true }); } }, picture(v.image, false, v.imageAlt), el('span', { textContent: show(v.prices[0]) }));
    b.setAttribute('aria-pressed', i === at); b.setAttribute('aria-label', `${v.name}, ${metaOf(v)}, ${show(v.prices[0])}`);
    return b;
  }))) : null;
  if (!c) box.replaceChildren(versions);
  else box.replaceChildren(
    el('div', { className: 'hit' }, picture(c.image, false, c.imageAlt), el('div', {}, el('p', { className: 'name', textContent: c.name }), el('p', { className: 'source', textContent: metaOf(c) }), el('p', { className: 'sticker' + (p ? '' : ' none'), textContent: text }), tag(p))),
    ...(versions ? [versions] : []),
    ...(c.prices.length > 1 ? [el('ul', { className: 'others' }, ...c.prices.slice(1).map(x => el('li', {}, el('span', { textContent: x.label }), el('b', { textContent: show(x) }))))] : []),
    el('div', { className: 'do' }, saveButton(c, 0), button('quiet', 'Abrir página da carta', () => { $('cam').close(); showCards(cards, { game: state.game }); go({ ...route, sel: keyOf(c) }, 'replace'); })),
    about(c));
  if (box.hidden || at <= 0) box.scrollTop = 0;
  box.hidden = false;
}
function cameraOff() {
  stream?.getTracks().forEach(t => t.stop());
  stream = null; session++; locked = null; lastThumb = null; forget(); video.srcObject = null;
  view.dataset.state = 'idle'; view.removeAttribute('data-seen'); status(''); $('torch').hidden = true;
}
function camError(title, text) {
  status('');
  $('cammsg').replaceChildren(el('strong', { textContent: title }), el('p', { textContent: text }));
  $('cammsg').hidden = false;
}
async function openCamera() {
  const cam = $('cam');
  $('cammsg').hidden = $('found').hidden = true;
  if (!cam.open) cam.showModal();
  if (!navigator.mediaDevices?.getUserMedia) return camError('A câmera precisa de um endereço seguro', 'Abra o site por https ou use “Enviar foto” na tela inicial.');
  status('Abrindo a câmera…');
  loadOcr().catch(() => {}); // já vai preparando a leitura enquanto a pessoa libera a câmera
  let mine;
  try {
    mine = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
  } catch (e) {
    return e.name === 'NotAllowedError' ? camError('A câmera está bloqueada', 'Libere a câmera nas permissões do navegador e abra de novo, ou use “Enviar foto” na tela inicial.')
      : camError('Não encontrei uma câmera livre', 'Feche outros programas que usam a câmera ou use “Enviar foto” na tela inicial.');
  }
  if (!cam.open) return mine.getTracks().forEach(t => t.stop()); // fechou antes de abrir
  stream = mine;
  video.srcObject = stream;
  await video.play().catch(() => {});
  if (stream !== mine) return;
  view.dataset.state = 'live'; status('Mostre a carta inteira, a um palmo da câmera');
  const track = stream.getVideoTracks()[0], caps = track.getCapabilities?.() ?? {};
  if (caps.focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  // Um pouco de zoom deixa a carta grande sem encostar o celular nela, distância em que a câmera não foca.
  if (caps.zoom?.max >= 1.6 && caps.zoom.min <= 1.6) track.applyConstraints({ advanced: [{ zoom: 1.6 }] }).catch(() => {});
  $('torch').hidden = !caps.torch;
  track.onended = () => { cameraOff(); camError('A câmera parou', 'Feche esta janela e abra a câmera de novo.'); };
  follow(mine);
  while (stream === mine) { if (!document.hidden) await scan(); await sleep(locked ? 350 : 500); }
}

async function readPhoto(file) {
  if ($('cam').open) $('cam').close();
  const run = ++searchRun;
  go({ view: 'results', run: null, photo: true }, route.view === 'results' && !found.has(route.run) ? 'replace' : 'push');
  $('q').value = '';
  loading('Lendo a foto…');
  loadOcr().catch(() => {});
  const fail = (title, text) => { if (run === searchRun) message(title, text, photoButton('Enviar outra foto'), button('quiet', 'Buscar pelo nome', () => $('q').focus(), 'search')); };
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 3000 / Math.max(bmp.width, bmp.height)), src = canvas(bmp.width * k, bmp.height * k);
    src.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0, src.width, src.height);
    const shot = { src, ...findInPhoto(src) };
    forget();
    // Só há uma imagem: tenta tratamentos diferentes até ter uma leitura confiável.
    let out = null;
    for (let turn = 0; turn < 3 && run === searchRun; turn++) {
      const got = await attempt(shot, true, turn);
      if (got?.warming || (got?.cards.length && (!out || got.sure))) out = got;
      if (got?.warming || (got?.exact && got.sure)) break;
    }
    forget();
    if (run !== searchRun) return;
    if (out?.cards.length) showCards(out.cards, { photo: !out.picked, game: state.game, how: 'replace' }, out.picked);
    else if (out?.warming) fail(warmingText(out.warming), 'Na primeira vez isso demora um pouco. Envie a foto de novo em um minuto.');
    else fail('Não reconheci a carta', 'Recorte a foto rente à carta, com o código do rodapé nítido, ou busque pelo nome.');
  } catch (e) { fail('Não consegui ler esta foto', e.message || 'Tente outra imagem.'); }
}

/** Todas as cartas de um jogo, 30 por página. */
async function browse(game, page = 1, how = 'push') {
  const run = ++searchRun, base = { browse: true, game, page };
  pick(game); $('q').value = '';
  go({ view: 'results', run: null, ...base }, how);
  scrollTo(0, 0);
  loading(`Cartas de ${GAMES[game]}`);
  $('title').focus({ preventScroll: true });
  try {
    const out = await post('browse', { game, page });
    if (run !== searchRun) return;
    if (out.cards.length) return showCards(out.cards, { ...base, how: 'replace' }, false, { total: out.total });
    message('Esta página não tem cartas', 'Volte para o começo da lista.', button('quiet', 'Ir para a primeira página', () => browse(game, 1, 'replace')));
  } catch (e) { if (run === searchRun) message('Não consegui abrir as cartas', e.message, button('quiet', 'Tentar de novo', () => browse(game, page, 'replace'), 'rotate-ccw')); }
}

let searchRun = 0;
async function search(q, game = state.game, how = 'push') {
  const run = ++searchRun;
  go({ view: 'results', run: null, q, game }, how);
  scrollTo(0, 0);
  loading(`Buscando “${q}”…`);
  const retry = () => button('quiet', 'Tentar de novo', () => search(q, game, 'replace'), 'rotate-ccw');
  try {
    for (let i = 0; i < 80; i++) {
      const out = await post('lookup', { text: q, name: parseCodes(q, game).length ? '' : q, game, loose: true });
      if (run !== searchRun) return;
      if (out.cards.length) {
        state.recent = [{ q, game }, ...state.recent.filter(r => r.q.toLowerCase() !== q.toLowerCase())].slice(0, 6);
        store.set('recent', state.recent);
        return showCards(out.cards, { q, game, how: 'replace' });
      }
      if (!out.warming) return out.sourceDown ? message('A fonte de preços não respondeu', 'Tente de novo em instantes.', retry())
        : message(`Nada encontrado para “${q}”`, game === 'auto' ? 'Escolha o jogo no topo da página. One Piece, Digimon e outros só buscam por nome assim.' : `Confira a escrita, tente o código impresso na carta ou busque em todos os jogos.`,
          ...(game === 'auto' ? [] : [button('quiet', 'Buscar em todos os jogos', () => { pick('auto'); search(q, 'auto', 'replace'); })]));
      message(warmingText(out.warming), 'Só acontece na primeira busca do dia neste jogo. O resultado aparece sozinho.');
      if (out.warming.total) $('message').querySelector('.note').append(el('progress', { max: out.warming.total, value: out.warming.done, ariaLabel: 'Progresso' }));
      await sleep(2000);
      if (run !== searchRun) return;
    }
    message('Está demorando mais que o normal', 'A fonte ainda está enviando os preços.', retry());
  } catch (e) { if (run === searchRun) message('A busca falhou', e.message, retry()); }
}

/* ---------- controles ---------- */
$('currency').append(...CURRENCIES.map(([c, n]) => el('option', { value: c, textContent: `${c} · ${n}` })));
$('currency').value = state.currency;
$('currency').onchange = e => { store.set('currency', state.currency = e.target.value); paint(); };
$('set').onchange = $('sort').onchange = () => { paintResults(); revealGrid($('grid')); };

const chips = [['auto', 'Todos os jogos'], ...Object.entries(GAMES)].map(([id, label]) => {
  const b = el('button', { type: 'button', textContent: label, onclick: () => choose(id) });
  b.dataset.id = id; b.setAttribute('role', 'radio');
  return b;
});
function pick(id, focus) {
  store.set('game', state.game = id); session++; locked = null; misses = 0; lastName = '';
  for (const b of chips) { const on = b.dataset.id === id; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); if (on) $('games').scrollLeft = b.offsetLeft - $('games').offsetLeft - 60; }
}
let choosing;
/** Com uma busca na tela, refaz a busca nesse jogo. Sem busca, mostra todas as cartas dele. */
function choose(id, focus) {
  const changed = id !== state.game;
  pick(id, focus);
  clearTimeout(choosing);
  const open = () => {
    if (route.view === 'results' && route.q) { if (changed) search(route.q, id, 'replace'); }
    else if (id === 'auto') { searchRun++; if (route.view !== 'home') go({ view: 'home' }); }
    else browse(id);
    if (focus) chips.find(b => b.dataset.id === id).focus();
  };
  // Pelas setas do teclado, espera a pessoa parar no jogo que quer.
  if (focus) choosing = setTimeout(open, 500); else open();
}
$('all').onclick = () => browse(route.game);
$('games').append(...chips);
$('games').onkeydown = e => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (step) { e.preventDefault(); choose(chips[(chips.findIndex(b => b.dataset.id === state.game) + step + chips.length) % chips.length].dataset.id, true); }
};
pick(state.game);

const plainClick = e => !(e.ctrlKey || e.metaKey || e.shiftKey || e.button);
$('home').onclick = $('navhome').onclick = e => { if (plainClick(e)) { e.preventDefault(); searchRun++; $('q').value = ''; pick('auto'); go({ view: 'home' }); scrollTo(0, 0); } };
$('navsearch').onclick = () => { scrollTo(0, 0); $('q').focus(); $('q').select(); };
$('mylist').onclick = () => { if (route.view === 'list') return; searchRun++; go({ view: 'list' }); scrollTo(0, 0); $('listtitle').focus({ preventScroll: true }); };
$('search').onsubmit = e => { e.preventDefault(); const q = $('q').value.trim(); if (!q) return $('q').focus(); $('q').blur(); search(q); };
for (const b of document.querySelectorAll('[data-cam]')) b.onclick = openCamera;
$('close').onclick = () => $('cam').close();
$('cam').onclose = () => { cameraOff(); document.body.append($('toast')); };
$('torch').onclick = async () => {
  const on = $('torch').getAttribute('aria-pressed') !== 'true';
  try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }); $('torch').setAttribute('aria-pressed', on); } catch { $('torch').hidden = true; }
};
function pickFile(e) { const f = e.target.files[0]; e.target.value = ''; if (f) readPhoto(f); }
for (const i of document.querySelectorAll('.file')) i.onchange = pickFile;
// Arrastar ou colar uma imagem também vale.
const imageIn = list => [...(list ?? [])].find(f => f.type.startsWith('image/'));
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); document.body.classList.add('over'); } });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('over'); });
addEventListener('drop', e => { document.body.classList.remove('over'); if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); const f = imageIn(e.dataTransfer.files); if (f) readPhoto(f); } });
addEventListener('paste', e => { const f = imageIn(e.clipboardData?.files); if (f) { e.preventDefault(); readPhoto(f); } });
wide.addEventListener('change', () => { if (route.view === 'results') paint(); });

const start = new URLSearchParams(location.search);
if (start.get('q')) { const g = start.get('jogo') ?? 'auto'; pick(g in GAMES ? g : 'auto'); $('q').value = start.get('q').slice(0, 80); search($('q').value, state.game, 'replace'); }
else if (Object.hasOwn(GAMES, start.get('jogo') ?? '')) browse(start.get('jogo'), Math.max(1, parseInt(start.get('pagina')) || 1), 'replace');
else go({ view: start.has('lista') ? 'list' : 'home' }, 'replace');
(async function loadRates(tries = 4) {
  const c = await post('config').catch(() => null);
  if (c?.rates) { state.rates = c.rates; state.ratesAt = c.ratesAt; paint(); } else if (tries) { await sleep(6000); loadRates(tries - 1); }
})();
