// Visão da câmera: acha as bordas da carta, corrige a perspectiva e prepara as faixas para o OCR.
import { parseCodes, guessName, similarity } from './parse.js';

export const RATIO = 63 / 88;
const SMALL = 59 / 86; // Yu-Gi-Oh! e outros jogos japoneses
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

const at = (m, u, v) => { const z = m[6] * u + m[7] * v + 1; return [(m[0] * u + m[1] * v + m[2]) / z, (m[3] * u + m[4] * v + m[5]) / z]; };

/**
 * Acha a carta em qualquer lugar da imagem, sem depender da moldura. Aceita vídeo ou canvas de `sw` x `sh`.
 * Junta os pontos de borda em retas quase verticais e quase horizontais e escolhe as quatro que melhor
 * formam uma carta. Rápido o bastante para acompanhar o vídeo. Devolve os cantos em pixels de `src` ou null.
 */
export function locate(src, sw = src.width, sh = src.height) {
  const k = Math.min(1, 460 / Math.max(sw, sh)), small = canvas(sw * k, sh * k), W = small.width, H = small.height;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, W, H);
  const d = pixels(small).data, V = new Float32Array(W * H), U = new Float32Array(W * H);
  const TILT = .4, STEP = .025, N = Math.round(TILT * 2 / STEP) + 1;
  const pad = Math.ceil(TILT * Math.max(W, H) / 2) + 2, vw = W + pad * 2, hw = H + pad * 2;
  const votesV = new Float32Array(vw * N), votesH = new Float32Array(hw * N);
  const gx = new Float32Array(W * H), gy = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, p = i * 4;
    for (let c = 0; c < 3; c++) { // o canal de cor que mais muda
      const a = d[p + 4 + c] - d[p - 4 + c], b = d[p + W * 4 + c] - d[p - W * 4 + c];
      if (Math.abs(a) > Math.abs(gx[i])) gx[i] = a;
      if (Math.abs(b) > Math.abs(gy[i])) gy[i] = b;
    }
  }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, a = Math.abs(gx[i]), b = Math.abs(gy[i]);
    // Só o pico da borda vota, e só nas inclinações que combinam com a direção dela.
    if (a > 9 && a > b * 1.6 && a >= Math.abs(gx[i - 1]) && a >= Math.abs(gx[i + 1])) {
      const s = V[i] = Math.min(1, a / 36), t0 = -gy[i] / gx[i];
      for (let n = Math.max(0, Math.ceil((t0 - .2 + TILT) / STEP)); n < N && n * STEP - TILT <= t0 + .2; n++) votesV[n * vw + Math.round(x - (n * STEP - TILT) * (y - H / 2)) + pad] += s;
    }
    if (b > 9 && b > a * 1.6 && b >= Math.abs(gy[i - W]) && b >= Math.abs(gy[i + W])) {
      const s = U[i] = Math.min(1, b / 36), t0 = -gx[i] / gy[i];
      for (let n = Math.max(0, Math.ceil((t0 - .2 + TILT) / STEP)); n < N && n * STEP - TILT <= t0 + .2; n++) votesH[n * hw + Math.round(y - (n * STEP - TILT) * (x - W / 2)) + pad] += s;
    }
  }
  const peaks = (votes, w, least) => {
    const all = [], top = [];
    for (let n = 0; n < N; n++) for (let x = 1; x < w - 1; x++) {
      const i = n * w + x, s = votes[i] + (votes[i - 1] + votes[i + 1]) / 2;
      if (s > least) all.push({ at: x - pad, tilt: n * STEP - TILT, s });
    }
    all.sort((a, b) => b.s - a.s);
    for (const l of all) if (!top.some(t => Math.abs(t.at - l.at) < 4 && Math.abs(t.tilt - l.tilt) < .08)) { top.push(l); if (top.length === 22) break; }
    return top.sort((a, b) => a.at - b.at);
  };
  const pairs = (lines, least) => lines.flatMap((a, i) => lines.slice(i + 1).filter(b => b.at - a.at > least && Math.abs(a.tilt - b.tilt) < .16).map(b => [a, b]));
  const least = Math.min(W, H) * .22, PV = pairs(peaks(votesV, vw, least * .5), least), PH = pairs(peaks(votesH, hw, least * .4), least);
  const cross = (v, h) => {
    const y = (h.at + h.tilt * (v.at - v.tilt * H / 2 - W / 2)) / (1 - h.tilt * v.tilt);
    return [v.at + v.tilt * (y - H / 2), y];
  };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // Quanto do lado tem borda de verdade (os cantos são redondos, então ficam de fora).
  const solid = (map, a, b, across) => {
    let s = 0;
    for (let i = 0; i < 32; i++) {
      const u = .07 + .86 * (i + .5) / 32, p = Math.round(a[1] + (b[1] - a[1]) * u) * W + Math.round(a[0] + (b[0] - a[0]) * u);
      s += Math.max(map[p] || 0, map[p - across] || 0, map[p + across] || 0);
    }
    return s / 32;
  };
  let best = null;
  for (const [l, r] of PV) for (const [t, b] of PH) {
    if (Math.abs(l.tilt + r.tilt + t.tilt + b.tilt) > .3) continue;
    const c = [cross(l, t), cross(r, t), cross(r, b), cross(l, b)];
    if (c.some(([x, y]) => x < -2 || y < -2 || x > W + 1 || y > H + 1)) continue;
    const w = (dist(c[0], c[1]) + dist(c[3], c[2])) / 2, h = (dist(c[0], c[3]) + dist(c[1], c[2])) / 2, skew = Math.min(Math.abs(w / h / RATIO - 1), Math.abs(w / h / SMALL - 1));
    if (skew > .15) continue;
    const e = [solid(V, c[0], c[3], 1), solid(V, c[1], c[2], 1), solid(U, c[0], c[1], W), solid(U, c[3], c[2], W)], weak = Math.min(...e);
    if (weak < .3) continue;
    const bend = Math.abs(l.tilt - r.tilt) + Math.abs(t.tilt - b.tilt) + Math.abs(l.tilt + r.tilt + t.tilt + b.tilt) / 2;
    const score = e[0] + e[1] + e[2] + e[3] + weak * 2 - skew * 4 - bend * 2 + w / W * 1.5;
    if (!best || score > best.score) best = { score, c };
  }
  return best && best.c.map(([x, y]) => [(x + .5) / k, (y + .5) / k]);
}

