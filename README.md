# Valecarta

Consulte o preço de uma carta por foto, câmera, nome ou código. Valores calculados pelo câmbio aparecem marcados como convertidos.

## Rodar no computador
1. Instale o Node.js 20.11 ou mais novo (https://nodejs.org).
2. Abra um terminal nesta pasta e rode `node server.js`.
3. Acesse http://localhost:3000. Não precisa de `npm install`.

A câmera só abre em `localhost` ou em endereço `https`. Para usar no celular, publique o site.

## Publicar na Cloudflare
O plano gratuito basta e o site não "dorme". A configuração está em `wrangler.jsonc`.
- Pelo terminal: `npx wrangler login` (uma vez) e depois `npx wrangler deploy`.
- Automático: no painel da Cloudflare, crie um Worker a partir deste repositório. Cada mudança no ramo `main` publica sozinha.

O Render continua funcionando como reserva, com `render.yaml` e `server.js`.

## Jogos e fontes
| Jogo | Fonte |
|---|---|
| Pokémon | TCGdex |
| Magic | Scryfall |
| Yu-Gi-Oh! | YGOPRODeck |
| Lorcana | Lorcast |
| One Piece, Digimon, Dragon Ball Fusion World, Dragon Ball Super (Masters), Flesh and Blood, Star Wars Unlimited, Gundam, Riftbound, Union Arena, Final Fantasy, Grand Archive | TCGCSV |

Fontes reservas, usadas só quando a principal falha ou não conhece o código: OPTCG API (One Piece), SWU-DB (Star Wars), Digimoncard.io e Riftcodex (as duas últimas sem preço). A ficha da carta (`public/data/info.js`) vem em português no Pokémon, no Magic e no Yu-Gi-Oh! quando a fonte tem a tradução.

O câmbio vem da ExchangeRate-API, com a Frankfurter de reserva. As consultas saem do aparelho da pessoa, em segundo plano (`public/data/`), e ficam guardadas nele por até um dia. TCGCSV e SWU-DB não aceitam acesso direto, então passam pela ponte em `worker/index.js`, que também guarda cópia. Leia os termos de cada uma antes de cobrar pelo site.

## Configuração (opcional)
A leitura da foto é feita no próprio aparelho, de graça. O site não usa chaves nem senhas. Estas opções só valem para o `server.js`.

| Variável | Para que serve | Padrão |
|---|---|---|
| `PORT` | Porta | 3000 |
| `TRUST_PROXY` | Use 1 atrás de um proxy, como no Render | desligada |

## Testes
`npm test`

## Como funciona
A busca leva a uma lista de cartas com foto e preço, com filtro por coleção e ordem por preço. Clicar em um jogo mostra todas as cartas dele, 30 por página; nos jogos do TCGCSV o total de páginas só aparece depois de uma busca por nome, que é quando a lista completa é baixada. Todo valor aparece com duas casas decimais, e os calculados pelo câmbio trazem a marca "Convertido de" com o preço original.

A câmera lê sozinha, sem botão. Ela acha a carta em qualquer lugar da imagem (a moldura é só uma sugestão), corrige a inclinação, e segue dois caminhos ao mesmo tempo: lê o código no lugar em que cada jogo o imprime (`public/scan.js`) e lê o nome e compara a arte com a foto de cada versão (`public/match.js`). Só afirma o preço quando a arte confere, o nome confere ou o mesmo código sai em duas leituras; na dúvida, mostra as versões para a pessoa escolher.

## Bibliotecas
vanilla-tilt 1.8.1 (carta em 3D) e Tesseract (leitura do texto). Ficam em `public/vendor`, com as licenças, e só são baixadas quando usadas. As fontes Anybody (títulos e preços) e Onest (textos) são livres e ficam em `public/fonts`. As decisões visuais estão em `DESIGN.md`.
