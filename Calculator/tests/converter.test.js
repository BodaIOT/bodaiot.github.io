'use strict';
// Раздел «Конвертер»: единицы, точность, два поля. Эталоны выписаны из определений единиц, а не посчитаны кодом раздела.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { units, pair, number } = Calc.tools;
const { read, format, fraction, order } = number;

const plain = (s) => String(s).replaceAll('\u00a0', ' ');
const conv = (q, v, from, to) => plain(format(units.convert(q, from, to, read(v)), { long: true }));

test('эталоны', () => {
  const table = {
    length: [['1', 'in', 'mm', '25,4'], ['1', 'ft', 'in', '12'], ['1', 'yd', 'ft', '3'], ['1', 'mi', 'yd', '1 760'], ['1', 'mi', 'ft', '5 280'], ['1', 'mi', 'km', '1,609344'], ['1', 'nmi', 'm', '1 852'], ['100', 'km', 'mi', '62,137119'],
      ['1', 'm', 'cm', '100'], ['1', 'm', 'dm', '10'], ['1', 'm', 'um', '1 000 000'], ['1', 'mm', 'nm', '1 000 000'], ['180', 'cm', 'ft', '5,9055118'], ['1', 'nm', 'km', '1·10⁻¹²'], ['0', 'km', 'mi', '0']],
    mass: [['1', 'lb', 'kg', '0,45359237'], ['1', 'lb', 'oz', '16'], ['1', 'st', 'lb', '14'], ['1', 'ston', 'lb', '2 000'], ['1', 'lton', 'lb', '2 240'], ['1', 'oz', 'g', '28,349523125'], ['1', 'ozt', 'g', '31,1034768'], ['1', 'kg', 'lb', '2,2046226'],
      ['1', 't', 'kg', '1 000'], ['1', 'q', 'kg', '100'], ['1', 'g', 'ct', '5'], ['1', 'kg', 'mg', '1 000 000'], ['1', 'g', 'ug', '1 000 000'], ['175', 'lb', 'ozt', '2 552,0833']], // 175 фунтов = 2552 1/12 тройской унции
    speed: [['36', 'kmh', 'ms', '10'], ['1', 'ms', 'kmh', '3,6'], ['60', 'mph', 'kmh', '96,56064'], ['1', 'kn', 'kmh', '1,852'], ['1', 'kms', 'kmh', '3 600'], ['1', 'ms', 'mmin', '60'], ['15', 'mph', 'fps', '22'], ['100', 'kmh', 'mph', '62,137119']],
    time: [['1', 'd', 'h', '24'], ['1', 'wk', 'd', '7'], ['1', 'h', 's', '3 600'], ['1', 'min', 'ms', '60 000'], ['1', 'y', 'd', '365,2425'], ['1', 'y365', 'd', '365'], ['1', 'mo', 'd', '30,436875'], ['1', 'y', 'mo', '12'], ['1', 'd', 'ms', '86 400 000'],
      ['1000', 'd', 'wk', '142,85714'], ['90', 'min', 'h', '1,5'], ['400', 'y', 'd', '146 097']],
    temperature: [['0', 'C', 'F', '32'], ['100', 'C', 'F', '212'], ['-40', 'C', 'F', '−40'], ['0', 'C', 'K', '273,15'], ['0', 'K', 'C', '−273,15'], ['0', 'K', 'F', '−459,67'], ['98,6', 'F', 'C', '37'], ['0', 'F', 'R', '459,67'], ['491,67', 'R', 'C', '0'], ['0', 'F', 'C', '−17,777778'], ['-273,15', 'C', 'K', '0']],
    area: [['1', 'ha', 'a', '100'], ['6', 'a', 'm2', '600'], ['1', 'km2', 'ha', '100'], ['1', 'ac', 'm2', '4 046,8564224'], ['1', 'ac', 'ft2', '43 560'], ['1', 'mi2', 'ac', '640'], ['1', 'ft2', 'in2', '144'], ['1', 'yd2', 'ft2', '9'], ['1', 'm2', 'cm2', '10 000'], ['1', 'm2', 'mm2', '1 000 000'], ['1', 'm2', 'dm2', '100'], ['1', 'in2', 'cm2', '6,4516']],
    volume: [['1', 'galus', 'l', '3,785411784'], ['1', 'galus', 'in3', '231'], ['1', 'galuk', 'l', '4,54609'], ['1', 'galus', 'qtus', '4'], ['1', 'galus', 'ptus', '8'], ['1', 'galus', 'flozus', '128'], ['1', 'galuk', 'ptuk', '8'], ['1', 'galuk', 'flozuk', '160'], ['1', 'bbl', 'galus', '42'],
      ['1', 'm3', 'l', '1 000'], ['1', 'l', 'ml', '1 000'], ['1', 'tbsp', 'tsp', '3'], ['1', 'ft3', 'in3', '1 728'], ['1', 'flozus', 'ml', '29,5735295625'], ['1', 'ptuk', 'ml', '568,26125']],
    data: [['1', 'B', 'bit', '8'], ['1', 'KB', 'B', '1 000'], ['1', 'KiB', 'B', '1 024'], ['1', 'MiB', 'KiB', '1 024'], ['1', 'GiB', 'MiB', '1 024'], ['1', 'TiB', 'GiB', '1 024'], ['1', 'TiB', 'B', '1 099 511 627 776'], ['1', 'TB', 'TiB', '0,90949470'.replace(/0$/, '')], ['1', 'GB', 'MB', '1 000'],
      ['100', 'Mbit', 'MB', '12,5'], ['1', 'Gbit', 'Mbit', '1 000'], ['1', 'Mbit', 'kbit', '1 000'], ['256', 'GB', 'GiB', '238,41858']],
    pressure: [['1', 'atm', 'Pa', '101 325'], ['1', 'atm', 'torr', '760'], ['760', 'mmHg', 'Pa', '101 325,01'], ['1', 'bar', 'kPa', '100'], ['1', 'at', 'Pa', '98 066,5'], ['1', 'at', 'mmH2O', '10 000'], ['1', 'hPa', 'Pa', '100'], ['1', 'MPa', 'bar', '10'], ['1', 'psi', 'Pa', '6 894,7573'], ['1', 'inHg', 'mmHg', '25,4'], ['1', 'atm', 'psi', '14,695949']],
    energy: [['1', 'cal', 'J', '4,184'], ['1', 'kcal', 'kJ', '4,184'], ['1', 'calit', 'J', '4,1868'], ['1', 'kcalit', 'cal', '1 000,6692'], ['1', 'kWh', 'MJ', '3,6'], ['1', 'Wh', 'J', '3 600'], ['1', 'BTU', 'J', '1 055,05585262'], ['1', 'eV', 'J', '1,6021766·10⁻¹⁹'], ['1', 'J', 'eV', '6,2415091·10¹⁸']],
    power: [['1', 'ps', 'W', '735,49875'], ['1', 'hp', 'W', '745,69987'], ['1', 'kW', 'ps', '1,3596216'], ['1', 'Gcalh', 'MW', '1,163'], ['1', 'kcalh', 'W', '1,163'], ['1', 'MW', 'kW', '1 000'], ['12000', 'BTUh', 'kW', '3,5168528']],
    angle: [['1', 'rev', 'deg', '360'], ['180', 'deg', 'rad', '3,1415927'], ['1', 'rad', 'deg', '57,29578'], ['1', 'deg', 'arcmin', '60'], ['1', 'deg', 'arcsec', '3 600'], ['100', 'gon', 'deg', '90'], ['1', 'rad', 'mrad', '1 000'], ['-90', 'deg', 'gon', '−100']],
  };
  let count = 0;
  for (const { id } of units.quantities) for (const [v, from, to, want] of table[id]) { assert.equal(conv(id, v, from, to), want, `${id}: ${v} ${from} → ${to}`); count++; }
  assert.ok(count > 100, String(count));
});

