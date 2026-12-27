// Visão da câmera: acha as bordas da carta, corrige a perspectiva e prepara as faixas para o OCR.
import { parseCodes, guessName, similarity } from './parse.js';

export const RATIO = 63 / 88;
export const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
export const pixels = c => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);

/** Cantos de um retângulo: cima-esquerda, cima-direita, baixo-direita, baixo-esquerda. */
export const corners = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/**
 * Procura as quatro bordas da carta perto do retângulo `r` (onde ela deveria estar).
 * Devolve os cantos em pixels de `src`, ou null quando não há certeza.
 */
export function findCard(src, r, slack = .11) {
  const k = 300 / r.w, small = canvas(src.width * k, src.height * k), W = small.width, H = small.height;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, W, H);
  const d = pixels(small).data, box = { x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k };
  // Diferença entre os dois lados de cada ponto, no canal de cor que mais muda.
  const edge = (x, y, dx, dy) => {
    const xa = Math.round(x - dx), ya = Math.round(y - dy), xb = Math.round(x + dx), yb = Math.round(y + dy);
    if (xa < 0 || ya < 0 || xb < 0 || yb < 0 || xa >= W || xb >= W || ya >= H || yb >= H) return 0;
    const a = (ya * W + xa) * 4, b = (yb * W + xb) * 4;
    return Math.min(40, Math.max(Math.abs(d[a] - d[b]), Math.abs(d[a + 1] - d[b + 1]), Math.abs(d[a + 2] - d[b + 2])));
  };
  // Cada lado: varia a posição e a inclinação e guarda as retas com borda mais contínua.
  const side = (vertical, at) => {
    const len = vertical ? box.h : box.w, from = vertical ? box.y : box.x, reach = slack * box.w, all = [];
    for (let off = -reach; off <= reach; off++) for (let tilt = -.12; tilt <= .121; tilt += .015) {
      let s = 0;
      for (let i = 0; i < 48; i++) {
        const u = (i + .5) / 48 * .84 + .08, along = from + u * len, across = at + off + tilt * (u - .5) * len;
        s += vertical ? edge(across, along, 1.5, 0) : edge(along, across, 0, 1.5);
      }
      all.push({ at: at + off, tilt, mid: from + len / 2, s: s / 48 / 40 });
    }
    all.sort((a, b) => b.s - a.s);
    const top = [];
    for (const l of all) if (!top.some(t => Math.abs(t.at - l.at) < 3 && Math.abs(t.tilt - l.tilt) < .05)) { top.push(l); if (top.length === 9) break; }
    return top;
  };
  const L = side(true, box.x), R = side(true, box.x + box.w), T = side(false, box.y), B = side(false, box.y + box.h);
  const cross = (v, h) => { // x = v.at + v.tilt*(y - v.mid), y = h.at + h.tilt*(x - h.mid)
    const y = (h.at + h.tilt * (v.at - v.tilt * v.mid - h.mid)) / (1 - h.tilt * v.tilt);
    return [v.at + v.tilt * (y - v.mid), y];
  };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let best = null;
  for (const l of L) for (const q of R) for (const t of T) for (const b of B) {
    const weak = Math.min(l.s, q.s, t.s, b.s);
    if (weak < .2) continue;
    const c = [cross(l, t), cross(q, t), cross(q, b), cross(l, b)];
    const w = (dist(c[0], c[1]) + dist(c[3], c[2])) / 2, h = (dist(c[0], c[3]) + dist(c[1], c[2])) / 2;
    const skew = Math.abs(w / h / RATIO - 1);
    if (skew > .07) continue;
    const bend = Math.abs(l.tilt - q.tilt) + Math.abs(t.tilt - b.tilt) + Math.abs(l.tilt + t.tilt);
    // Entre a borda de fora e a moldura impressa por dentro, prefere a de fora.
    const score = l.s + q.s + t.s + b.s + weak - skew * 8 - bend * 2 + w / box.w * 4;
    if (!best || score > best.score) best = { score, c, clear: l.s + q.s + t.s + b.s + weak - skew * 8 - bend * 2, w: w / k };
  }
  return best && Object.assign(best.c.map(([x, y]) => [(x + .5) / k, (y + .5) / k]), { clear: best.clear, w: best.w });
}

