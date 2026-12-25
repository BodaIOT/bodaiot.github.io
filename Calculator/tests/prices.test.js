'use strict';
// Раздел «Сравнение цен»: чтение чисел, печать, сравнение товаров. Сверка генератора — на целых числах, без кода раздела.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { number, prices } = Calc.tools;
const { read, format, fraction } = number;
const { compare, names, speech, clean, percent } = prices;

const plain = (s) => String(s).replaceAll('\u00a0', ' ');
const items = (...list) => list.map(([cost, amount]) => ({ cost: String(cost), amount: String(amount) }));
const line = (cost, amount) => { const [row] = compare(items([cost, amount])).rows; return row.lines ? row.lines.map(plain).join('; ') : `${row.state}${row.note ? ': ' + row.note : ''}`; };

test('чтение чисел', () => {
  for (const [text, want] of [
    ['1000', '1000'], ['0,1', '1/10'], ['0.1', '1/10'], ['1 299,90', '12999/10'], ['1\u00a0299,90', '12999/10'], ['1\u202f000 000', '1000000'],
    ['12,', '12'], [',5', '1/2'], ['.5', '1/2'], ['007', '7'], ['+5', '5'], ['-5', '-5'], ['−5,5', '-11/2'], ['0', '0'], ['0,00', '0'],
    ['1.299,90', '12999/10'], ['1,299.90', '12999/10'], ['1.000.000', '1000000'], ['1,234,567.5', '2469135/2'], ['1,299', '1299/1000'],
    ['', 'пусто'], ['  ', 'пусто'], [undefined, 'пусто'], [null, 'пусто'],
    ['abc', 'нет'], ['1e5', 'нет'], [',', 'нет'], ['-', 'нет'], ['1,2,3', 'нет'], ['1.2,3.4', 'нет'], ['12.34,5', 'нет'], ['--5', 'нет'], ['5-', 'нет'], ['100 г', 'нет'],
    ['Infinity', 'нет'], ['NaN', 'нет'], ['0x10', 'нет'], ['1'.repeat(41), 'нет'],
  ]) {
    const v = read(text);
    assert.equal(v === undefined ? 'пусто' : v === null ? 'нет' : v.d === 1n ? String(v.n) : `${v.n}/${v.d}`, want, JSON.stringify(text));
  }
});

test('печать чисел', () => {
  for (const [n, d, want, options] of [
    [10, 1, '10'], [25, 2, '12,5'], [25, 2, '12,50', { pad: true }], [100, 3, '33,33'], [2, 3, '0,667'], [1, 2, '0,50', { pad: true }], [1, 8, '0,125'],
    [534, 10000, '0,0534'], [1, 30000, '0,0000333'], [1000, 1, '1 000'], [1234567, 1, '1 234 567'], [999999, 1000, '1 000'], [9999, 10000, '1'], [1005, 1000, '1,01'],
    [0, 1, '0'], [-5, 2, '−2,5'], [-1, 100, '−0,01'], [10 ** 12, 1, '1·10¹²'], [123456 * 10 ** 9, 1, '1,23·10¹⁴'], [1, 10 ** 7, '1·10⁻⁷'], [99999 * 10 ** 9, 1, '1·10¹⁴'],
    [100, 3, '33,3', { places: 1 }], [7, 2, '4', { places: 0 }], [2, 3, '1', { places: 0 }],
  ]) assert.equal(plain(format(fraction(BigInt(n), BigInt(d)), options)), want, `${n}/${d}`);
});

test('цена за единицу: эталоны', () => {
  for (const [cost, amount, want] of [
    ['1000', '100', '10 ₽ за 1'], // пример пользователя
    ['1 000', '100', '10 ₽ за 1'], ['1000,00', '100.0', '10 ₽ за 1'], ['1000 ₽', '100', '10 ₽ за 1'], ['1000 руб.', '100', '10 ₽ за 1'], ['1000р', '100', '10 ₽ за 1'],
    ['0,3', '0,1', '3 ₽ за 1'], ['0,1', '0,3', '0,333 ₽ за 1; 33,33 ₽ за 100'], ['100', '3', '33,33 ₽ за 1'], ['200', '3', '66,67 ₽ за 1'], ['25', '2', '12,50 ₽ за 1'],
    ['1', '1', '1 ₽ за 1'], ['89,99', '1', '89,99 ₽ за 1'], ['89,99', '930', '0,0968 ₽ за 1; 9,68 ₽ за 100'], ['50', '1000', '0,05 ₽ за 1; 5 ₽ за 100'],
    ['5', '1000', '0,005 ₽ за 1; 5 ₽ за 1 000'], ['1', '100', '0,01 ₽ за 1; 1 ₽ за 100'], ['0,99', '100', '0,0099 ₽ за 1; 9,90 ₽ за 1 000'], ['99', '100', '0,99 ₽ за 1; 99 ₽ за 100'],
    ['1500000', '1', '1 500 000 ₽ за 1'], ['999999999999999', '0,001', '1·10¹⁸ ₽ за 1'], ['', '', 'empty'], [' ', ' ', 'empty'],
    ['100', '', 'part: Осталось ввести номинал'], ['', '100', 'part: Осталось ввести стоимость'],
    ['0', '100', 'bad: Стоимость должна быть больше нуля'], ['100', '0', 'bad: Номинал должен быть больше нуля'], ['0,00', '', 'bad: Стоимость должна быть больше нуля'],
    ['-5', '100', 'bad: Стоимость должна быть больше нуля'], ['100', '−5', 'bad: Номинал должен быть больше нуля'], ['0', '0', 'bad: Стоимость должна быть больше нуля'],
    ['abc', '100', 'bad: Стоимость нужна числом'], ['100', '100 г', 'bad: Номинал нужен числом'], ['₽', '1', 'part: Осталось ввести стоимость'], ['100', '1,2,3', 'bad: Номинал нужен числом'],
  ]) assert.equal(line(cost, amount), want, `${cost} / ${amount}`);
});