/** Endireita a carta com uma folga em volta e procura as bordas de novo, agora de perto. */
export function refine(src, quad) {
  const xs = quad.map(p => p[0]), ys = quad.map(p => p[1]), side = Math.hypot(quad[1][0] - quad[0][0], quad[1][1] - quad[0][1]);
  const gap = side * .2, x0 = Math.max(0, Math.min(...xs) - gap), y0 = Math.max(0, Math.min(...ys) - gap);
  const cw = Math.min(src.width, Math.max(...xs) + gap) - x0, ch = Math.min(src.height, Math.max(...ys) + gap) - y0, k = Math.min(1, 450 / side);
  const near = canvas(cw * k, ch * k), nctx = near.getContext('2d', { willReadFrequently: true });
  nctx.imageSmoothingQuality = 'high';
  nctx.drawImage(src, x0, y0, cw, ch, 0, 0, near.width, near.height);
  const s = pixels(near).data, m = project(quad), w = 300, h = w / RATIO, g = 40, flat = canvas(w + g * 2, h + g * 2), o = new ImageData(flat.width, flat.height);
  for (let y = 0, i = 0; y < flat.height; y++) for (let x = 0; x < flat.width; x++, i += 4) {
    const [px, py] = at(m, (x + .5 - g) / w, (y + .5 - g) / h), ix = Math.round((px - x0) * k - .5), iy = Math.round((py - y0) * k - .5);
    const p = (Math.max(0, Math.min(near.height - 1, iy)) * near.width + Math.max(0, Math.min(near.width - 1, ix))) * 4;
    o.data[i] = s[p]; o.data[i + 1] = s[p + 1]; o.data[i + 2] = s[p + 2]; o.data[i + 3] = 255;
  }
  flat.getContext('2d').putImageData(o, 0, 0);
  const found = findCard(flat, { x: g, y: g, w, h });
  return found ? found.map(([x, y]) => at(m, (x - g) / w, (y - g) / h)) : quad;
}

/** Carta endireitada em cores, reduzida a w x h por média. Devolve vermelho, verde e azul em sequência. */
export function flatten(img, quad, w, h) {
  const m = project(quad), out = new Float32Array(w * h * 3), taps = 6, d = img.data;
  for (let y = 0; y < h * taps; y++) for (let x = 0; x < w * taps; x++) {
    const [px, py] = at(m, (x + .5) / (w * taps), (y + .5) / (h * taps));
    const p = (Math.max(0, Math.min(img.height - 1, py | 0)) * img.width + Math.max(0, Math.min(img.width - 1, px | 0))) * 4, o = ((y / taps | 0) * w + (x / taps | 0)) * 3;
    for (let k = 0; k < 3; k++) out[o + k] += d[p + k] / (taps * taps);
  }
  return out;
}

/**
 * Pedaço da carta (frações de 0 a 1) em cinza, já endireitado e tirado direto da imagem original,
 * sem reduzir antes. Sai com texto escuro em fundo claro. Com `dark`, guarda só o que é bem
 * escuro, para separar da arte as letras impressas em cima dela.
 */
export function strip(img, quad, [x0, y0, x1, y1], width, dark = false) {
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
  const lo = at(.02), top = Math.max(at(.98), lo + 1), hi = dark ? top - (top - lo) * .55 : top, invert = !dark && at(.5) < 105;
  const out = canvas(W, H), o = new ImageData(W, H);
  for (let i = 0; i < n; i++) { let v = Math.max(0, Math.min(255, (g[i] - lo) * 255 / (hi - lo))); if (invert) v = 255 - v; o.data.fill(v, i * 4, i * 4 + 3); o.data[i * 4 + 3] = 255; }
  out.getContext('2d').putImageData(o, 0, 0);
  return out;
}

