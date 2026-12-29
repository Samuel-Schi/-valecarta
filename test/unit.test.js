import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCodes, similarity, guessName } from '../public/parse.js';
import { clean } from '../public/data/info.js';
const first = (t, g) => parseCodes(t, g)[0];
const cases = [
  ['MEW EN 199/165', { game: 'pokemon', number: '199', total: '165' }],
  ['Illus. X 4 / 102 ★', { game: 'pokemon', number: '4', total: '102' }],
  ['OP01-001 L', { game: 'onepiece', code: 'OP01-001' }],
  ['0PO1-0O1', { game: 'onepiece', code: 'OP01-001' }],
  ['BT1-084 SR', { game: 'digimon', code: 'BT1-084' }],
  ['ST1-03', { game: 'digimon', code: 'ST1-03' }],
  ['FB01-139', { game: 'dbfusion', code: 'FB01-139' }],
  ['GD01-001', { game: 'gundam', code: 'GD01-001' }],
  ['MRD-PT071', { game: 'yugioh', code: 'MRD-EN071' }],
  ['40640057  1st', { game: 'yugioh', passcode: '40640057' }],
  ['43/204 • EN • 9', { game: 'lorcana', number: '43', total: '204', set: '9' }],
  ['SOR • EN 010/252', { game: 'starwars', set: 'SOR', number: '010', total: '252' }],
  ['OGN • 001/298', { game: 'riftbound', set: 'OGN', number: '001', total: '298' }],
  ['WTR001 M', { game: 'fab', code: 'WTR001' }],
  // Leituras reais do OCR com o ícone de raridade colado ou letras trocadas
  ['. BT5-1090', { game: 'digimon', code: 'BT5-109' }],
  ['0P05-00413 €)', { game: 'onepiece', code: 'OP05-004' }],
  ['es OP0S-02903', { game: 'onepiece', code: 'OP05-029' }],
  ['6001-021 CN ©', { game: 'gundam', code: 'GD01-021' }],
  ['ST1-030', { game: 'digimon', code: 'ST1-03' }],
  ['® MONO37 Narendra', { game: 'fab', code: 'MON037' }],
  ['R 0123\nDSK • EN  Artist', { game: 'magic', set: 'DSK', number: '123' }],
];
for (const [t, want] of cases) test(`lê "${t.replace('\n', ' / ')}"`, () => assert.deepEqual(first(t), want));
test('Magic no formato 123/281 quando o jogo está escolhido', () => assert.deepEqual(first('123/281 R\nDOM • EN', 'magic'), { game: 'magic', set: 'DOM', number: '123' }));
test('ST01-001 serve para One Piece e Gundam', () => assert.deepEqual(parseCodes('ST01-001').map(c => c.game), ['onepiece', 'gundam']));
test('código incompleto e ano do © não viram carta', () => { assert.deepEqual(parseCodes('GD01-04'), []); assert.deepEqual(parseCodes('LEG EN 2021'), []); });
test('texto comum não vira código', () => assert.deepEqual(parseCodes('Flip a coin. If heads, draw 3 cards.'), []));
test('nomes', () => { assert.ok(similarity('Charizard ex', 'Charizrd ex') > 0.9); assert.equal(guessName('STAGE\nCharizard ex HP 330 @'), 'Charizard ex'); assert.equal(guessName('584 Charizard 433'), 'Charizard'); assert.equal(guessName('Android 17'), 'Android 17'); });
test('jogos que só valem quando escolhidos', () => {
  assert.deepEqual(first('BT29-001 UC', 'dbsuper'), { game: 'dbsuper', code: 'BT29-001' });
  assert.deepEqual(first('UP01BT/NIK-2-001', 'unionarena'), { game: 'unionarena', set: 'UP01BT', number: 'UP01BT/NIK-2-001' });
  assert.deepEqual(first('25-001C', 'finalfantasy'), { game: 'finalfantasy', code: '25-001C' });
  assert.deepEqual(first('BT29-001 UC'), { game: 'digimon', code: 'BT29-001' });
});
test('texto da ficha sai sem HTML', () => assert.equal(clean('<strong>Ação</strong> &amp; 1<br>\r\n<br>fim<script>x</script>'), 'Ação & 1\nfimx'));