// Коротко: лучшие < худшие | выгоднее | дороже | порядок
function brief(list) {
  const r = compare(items(...list));
  return plain([r.best.map((i) => i + 1), r.worst.map((i) => i + 1), r.saving || '-', r.dearer || '-', r.order.map((o) => `${o.place}:${o.index + 1}`).join(' ')].join(' | '));
}
test('сравнение: эталоны', () => {
  for (const [list, want] of [
    [[[1000, 100], [1500, 100]], '1 | 2 | на 33,3 % | на 50 % | 1:1 2:2'],
    [[[1500, 100], [1000, 100]], '2 | 1 | на 33,3 % | на 50 % | 1:2 2:1'],
    [[[100, 1], [200, 1]], '1 | 2 | на 50 % | на 100 % | 1:1 2:2'],
    [[[100, 1], [400, 1]], '1 | 2 | на 75 % | на 300 % | 1:1 2:2'],
    [[['0,3', 1], ['0,1', '0,(3)'], ['0,9', 3]], '1,3 |  | - | - | 1:1 1:3'],
    [[['0,1', '0,1'], ['0,3', '0,3'], [7, 7]], '1,2,3 |  | - | - | 1:1 1:2 1:3'], // ничья всех
    [[[10, 1], [5, 1], [10, 2], [20, 1]], '2,3 | 4 | на 75 % | на 300 % | 1:2 1:3 3:1 4:4'], // ничья лучших
    [[[10, 1], [5, 1], [20, 2]], '2 | 1,3 | на 50 % | на 100 % | 1:2 2:1 2:3'], // ничья худших
    [[['', ''], [10, 1], ['', 5], [0, 1], [-3, 1], [30, 2]], '2 | 6 | на 33,3 % | на 50 % | 1:2 2:6'],
    [[[100000, 1], [100001, 1]], '1 | 2 | меньше чем на 0,01 % | меньше чем на 0,01 % | 1:1 2:2'],
    [[[10000, 1], [10001, 1]], '1 | 2 | меньше чем на 0,01 % | на 0,01 % | 1:1 2:2'],
    [[[1000, 1], [1004, 1]], '1 | 2 | на 0,4 % | на 0,4 % | 1:1 2:2'],
    [[[1, 1], [100000, 1]], '1 | 2 | больше чем на 99,9 % | на 9 999 900 % | 1:1 2:2'],
    [[[1, 1], [1000, 1]], '1 | 2 | на 99,9 % | на 99 900 % | 1:1 2:2'],
    [[[89.99, 930], [79.99, 800], [105, 1000]], '1 | 3 | на 7,8 % | на 8,5 % | 1:1 2:2 3:3'],
    [[[1, 3], [2, 6]], '1,2 |  | - | - | 1:1 1:2'],
    [[[10, 1]], '1 |  | - | - | 1:1'],
    [[], ' |  | - | - | '],
  ]) assert.equal(brief(list), want, JSON.stringify(list));
});

test('отметки, разница, общая мера, незаполненные', () => {
  const r = compare(items([50, 100], [1000, 100], [7, ''], ['x', 2], ['', '']));
  assert.deepEqual(r.rows.map((x) => [x.state, !!x.best, !!x.worst]), [['ready', true, false], ['ready', false, true], ['part', false, false], ['bad', false, false], ['empty', false, false]]);
  assert.deepEqual(r.rows[1].lines.map(plain), ['10 ₽ за 1', '1 000 ₽ за 100']); // у соседа меньше рубля: мера за 100 у обоих
  assert.deepEqual(r.gap.map(plain), ['9,50 ₽ за 1', '950 ₽ за 100']);
  assert.deepEqual(r.skipped, [2, 3]);
  assert.equal(r.rows[3].field, 'cost');
  assert.deepEqual(r.order.map((o) => o.share), [0.05, 1]);
  assert.ok(!compare(items([10, 1])).rows[0].best); // сравнивать не с чем
  assert.ok(!compare(items([10, 1], [10, 1])).rows[0].best);
});

