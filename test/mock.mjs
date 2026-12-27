// Simula as APIs externas (formatos copiados das respostas reais de 27/12/2026).
const J = o => new Response(JSON.stringify(o), { status: 200 });
const tp = (id, m) => ({ productId: id, marketPrice: m, lowPrice: m, midPrice: m });
const dex = (id, name, set, m) => ({ id, localId: id.split('-')[1], name, rarity: 'Rare', set: { name: set, cardCount: { official: 165, total: 207 } }, pricing: { tcgplayer: { unit: 'USD', 'holofoil': tp(1, m) }, cardmarket: { unit: 'EUR', trend: m * .8 } } });
globalThis.fetch = async url => {
  const u = new URL(url), p = u.pathname;
  if (u.host === 'open.er-api.com') return J({ rates: { USD: 1, BRL: 5.648306, EUR: .934427, GBP: .782, JPY: 161.9, ARS: 1629.9, CLP: 1014, COP: 3427, UYU: 41.4, PYG: 6187, MXN: 19.86, CAD: 1.43, AUD: 1.53, CHF: .863 }, time_last_update_unix: 1 });
  if (p.endsWith('/68/groups')) return J({ results: [{ groupId: 24957, name: 'ST-37: Starter Deck 37', abbreviation: 'ST-37' }] });
  const card = (productId, name, Number, Rarity) => ({ productId, name, imageUrl: '', url: 'https://www.tcgplayer.com/product/' + productId, extendedData: [{ name: 'Number', value: Number }, { name: 'Rarity', value: Rarity }] });
  if (p.endsWith('/24957/products')) return J({ results: [{ productId: 735362, name: 'Starter Deck 37', extendedData: [] }, card(738541, 'Monkey.D.Luffy (007)', 'ST37-007', 'SR'), card(739362, 'Monkey.D.Luffy (007) (Full Art)', 'ST37-007', 'SR'), card(738536, 'Usopp', 'ST37-002', 'C')] });
  if (p.endsWith('/24957/prices')) return J({ results: [{ productId: 738541, marketPrice: 3.74, subTypeName: 'Foil' }, { productId: 739362, marketPrice: 16.07, subTypeName: 'Foil' }, { productId: 738536, marketPrice: .13, subTypeName: 'Normal' }] });
  if (p.endsWith('/en/sets')) return J([{ id: 'sv03.5', cardCount: { official: 165 } }, { id: 'ecard2', cardCount: { official: 147 } }]);
  if (p.endsWith('/cards/sv03.5-199')) return J(dex('sv03.5-199', 'Charizard ex', '151', 200));
  if (p.endsWith('cardsetsinfo.php')) return J({ id: 1, name: 'Kuriboh', set_name: 'Metal Raiders', set_code: 'MRD-EN071', set_rarity: 'Super Rare', set_price: '0.00' });
  if (p.endsWith('cardinfo.php')) return J({ data: [{ id: 1, name: 'Kuriboh', ygoprodeck_url: 'https://ygoprodeck.com', card_sets: [{ set_name: 'Metal Raiders', set_code: 'MRD-EN071', set_rarity: 'Super Rare', set_price: '0' }], card_images: [{}], card_prices: [{ tcgplayer_price: '0.24', cardmarket_price: '0.07' }] }] });
  return new Response('{}', { status: 404 });
};
