// Moedas: [código, nome]
export const CURRENCIES = [
  ['BRL', 'Real'],
  ['USD', 'Dólar'],
  ['EUR', 'Euro'],
  ['GBP', 'Libra'],
  ['JPY', 'Iene'],
  ['ARS', 'Peso argentino'],
  ['CLP', 'Peso chileno'],
  ['COP', 'Peso colombiano'],
  ['UYU', 'Peso uruguaio'],
  ['PYG', 'Guarani'],
  ['MXN', 'Peso mexicano'],
  ['CAD', 'Dólar canadense'],
  ['AUD', 'Dólar australiano'],
  ['CHF', 'Franco suíço'],
];

export function convert(amount, from, to, rates) {
  if (from === to) return amount;
  if (!rates?.[from] || !rates?.[to]) return null;
  return (amount / rates[from]) * rates[to];
}
/** Centavos inteiros, para somar sem erro de arredondamento. */
export const cents = value => Math.round((value + Number.EPSILON) * 100);
// Todo valor aparece com exatamente duas casas, em qualquer moeda.
export const format = (value, code) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents(value) / 100);