/** Transformação que leva o quadrado unitário aos quatro cantos. */
function project([a, b, c, d]) {
  const dx1 = b[0] - c[0], dx2 = d[0] - c[0], sx = a[0] - b[0] + c[0] - d[0];
  const dy1 = b[1] - c[1], dy2 = d[1] - c[1], sy = a[1] - b[1] + c[1] - d[1];
  const det = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  return [b[0] - a[0] + g * b[0], d[0] - a[0] + h * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + h * d[1], a[1], g, h];
}

/**
 * Pedaço da carta (frações de 0 a 1) em cinza, já endireitado e tirado direto da imagem original,
 * sem reduzir antes. Sai com texto escuro em fundo claro.
 */
export function strip(img, quad, [x0, y0, x1, y1], width) {
  const m = project(quad), side = Math.hypot(quad[1][0] - quad[0][0], quad[1][1] - quad[0][1]);
  const W = Math.round(width * (x1 - x0)), H = Math.round(width / RATIO * (y1 - y0)), n = W * H, g = new Float32Array(n), s = img.data, sw = img.width, sh = img.height;
  const taps = side / width > 1.3 ? 2 : 1; // imagem bem maior que a saída: média de 4 pontos
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    let sum = 0;
    for (let ty = 0; ty < taps; ty++) for (let tx = 0; tx < taps; tx++) {
      const u = x0 + (x + (tx + .5) / taps) / W * (x1 - x0), v = y0 + (y + (ty + .5) / taps) / H * (y1 - y0), z = m[6] * u + m[7] * v + 1;
      const px = Math.min(sw - 1.001, Math.max(0, (m[0] * u + m[1] * v + m[2]) / z - .5)), py = Math.min(sh - 1.001, Math.max(0, (m[3] * u + m[4] * v + m[5]) / z - .5));
      const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, p = (iy * sw + ix) * 4, q = p + sw * 4;
      const lum = o => s[o] * .3 + s[o + 1] * .59 + s[o + 2] * .11;
      sum += (lum(p) * (1 - fx) + lum(p + 4) * fx) * (1 - fy) + (lum(q) * (1 - fx) + lum(q + 4) * fx) * fy;
    }
    g[i] = sum / taps / taps;
  }
  soften(g, W, H);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) hist[g[i] | 0]++;
  const at = q => { let t = 0, i = 0; while (i < 255 && (t += hist[i]) < n * q) i++; return i; };
  const lo = at(.02), hi = Math.max(at(.98), lo + 1), invert = at(.5) < 105;
  const out = canvas(W, H), o = new ImageData(W, H);
  for (let i = 0; i < n; i++) { let v = Math.max(0, Math.min(255, (g[i] - lo) * 255 / (hi - lo))); if (invert) v = 255 - v; o.data.fill(v, i * 4, i * 4 + 3); o.data[i * 4 + 3] = 255; }
  out.getContext('2d').putImageData(o, 0, 0);
  return out;
}

/** Onde cada jogo imprime o código: [x0, y0, x1, y1] em frações da carta. */
const PLACES = {
  bottomLeft: { box: [0, .885, .45, 1], games: ['pokemon', 'magic', 'lorcana', 'riftbound', 'fab', 'yugioh'] },
  bottomRight: { box: [.6, .885, 1, 1], games: ['onepiece', 'starwars', 'pokemon', 'dbfusion'] },
  middleRight: { box: [.55, .72, .94, .95], games: ['digimon'] },
  topRight: { box: [.6, 0, 1, .065], games: ['gundam'] },
  underArt: { box: [.55, .69, 1, .77], games: ['yugioh'] },
  bottomMiddle: { box: [.12, .93, .62, 1], games: ['fab'] },
};
/** Onde fica o nome. Os demais jogos usam o topo. */
const TOP = [.05, .02, .82, .12], MIDDLE = [.05, .53, .85, .64];
const NAMES = { onepiece: [.15, .85, .87, .94], digimon: [.1, .74, .9, .95], gundam: [.15, .7, .87, .8], lorcana: [.05, .53, .72, .6], riftbound: MIDDLE };

