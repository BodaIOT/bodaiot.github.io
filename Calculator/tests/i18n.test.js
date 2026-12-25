'use strict';
// Два языка: словари совпадают по устройству, русских слов вне словарей нет, числа читаются и пишутся по правилам языка.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Calc = require('./load.js');
const { i18n } = Calc;
const { ru, en } = i18n.words;
const { parse } = Calc.core;
const { number, prices, units, currency, pair } = Calc.tools;
const root = path.join(__dirname, '..');
const plain = (s) => String(s).replaceAll('\u00a0', ' ');
// Язык общий на весь процесс: после проверки возвращаем русский
const inside = (lang, fn) => { i18n.use(lang); try { return fn(); } finally { i18n.use('ru'); } };
const CYRILLIC = /[А-Яа-яЁё]/;

const isPlural = (v) => typeof v === 'object' && !Array.isArray(v) && 'one' in v && ('other' in v || 'many' in v) && !('money' in v);
const slots = (s) => [...new Set(s.match(/\{\w+\}/g) || [])].sort().join();
function compare(a, b, at) {
  if (typeof a === 'string') {
    assert.equal(typeof b, 'string', at);
    assert.ok(a.trim() && b.trim(), `${at}: пустой текст`);
    assert.equal(slots(a), slots(b), `${at}: подстановки`);
    return;
  }
  if (isPlural(a)) {
    assert.deepEqual([Object.keys(a), Object.keys(b)], [['one', 'few', 'many'], ['one', 'other']], at);
    const all = [...Object.values(a), ...Object.values(b)].map(slots);
    assert.equal(new Set(all).size, 1, `${at}: подстановки`);
    return;
  }
  assert.equal(Array.isArray(a), Array.isArray(b), at);
  if (at !== '.prices.suffixes' && at !== '') assert.deepEqual(Object.keys(a), Object.keys(b), at);
  if (at === '') assert.deepEqual(Object.keys(a), Object.keys(b));
  if (at !== '.prices.suffixes') for (const k of Object.keys(a)) compare(a[k], b[k], `${at}.${k}`);
}
test('словари: одинаковые ключи, подстановки и формы числа', () => compare(ru, en, ''));

test('в английском словаре нет кириллицы', () => {
  const walk = (v, at) => (typeof v === 'string' ? assert.doesNotMatch(v, CYRILLIC, at) : Object.entries(v).forEach(([k, x]) => { assert.doesNotMatch(k, CYRILLIC); walk(x, `${at}.${k}`); }));
  walk(en, 'en');
});

