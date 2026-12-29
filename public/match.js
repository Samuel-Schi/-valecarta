// Reconhece a carta pela arte: compara a imagem da câmera com a foto de cada versão.
import { canvas, flatten } from './scan.js';

const W = 24, H = 34;
/** Cores da carta em uma grade pequena, sem brilho nem contraste, para a luz do ambiente não atrapalhar. */
function signature(rgb) { // rgb: Float32Array de W*H*3
  const out = new Float32Array(rgb.length);
  for (let c = 0; c < 3; c++) {
    let mean = 0, dev = 0;
    for (let i = c; i < rgb.length; i += 3) mean += rgb[i];
    mean /= W * H;
    for (let i = c; i < rgb.length; i += 3) dev += (rgb[i] - mean) ** 2;
    dev = Math.sqrt(dev / (W * H)) || 1;
    for (let i = c; i < rgb.length; i += 3) out[i] = Math.max(-2.5, Math.min(2.5, (rgb[i] - mean) / dev)); // reflexo forte pesa pouco
  }
  return out;
}
/** Semelhança de 0 a 1, aceitando a carta deslocada um quadradinho para qualquer lado. */
function alike(a, b) {
  let best = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    let ab = 0, aa = 0, bb = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = (y * W + x) * 3, j = ((y + dy) * W + x + dx) * 3;
      for (let c = 0; c < 3; c++) { const p = a[i + c], q = b[j + c]; ab += p * q; aa += p * p; bb += q * q; }
    }
    best = Math.max(best, ab / Math.sqrt(aa * bb || 1));
  }
  return best;
}

const known = new Map();
function reference(url) {
  if (!known.has(url)) known.set(url, (async () => {
    const img = new Image();
    img.crossOrigin = 'anonymous'; img.referrerPolicy = 'no-referrer'; 
    // O TCGplayer não libera a cópia que o navegador já guardou ao mostrar a carta; com outro endereço ele baixa de novo.
    img.src = url.includes('tcgplayer') ? `${url}?arte=1` : url;
    await img.decode();
    // Reduz em duas etapas, para cada quadradinho ser a média da região inteira.
    const mid = canvas(W * 4, H * 4), m = mid.getContext('2d', { willReadFrequently: true });
    m.imageSmoothingQuality = 'high'; m.drawImage(img, 0, 0, W * 4, H * 4);
    const d = m.getImageData(0, 0, W * 4, H * 4).data, rgb = new Float32Array(W * H * 3);
    for (let y = 0; y < H * 4; y++) for (let x = 0; x < W * 4; x++) for (let c = 0; c < 3; c++) rgb[((y >> 2) * W + (x >> 2)) * 3 + c] += d[(y * W * 4 + x) * 4 + c] / 16;
    return signature(rgb);
  })().catch(() => { known.delete(url); return null; }));
  return known.get(url);
}
const small = url => url?.replace(/\/high\.webp$/, '/low.webp').replace(/_in_1000x1000\.jpg$/, '_200w.jpg');

/**
 * Ordena `cards` pela semelhança com a carta fotografada. Devolve [{ card, score }], sem as que não têm imagem
 * utilizável. Imagem que demora demais fica de fora, para a leitura não travar em internet ruim;
 * `complete` diz se todas foram comparadas.
 */
export async function rankByArt(src, quad, cards, wait = 5000) {
  const mine = signature(flatten(src.getContext('2d').getImageData(0, 0, src.width, src.height), quad, W, H));
  const late = new Promise(r => setTimeout(r, wait, null));
  const scored = await Promise.all(cards.map(async card => {
    for (const url of [card.image, card.imageAlt]) {
      const ref = url && await Promise.race([reference(small(url)), late]);
      if (ref) return { card, score: alike(mine, ref) };
    }
    return null;
  }));
  return Object.assign(scored.filter(Boolean).sort((a, b) => b.score - a.score), { complete: scored.every(Boolean) });
}