test('слова', () => {
  assert.equal(plain(names([1])), 'Товар 2');
  assert.equal(plain(names([0, 2])), 'Товары 1 и 3');
  assert.equal(plain(names([0, 1, 2, 3, 4])), 'Товары 1, 2, 3, 4 и 5');
  assert.equal(plain(names([0, 1, 2, 3, 4, 5, 6])), 'Товары 1, 2, 3, 4 и ещё 3');
  const say = (...list) => plain(speech(compare(items(...list))));
  assert.equal(say([10, 1]), '');
  assert.equal(say([10, 1], [15, 1]), 'Выгоднее всего товар 1: 10 ₽ за 1, на 33,3 % выгоднее самого дорогого');
  assert.equal(say([10, 1], [20, 2]), 'Цена одинаковая: 10 ₽ за 1');
  assert.equal(plain(percent(fraction(12345n, 1000n))), 'на 12,3 %');
});

test('хранилище: испорченное чинится, пустое даёт два товара', () => {
  const two = [{ cost: '', amount: '' }, { cost: '', amount: '' }];
  for (const bad of [undefined, null, 0, '', 'x', {}, [], [null, 1, 'a', []], { items: 1 }]) assert.deepEqual(clean(bad), two, JSON.stringify(bad));
  assert.deepEqual(clean([{ cost: '5', amount: 2, extra: 1 }, null, { cost: {}, amount: ['7'] }]), [{ cost: '5', amount: '2' }, { cost: '', amount: '' }]);
  assert.equal(clean(Array.from({ length: 5000 }, () => ({ cost: '1', amount: '1' }))).length, prices.LIMIT);
  const [long] = clean([{ cost: '9'.repeat(1e6), amount: '1' }]);
  assert.equal(long.cost.length, prices.LONG);
  assert.doesNotThrow(() => compare([long]));
});

test('1000 случайных списков: порядок, ничьи, проценты и цены', () => {
  let seed = 20261225;
  const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
  const SCALE = 10000n;
  // Целое число десятитысячных → запись, какой её мог бы набрать человек
  const write = (v) => {
    const whole = String(v / SCALE), tail = String(v % SCALE).padStart(4, '0').replace(/0+$/, '');
    const grouped = next(2) ? whole.replace(/\B(?=(\d{3})+$)/g, ' ') : whole;
    return tail ? `${grouped}${',.'[next(2)]}${tail}` : grouped;
  };
  const value = () => [BigInt(1 + next(20)) * SCALE, BigInt(1 + next(1e6)) * 100n, BigInt(1 + next(2e9)), BigInt(1 + next(1e5)) * SCALE][next(4)];
  // Напечатанное обратно в дробь [n, d]
  const parse = (text) => { const s = text.replace(/[^\d,]/g, ''), places = s.includes(',') ? s.length - s.indexOf(',') - 1 : 0; return [BigInt(s.replace(',', '')), 10n ** BigInt(places)]; };
  for (let k = 0; k < 1000; k++) {
    const real = Array.from({ length: next(12) }, () => { // часть цен нарочно равные
      if (next(4)) return [value(), value()];
      const m = BigInt(1 + next(50));
      return [m * 3n * SCALE, m * 2n * SCALE];
    });
    const holes = real.map(() => next(8) === 0);
    const list = real.map(([c, a], i) => ({ cost: write(c), amount: holes[i] ? ['', '0', '-1', 'г'][next(4)] : write(a) }));
    const r = compare(list), about = `список ${k}: ${JSON.stringify(list)}`;
    const alive = real.map((_, i) => i).filter((i) => !holes[i]);
    const less = (i, j) => real[i][0] * real[j][1] < real[j][0] * real[i][1];
    assert.equal(r.ready, alive.length, about);
    assert.deepEqual(r.order.map((o) => o.index).sort((a, b) => a - b), alive, about);
    if (!alive.length) continue;
    const best = alive.filter((i) => !alive.some((j) => less(j, i))), worst = alive.filter((i) => !alive.some((j) => less(i, j)));
    assert.deepEqual(r.best, best, about);
    assert.deepEqual(r.worst, best.length === alive.length ? [] : worst, about);
    for (const o of r.order) {
      assert.equal(o.place, 1 + alive.filter((j) => less(j, o.index)).length, about);
      const [c, a] = real[o.index], text = r.rows[o.index].lines[0].split(' за')[0];
      if (!text.includes('·')) { // от рубля ошибка не больше полкопейки, меньше рубля — не больше 0,5 % цены
        const [n, d] = parse(text), off = c * d - n * a;
        assert.ok(200n * (off < 0n ? -off : off) <= (c >= a ? a : c) * d, `${about}: ${text}`);
      }
      assert.equal(o.dearer === null, best.includes(o.index), about);
      if (!o.dearer) continue;
      const [bc, ba] = real[best[0]], top = 100n * (c * ba - bc * a), bottom = bc * a; // проценты = top / bottom
      if (o.dearer.startsWith('меньше')) assert.ok(top * 100n < bottom, about);
      else if (!o.dearer.includes('·')) {
        const [n, d] = parse(o.dearer), off = top * d - n * bottom, times = top >= 1000n * bottom ? 2n : top >= bottom ? 20n : 200n;
        assert.ok(n > 0n && times * (off < 0n ? -off : off) <= bottom * d, `${about}: ${o.dearer}`);
      }
    }
  }
});