const files = ['js/ui', 'js/tools'].flatMap((dir) => fs.readdirSync(path.join(root, dir)).map((f) => `${dir}/${f}`));
const code = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/(^|\s)\/\/.*$/gm, '').replace(/\/\*[^]*?\*\//g, '');
test('русских строк вне словарей нет: js/ui, js/tools, разметка', () => {
  assert.ok(files.length > 25);
  for (const file of files) code(file).split('\n').forEach((l) => assert.doesNotMatch(l, CYRILLIC, `${file}: ${l.trim()}`));
  const html = fs.readFileSync(path.join(root, 'Calculator.html'), 'utf8').replace(/<!--[^]*?-->/g, '').replace(/<title>.*<\/title>/, ''); // title до скриптов видят только поисковики
  assert.doesNotMatch(html, CYRILLIC);
});

test('каждый ключ, который просит код, есть в словаре', () => {
  let n = 0;
  const known = (key, at) => { n++; assert.notEqual(i18n.find(key), undefined, `${at}: ${key}`); };
  for (const file of files) for (const m of code(file).matchAll(/'((?:sections|app|answer|history|settings|tip|chrome|tabs|prices|pair|converter|currency|screens|graphs)\.[\w.]+)'/g)) known(m[1], file);
  for (const m of fs.readFileSync(path.join(root, 'Calculator.html'), 'utf8').matchAll(/data-(?:text|label)="([^"]+)"/g)) known(m[1], 'Calculator.html');
  for (const [, name] of Calc.ui.settings.ACCENTS) known(`colors.${name}`, 'цвета');
  assert.ok(n > 100, String(n));
  assert.equal(i18n.t('no.such.key'), 'no.such.key');
  assert.equal(i18n.t('keys.constructor'), 'keys.constructor');
});

test('язык по браузеру: первый русский — русский, любой другой — английский', () => {
  for (const [list, want] of [[['ru'], 'ru'], [['ru-RU', 'en'], 'ru'], [['RU'], 'ru'], [['en-US', 'ru'], 'en'], [['uk-UA', 'ru'], 'en'], [['de'], 'en'], [['run'], 'en'], [[], 'en'], [undefined, 'en'], [[undefined], 'en']]) assert.equal(i18n.resolve('auto', list), want, String(list));
  assert.equal(i18n.resolve('en', ['ru']), 'en');
  assert.equal(i18n.resolve('ru', ['en']), 'ru');
  let calls = 0;
  i18n.watch(() => { calls++; });
  i18n.use('ru');
  i18n.use('de');
  assert.equal(calls, 0);
  inside('en', () => assert.equal(i18n.lang, 'en'));
  assert.equal(calls, 2);
});

test('формы числа', () => {
  const form = (lang, want) => { for (const [n, f] of want) assert.equal(i18n.plural(n, lang), f, `${lang} ${n}`); };
  form('ru', [[0, 'many'], [1, 'one'], [2, 'few'], [4, 'few'], [5, 'many'], [11, 'many'], [12, 'many'], [14, 'many'], [21, 'one'], [22, 'few'], [25, 'many'], [111, 'many'], [112, 'many'], [121, 'one'], [1002, 'few']]);
  form('en', [[0, 'other'], [1, 'one'], [2, 'other'], [21, 'other']]);
  assert.equal(i18n.count('history.more', 22), 'и ещё 22 решения');
  assert.equal(inside('en', () => i18n.count('history.more', 1)), 'and 1 more solution');
});

// ---- Числа ----
const value = (v) => (v === undefined ? 'пусто' : v === null ? 'нет' : v.d === 1n ? String(v.n) : `${v.n}/${v.d}`);
test('чтение: где запятая разряд, а где дробная часть', () => {
  for (const [text, inRu, inEn] of [
    ['1,299', '1299/1000', '1299'], ['1.299', '1299/1000', '1299/1000'], ['1,234.5', '2469/2', '2469/2'], ['1.234,5', '2469/2', '2469/2'], ['−12,345', '-2469/200', '-12345'], ['123,456', '15432/125', '123456'],
    ['1,5', '3/2', '3/2'], ['1.5', '3/2', '3/2'], ['1,29', '129/100', '129/100'], ['1,2999', '12999/10000', '12999/10000'], ['0,299', '299/1000', '299/1000'], [',299', '299/1000', '299/1000'], ['1234,567', '1234567/1000', '1234567/1000'], ['0.125', '1/8', '1/8'],
    ['1,000,000', '1000000', '1000000'], ['1.000.000', '1000000', '1000000'], ['1 299', '1299', '1299'], ['1.5·10³', '1500', '1500'], ['1,2,3', 'нет', 'нет'], ['1e5', 'нет', 'нет'], ['', 'пусто', 'пусто'],
  ]) {
    assert.equal(value(number.read(text)), inRu, `ru ${text}`);
    inside('en', () => assert.equal(value(number.read(text)), inEn, `en ${text}`));
    inside('en', () => assert.equal(value(number.parse(text)), inRu, `parse ${text}`)); // без языка — всегда одинаково
  }
});

test('печать по-английски, и read понимает свою запись', () => inside('en', () => {
  for (const [n, d, want, options] of [[1234567, 1, '1,234,567'], [2469, 2, '1,234.5'], [25, 2, '12.50', { pad: true }], [-1299, 1, '−1,299'], [1, 8, '0.125'], [123456 * 10 ** 9, 1, '1.23·10¹⁴'], [1, 3, '0.33333333', { long: true }], [1299, 1000, '1.299', { long: true }]]) {
    assert.equal(number.format(number.fraction(BigInt(n), BigInt(d)), options), want);
  }
  for (let i = 0; i < 3000; i++) {
    const v = number.fraction(BigInt(i * 7919 % 2000003), [1n, 10n, 100n, 1000n][i % 4]), text = number.format(v, { long: true });
    assert.equal(number.order(number.read(text), v), 0, text);
  }
}));

test('хранилище: значение набранного от языка не зависит', () => {
  assert.equal(inside('en', () => number.stored('1,299')), '1 299');
  assert.equal(inside('en', () => number.stored('₽1,299')), '₽1 299');
  for (const [text, inRu, inEn] of [['1,299', '1,299', '1.299'], ['0.5', '0,5', '0.5'], ['1 299', '1 299', '1,299'], ['1.299,90', '1 299,90', '1,299.90'], ['1000', '1000', '1000'], ['−2,', '−2,', '−2.'], ['0 001', '1', '1'], ['1000 ₽', '1000 ₽', '1000 ₽'], ['1 000 руб.', '1 000 руб.', '1,000 руб.'],
    ['1,5·10⁷', '1,5·10⁷', '1.5·10⁷'], ['abc', 'abc', 'abc'], ['1,2,3', '1,2,3', '1,2,3'], ['', '', ''], ['-', '-', '-'], ['100 г', '100 г', '100 г']]) {
    assert.equal(plain(number.shown(text)), inRu, `ru ${text}`);
    assert.equal(inside('en', () => number.shown(text)), inEn, `en ${text}`);
  }
  const read = (s) => number.read(s.replace('₽', '')); // так же делает prices.js
  // Набрали на одном языке, открыли на другом, вернулись: число то же
  for (const text of ['1,299', '1.299', '12,345', '0,299', '1,5', '1.5', '1,234.5', '1.234,5', '1,000,000', '999', '1000', '12 345', '-1,299', '1,299·10³', '007', '0,', '.5', '100,000', '₽1,299']) {
    for (const [from, to] of [['ru', 'en'], ['en', 'ru'], ['en', 'en'], ['ru', 'ru']]) {
      const [v, saved] = inside(from, () => [read(text), number.stored(text)]);
      assert.equal(value(inside(to, () => read(number.shown(saved)))), value(v), `${text}: ${from} → ${to}, в хранилище ${saved}`);
      const again = inside(to, () => number.stored(number.shown(saved)));
      assert.equal(value(inside(from, () => read(number.shown(again)))), value(v), `${text}: ${from} → ${to} → ${from}`);
    }
  }
});

// ---- Калькулятор ----
const say = (text, options) => {
  const v = Calc.ui.answer(Calc.engine.solve(parse(text), options)), line = (parts) => parts.map((p) => p.label || p.text).join(' ');
  return [v.main.map(line), v.notes.map(line), v.alt.map(line)].map((l) => l.join(' | ')).join(' # ').replace(/( # )+$/, '');
};
test('ответы по-английски', () => inside('en', () => {
  for (const [text, want] of [
    ['5/x=32/4828;y=343+x', '(x, y) = (754.375, 1097.375) #  # (x, y) = (6035/8, 8779/8) (x, y) = (754 3/8, 1097 3/8)'],
    ['x^2=2', 'x ≈ −1.414214 | x ≈ 1.414214 #  # x = −sqrt(2) x = sqrt(2)'], ['x+y=1;2x+2y=2', '(x, y) = (1−y, y) # y — any number'],
    ['x^2+y^2=1;x=x', '(x, y) = (−sqrt(1−y^2), y) | (x, y) = (sqrt(1−y^2), y) # y — any number for which the answer is defined'],
    ['a*x+b=0', 'x = −b/a # for a ≠ 0'], ['x^2>4', 'x < −2 or x > 2 #  # (−∞, −2) ∪ (2, +∞)'], ['x/x=1', 'x — any number | x ≠ 0'],
    ['int(2x,x)', 'x^2+C C ∈ ℝ'], ['int(1/x,x,-1,1)', 'The integral diverges'], ['lim(1/x,x,0)', 'The limit does not exist # from the left −∞ from the right ∞'], ['lim(sin(x),x,inf)', 'The limit does not exist'], ['int(e^(-a*x),x,0,inf)', 'for a > 0: 1/a | for a ≤ 0: the integral diverges'],
    ['2=2', 'True'], ['2>3', 'False'], ['x+1=x', 'No solutions'], ['sin(x)=2', 'No real solutions'], ['1/0', 'The expression is undefined'], ['x^5+a*x+1=0', 'We couldn’t solve this problem'],
    ['abs(x)=x+a', 'for a > 0: x = −a/2 | for a = 0: x ≥ 0 | for a < 0: no solutions'],
    ['x^2>a', 'for a ≥ 0: x < −sqrt(a) or x > sqrt(a) | for a < 0: x — any number'],
    ['x*sin(x)>0', '−π−2·π·k < x < −2·π·k or 2·π·k < x < π+2·π·k k ∈ ℤ k ≥ 0 #  # (−π−2·π·k, −2·π·k) ∪ (2·π·k, π+2·π·k) k ∈ ℤ k ≥ 0'],
    ['cos(x)=x/100', 'x ≈ −4.665715 | x ≈ −1.586664 | x ≈ 1.555243 | x ≈ 4.760007 | x ≈ 7.776142 # These are the solutions closest to zero. There are a great many and no exact formula'],
    ['tan(x)=x', 'x ≈ −7.725252 | x ≈ −4.493409 | x = 0 | x ≈ 4.493409 | x ≈ 7.725252 # These are the solutions closest to zero. There are infinitely many and no exact formula | Exactly one solution in each interval −π/2+π·k < x < π/2+π·k k ∈ ℤ'],
  ]) assert.equal(say(text), want, text);
  assert.equal(Calc.ui.answer({ kind: 'incomplete' }).main[0][0].text, en.answer.incomplete);
}));

test('ввод и ответ рисуются с десятичным знаком языка, сам ввод не меняется', () => {
  const { layout } = Calc.ui, ed = Calc.editor.create();
  for (const c of ['1', '.', '5']) ed.run(c);
  const drawn = () => layout(ed.rows).ops.filter((o) => o.k === 'text').map((o) => o.v).join(' ');
  assert.equal(drawn(), '1,5');
  assert.equal(inside('en', drawn), '1.5');
  assert.deepEqual(ed.rows, [['1', '.', '5']]);
  const again = Calc.editor.create();
  for (const c of '1,5') again.type(c);
  assert.deepEqual(again.rows, ed.rows); // с физической клавиатуры годятся обе
});

test('координаты: рядом с дробной запятой числа разделяет точка с запятой', () => {
  const marks = (text) => Calc.ui.answer(Calc.engine.solve(parse(text))).main[0][0].row.filter((c) => c.t === 'group').map((g) => g.x.find((c) => c.t === 'sep').v).join('');
  assert.equal(marks('x+y=1;x-y=0.5'), ';;'); // (x; y) = (0,75; 0,25)
  assert.equal(marks('x+y=3;x-y=1'), ',,'); // (x, y) = (2, 1)
  assert.equal(inside('en', () => marks('x+y=1;x-y=0.5')), ',,'); // (x, y) = (0.75, 0.25)
});

// ---- Разделы ----
test('сравнение цен по-английски', () => inside('en', () => {
  const r = prices.compare([{ cost: '₽1,000', amount: '100' }, { cost: '1,500 RUB', amount: '100' }, { cost: '12.5 руб.', amount: '' }]);
  assert.deepEqual(r.rows.map((x) => x.lines?.map(plain).join() ?? x.note), ['₽10 per 1', '₽15 per 1', 'Now enter the amount']);
  assert.deepEqual([r.dearer, r.saving], ['50%', '33.3%']);
  assert.equal(plain(prices.speech(r)), 'Best deal, item 1: ₽10 per 1, 33.3% cheaper than the most expensive');
  assert.equal(plain(prices.names([0, 1, 2, 3, 4, 5, 6])), 'Items 1, 2, 3, 4 and 3 more');
  assert.equal(prices.percent(number.fraction(1n, 1000n)), 'less than 0.01%');
}));

test('единицы: на обоих языках у каждой есть название и знак, знаки не повторяются', () => {
  for (const lang of i18n.langs) inside(lang, () => {
    for (const q of units.quantities) {
      const { title, ...words } = units.WORDS[q.id];
      assert.ok(title);
      assert.deepEqual(Object.keys(words).sort(), q.units.map((u) => u.id).sort(), q.id);
      for (const at of [0, 1]) assert.equal(new Set(Object.values(words).map((w) => w[at])).size, q.units.length, `${lang} ${q.id}`);
    }
  });
  inside('en', () => assert.deepEqual(['kmh', 'mph'].map((id) => units.sign('speed', id)).concat(units.sign('mass', 'lb')), ['km/h', 'mph', 'lb']));
});

test('валюты: поиск на обоих языках, курс от языка не зависит', () => {
  const data = currency.parse(fs.readFileSync(path.join(__dirname, 'cases', 'rates.xml'), 'utf8')), all = currency.codes(data);
  for (const lang of i18n.langs) inside(lang, () => {
    const find = (q) => currency.find(all, data, q);
    for (const [q, code] of [['форинт', 'HUF'], ['forint', 'HUF'], ['казах', 'KZT'], ['Kazakh', 'KZT'], ['hungary', 'HUF'], ['sek', 'SEK'], ['yuan', 'CNY'], ['new zealand', 'NZD']]) assert.equal(find(q)[0], code, `${lang} ${q}`);
    for (const code of all) assert.notEqual(currency.nameOf(data, code), code);
    // Три знака после запятой по-английски были бы тысячами: курсы читаются без языка
    const odd = { date: data.date, list: [{ code: 'USD', name: 'x', nominal: '1', value: '81,904' }] };
    assert.equal(value(currency.rateOf(currency.clean(odd), 'USD')), '10238/125');
  });
  inside('en', () => assert.equal(currency.nameOf(data, 'HUF'), 'Hungarian forint'));
  for (const code of all) assert.ok(ru.currencies[code] && en.currencies[code], code);
});

test('сохранённое поле конвертера открывается на обоих языках', () => {
  const start = { a: 'in', b: 'cm', text: '1' }, saved = { a: 'km', b: 'm', side: 'a', text: '1,299' };
  const open = () => value(number.read(number.shown(pair.clean(saved, (id) => units.has('length', id), start).text)));
  assert.equal(open(), '1299/1000');
  assert.equal(inside('en', open), '1299/1000');
});