/** Onde cada jogo imprime o código: [x0, y0, x1, y1] em frações da carta. */
const PLACES = {
  bottomLeft: { box: [0, .885, .45, 1], games: ['pokemon', 'magic', 'lorcana', 'riftbound', 'fab', 'yugioh', 'dbsuper', 'finalfantasy', 'unionarena'] },
  bottomRight: { box: [.6, .885, 1, 1], games: ['onepiece', 'starwars', 'pokemon', 'dbfusion', 'dbsuper', 'unionarena'] },
  middleRight: { box: [.55, .72, .94, .95], games: ['digimon'] },
  topRight: { box: [.6, 0, 1, .065], games: ['gundam'] },
  underArt: { box: [.55, .69, 1, .77], games: ['yugioh'] },
  bottomMiddle: { box: [.12, .93, .62, 1], games: ['fab'] },
};
/**
 * Como ler cada lugar em cada tentativa: [largura, modo esparso, só o escuro]. A ordem veio de testes com
 * cartas reais: palavra solta no meio da arte pede o modo esparso; linhas de rodapé, o de bloco.
 */
const LINES = [[1500, false, false], [1800, true, true], [1500, true, false]], LOOSE = [[1500, true, false], [2200, true, false], [2200, false, false]];
const HOW = { bottomRight: LOOSE, middleRight: LOOSE, topRight: [[1500, false, true], [1500, false, false], [2200, false, true]] };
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
 * tentativa (`onName` avisa o nome assim que sai; `alive` falso interrompe), para um quadro não repetir o erro do anterior. `hint` é o lugar que funcionou por último.
 */
export async function readCard(ocr, src, guide, game = 'auto', turn = 0, hint = null, quad = findCard(src, guide), { onName, alive = () => true } = {}) {
  const img = pixels(src), base = quad ?? corners(guide.x, guide.y, guide.w, guide.h), q = (quad && turn % 2 === 1 && widen(img, quad)) || base;
  const look = (box, [width, sparse, dark], lane) => ocr(strip(img, q, box, width, dark), sparse, lane), plain = [[1500, 1500, 1900][turn % 3], false, false];
  // O nome é lido ao mesmo tempo que o código, em outra linha de trabalho.
  const first = game === 'auto' ? [TOP, TOP, MIDDLE][turn % 3] : NAMES[game] ?? TOP, early = look(first, plain, 1);
  early.then(t => onName?.(guessName(t))).catch(() => onName?.(''));
  const order = Object.keys(PLACES).filter(p => game === 'auto' || PLACES[p].games.includes(game)).sort((a, b) => (b === hint) - (a === hint));
  let text = '', codes = [], place = null;
  for (const p of order) {
    if (!alive()) break; // a arte já respondeu
    text = await look(PLACES[p].box, (HOW[p] ?? LINES)[turn % 3], 0);
    codes = parseCodes(text, game);
    if (codes.length) { place = p; break; }
  }
  const known = codes[0]?.game ?? (game === 'auto' ? null : game), box = known ? NAMES[known] ?? TOP : first;
  return { text: codes.length ? text : '', codes, name: guessName(await (box === first ? early : look(box, plain, 1))), place };
}

/**
 * Carta de borda preta em mesa escura: a borda de fora não aparece e o contorno achado é a moldura impressa.
 * Se em volta dele estiver escuro, devolve o contorno alargado até onde a carta deve terminar; senão, null.
 */
function widen(img, quad) {
  const m = project(quad);
  let dark = 0, n = 0;
  for (let i = 0; i < 20; i++) for (const [u, v] of [[-.025, i / 19], [1.025, i / 19], [i / 19, 1.02]]) {
    const [x, y] = at(m, u, v).map(Math.round);
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
    const p = (y * img.width + x) * 4;
    n++; dark += Math.max(img.data[p], img.data[p + 1], img.data[p + 2]) < 75;
  }
  return n && dark / n > .8 ? [at(m, -.045, -.03), at(m, 1.045, -.03), at(m, 1.045, 1.085), at(m, -.045, 1.085)] : null;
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
  const seen = locate(src);
  if (seen) return { guide: null, quad: refine(src, seen) };
  const w = Math.min(src.width, src.height * RATIO), box = f => ({ x: (src.width - w * f) / 2, y: (src.height - w * f / RATIO) / 2, w: w * f, h: w * f / RATIO });
  // O tamanho conta na mesma escala em todas as tentativas, senão ganha uma moldura de dentro da carta.
  const rate = q => q.clear + q.w / w * 4;
  const found = [.97, .82, .68, .55].map(f => findCard(src, box(f), .13)).filter(Boolean).sort((a, b) => rate(b) - rate(a));
  return { guide: box(1), quad: found[0] ?? null };
}