test('каждая пара единиц туда и обратно без остатка', () => {
  for (const { id, units: list } of units.quantities) for (const x of list) for (const y of list) for (const text of ['1', '0,1', '123456,789', '0,000001']) {
    const v = read(text);
    assert.equal(order(units.convert(id, y.id, x.id, units.convert(id, x.id, y.id, v)), v), 0, `${id}: ${x.id} → ${y.id}`);
  }
});

test('коды и слова: у каждой единицы есть название и знак, знаки не повторяются', () => {
  for (const q of units.quantities) {
    assert.ok(units.title(q.id));
    assert.ok(units.has(q.id, q.a) && units.has(q.id, q.b) && q.a !== q.b);
    const { title, ...words } = units.WORDS[q.id];
    assert.deepEqual(Object.keys(words).sort(), q.units.map((u) => u.id).sort(), q.id);
    for (const at of [0, 1]) assert.equal(new Set(Object.values(words).map((w) => w[at])).size, q.units.length, q.id);
  }
  assert.ok(!units.has('length', 'constructor') && !units.hasQuantity('toString') && !units.has('нет', 'm'));
});

test('отрицательные и абсолютный ноль', () => {
  const check = (q, id, v) => units.check(q, id, read(v));
  assert.equal(check('length', 'm', '-1'), 'negative');
  assert.equal(check('length', 'm', '0'), '');
  assert.equal(check('angle', 'deg', '-90'), '');
  for (const [id, zero, below] of [['C', '−273,15', '-273,16'], ['F', '−459,67', '-459,68'], ['K', '0', '-0,01'], ['R', '0', '-1']]) {
    assert.equal(plain(format(units.coldest(id), { long: true })), zero);
    assert.equal(check('temperature', id, zero), '');
    assert.equal(check('temperature', id, below), 'cold');
  }
});