/** Suaviza o granulado do sensor, que o OCR confunde com pontuação. Em JS porque o Safari antigo não tem ctx.filter. */
function soften(g, W, H) {
  const t = new Float32Array(g.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) t[i] = (g[x ? i - 1 : i] + 2 * g[i] + g[x < W - 1 ? i + 1 : i]) / 4;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) g[i] = (t[y ? i - W : i] + 2 * t[i] + t[y < H - 1 ? i + W : i]) / 4;
  }
}

/**
 * Lê uma carta. `ocr(canvas, esparso)` devolve o texto. `turn` muda o tratamento da imagem a cada
 * tentativa, para um quadro não repetir o erro do anterior. `hint` é o lugar que funcionou por último.
 */
export async function readCard(ocr, src, guide, game = 'auto', turn = 0, hint = null, quad = findCard(src, guide)) {
  const img = pixels(src), q = quad ?? corners(guide.x, guide.y, guide.w, guide.h);
  const look = (box, sparse) => ocr(strip(img, q, box, sparse ? 1800 : [1500, 1500, 1900][turn % 3]), sparse);
  const order = Object.keys(PLACES).filter(p => game === 'auto' || PLACES[p].games.includes(game)).sort((a, b) => (b === hint) - (a === hint));
  let text = '', codes = [], place = null;
  for (const p of order) {
    // Uma palavra solta no meio da arte pede o modo esparso; linhas de rodapé, o de bloco.
    text = await look(PLACES[p].box, (turn % 2 === 1) !== (p === 'middleRight'));
    codes = parseCodes(text, game);
    if (codes.length) { place = p; break; }
  }
  const known = codes[0]?.game ?? (game === 'auto' ? null : game);
  const box = known ? NAMES[known] ?? TOP : [TOP, TOP, MIDDLE][turn % 3];
  return { text: codes.length ? text : '', codes, name: guessName(await look(box, false)), place };
}

/** Junta as leituras da mesma carta. Um código só vale com o nome batendo ou lido em dois quadros. */
export function makeVotes() {
  const seen = new Map();
  return {
    add(codes) { for (const c of codes) { const k = JSON.stringify(c); seen.set(k, (seen.get(k) ?? 0) + 1); } },
    sure: (codes, name, cards) => codes.some(c => seen.get(JSON.stringify(c)) >= 2)
      || cards.some(c => similarity(c.name.replace(/\s*\(.*$/, ''), name) >= .6),
    clear: () => seen.clear(),
  };
}

/** Nitidez de um quadro, para escolher o melhor de uma sequência. */
export function sharpness(src) {
  const c = canvas(src.width / 2, src.height / 2), W = c.width;
  c.getContext('2d', { willReadFrequently: true }).drawImage(src, 0, 0, W, c.height);
  const d = pixels(c).data;
  let s = 0, n = 0;
  for (let y = 1; y < c.height - 1; y += 2) for (let x = 1; x < W - 1; x += 2, n++) {
    const i = (y * W + x) * 4 + 1, v = 4 * d[i] - d[i - 4] - d[i + 4] - d[i - W * 4] - d[i + W * 4];
    s += v * v;
  }
  return s / n;
}

/** Numa foto enviada a carta pode estar em qualquer tamanho: testa alguns e fica com a borda mais clara. */
export function findInPhoto(src) {
  const w = Math.min(src.width, src.height * RATIO), box = f => ({ x: (src.width - w * f) / 2, y: (src.height - w * f / RATIO) / 2, w: w * f, h: w * f / RATIO });
  // O tamanho conta na mesma escala em todas as tentativas, senão ganha uma moldura de dentro da carta.
  const rate = q => q.clear + q.w / w * 4;
  const found = [.97, .82, .68, .55].map(f => findCard(src, box(f), .13)).filter(Boolean).sort((a, b) => rate(b) - rate(a));
  return { guide: box(1), quad: found[0] ?? null };
}