test('подробная печать и чтение своей же записи', () => {
  for (const [n, d, want] of [
    [1n, 3n, '0,33333333'], [2n, 3n, '0,66666667'], [3n, 10n, '0,3'], [10n, 3n, '3,3333333'], [1n, 1n, '1'], [123456789n, 1000n, '123 456,789'], [999999999999n, 1n, '999 999 999 999'], [123456789012345n, 1n, '123 456 789 012 345'],
    [10n ** 15n, 1n, '1·10¹⁵'], [123456789n * 10n ** 10n, 1n, '1,2345679·10¹⁸'], [1n, 10n ** 6n, '0,000001'], [1n, 10n ** 7n, '1·10⁻⁷'], [-1n, 3n, '−0,33333333'], [99999999999n, 100000000000n, '0,99999999999'], [2999999999n, 3000000000n, '1'], [0n, 1n, '0'],
  ]) {
    const text = format(fraction(n, d), { long: true });
    assert.equal(plain(text), want);
    assert.ok(read(text), text);
  }
  const same = (text, want) => { const v = read(text); assert.equal(v && `${v.n}/${v.d}`, want, text); };
  same('1,5·10³', '1500/1');
  same('−2·10⁻²', '-1/50');
  same('·10³', null);
  same('1·10', null);
  same('1·10⁹⁹⁹', null);
});

test('два поля: ошибка не копится, одинаковых единиц не бывает', () => {
  let p = { a: 'km', b: 'mi', side: 'a', text: '0,1' };
  for (let i = 0; i < 500; i++) p = pair.swap(pair.pick(p, i % 2 ? 'a' : 'b', ['ft', 'nmi', 'in', 'yd'][i % 4]));
  assert.equal(p.text, '0,1');
  p = { a: 'km', b: 'mi', side: 'a', text: '5' };
  assert.deepEqual(pair.pick(p, 'a', 'mi'), { a: 'mi', b: 'km', side: 'a', text: '5' });
  assert.deepEqual(pair.pick(p, 'b', 'mi'), p);
  assert.deepEqual(pair.pick(p, 'b', 'm'), { ...p, b: 'm' });
  const typed = pair.type(p, 'b', '7');
  assert.deepEqual([pair.from(typed), pair.to(typed), typed.text], ['mi', 'km', '7']);
  assert.deepEqual(['5', '-5', '−5', '', '−'].map((text) => pair.negate({ ...p, text }).text), ['−5', '5', '5', '−', '']);
  assert.equal(pair.type(p, 'a', '1'.repeat(99)).text.length, pair.LONG);
});

test('хранилище: негодное заменяется', () => {
  const has = (id) => units.has('length', id), start = { a: 'in', b: 'cm', text: '1' }, fresh = { ...start, side: 'a' };
  for (const bad of [undefined, null, 1, 'x', [], {}, { a: 'km', b: 'km', text: 5 }, { a: 'km', b: 'kg' }, { a: ['km'], b: 'm' }, { a: '__proto__', b: 'm' }]) assert.deepEqual(pair.clean(bad, has, start), fresh);
  const good = { a: 'km', b: 'm', side: 'b', text: '' };
  assert.deepEqual(pair.clean(JSON.parse(JSON.stringify(good)), has, start), good);
});
