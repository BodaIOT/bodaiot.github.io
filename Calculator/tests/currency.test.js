'use strict';
// Раздел «Валюты» без сети: разбор сохранённых ответов, пересчёт, поиск, загрузка с поддельными fetch и часами.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Calc = require('./load.js');
const { currency, number } = Calc.tools;
const { read, format, fraction, order } = number;

const file = (name) => fs.readFileSync(path.join(__dirname, 'cases', name), 'utf8');
const XML = file('rates.xml'), JSON_TEXT = file('rates.json');
const plain = (s) => String(s).replaceAll('\u00a0', ' ');
const data = currency.parse(XML);
const money = (v, from, to) => plain(format(currency.convert(data, from, to, read(v)), { pad: true }));

test('разбор: XML и JSON дают одно и то же', () => {
  assert.equal(data.date, '2026-12-26');
  assert.equal(data.list.length, 54);
  assert.deepEqual(currency.entry(data, 'USD'), { code: 'USD', name: 'Доллар США', nominal: '1', value: '81,9040' });
  const json = currency.parse(JSON_TEXT);
  assert.equal(json.date, data.date);
  assert.deepEqual(json.list.map((e) => [e.code, e.name, e.nominal]), data.list.map((e) => [e.code, e.name, e.nominal]));
  for (const { code } of data.list) assert.equal(order(currency.rateOf(json, code), currency.rateOf(data, code)), 0, code);
});

test('пересчёт: номиналы 1, 100, 1000, 10 000 и 1 000 000', () => {
  for (const [v, from, to, want] of [
    ['100', 'USD', 'RUB', '8 190,40'], ['1', 'USD', 'RUB', '81,90'], ['100', 'JPY', 'RUB', '50,59'], ['1000', 'KRW', 'RUB', '61,20'], ['10000', 'VND', 'RUB', '31,87'], ['1000000', 'IRR', 'RUB', '40,10'], ['1', 'VND', 'RUB', '0,00319'],
    ['8190,4', 'RUB', 'USD', '100'], ['0', 'USD', 'RUB', '0'], ['1', 'RUB', 'RUB', '1'], ['100', 'EUR', 'USD', '106,95'],
  ]) assert.equal(money(v, from, to), want, `${v} ${from} → ${to}`);
  const same = (code, n, d) => assert.equal(order(currency.rateOf(data, code), fraction(n, d)), 0, code);
  same('USD', 819040n, 10000n);
  same('KZT', 178351n, 1000000n);
  same('VND', 318680n, 100000000n);
  same('IRR', 400978n, 10000000000n);
  assert.equal(currency.rateOf(data, 'XXX'), undefined);
  for (const { code } of data.list) {
    const v = read('123,45');
    assert.equal(order(currency.convert(data, 'USD', code, currency.convert(data, code, 'USD', v)), v), 0, code);
  }
});

const valute = (code, value, nominal = '1', name = 'Имя') => `<Valute ID="R"><NumCode>1</NumCode><CharCode>${code}</CharCode><Nominal>${nominal}</Nominal><Name>${name}</Name><Value>${value}</Value></Valute>`;
const page = (body, date = '26.12.2026') => `<?xml version="1.0"?><ValCurs Date="${date}" name="x">${body}</ValCurs>`;
test('испорченный ответ', () => {
  const usd = valute('USD', '80,5');
  for (const bad of ['', undefined, null, '<html><body>Вход в сеть</body></html>', '{}', '{"Valute":{}}', '{"Date":"2026-12-26","Valute":null}', '{обрыв', '[]', XML.slice(0, 60), page(''), page(valute('EUR', '90')), page(usd, '99.99.2026'), page(usd, '31.02.2026'), usd,
    page(valute('USD', '0')), page(valute('USD', '-5')), page(valute('USD', 'N/A')), page(valute('USD', '80,5', '0')), page(valute('USD', '1e5')), page(usd) + ' '.repeat(400000)]) assert.equal(currency.parse(bad), null, String(bad).slice(0, 80));
  // Одна негодная валюта остальным не мешает, повтор и чужой RUB не берутся
  const some = currency.parse(page(usd + valute('EUR', 'x') + valute('usd', '1') + valute('JPY', '51.5', '100') + valute('USD', '1') + valute('RUB', '7') + valute('ABC', '1', '1', 'A &amp; &lt;b&gt;')));
  assert.deepEqual(some.list.map((e) => [e.code, e.value]), [['USD', '80,5'], ['JPY', '51,5'], ['ABC', '1']]);
  assert.equal(currency.nameOf(some, 'ABC'), 'A & <b>'); // строка; на экран попадает текстом
  assert.equal(currency.parse(XML.slice(0, XML.indexOf('<CharCode>EUR'))).list.at(-1).code, 'USD'); // ответ оборван
});

test('названия и поиск', () => {
  const all = currency.codes(data), find = (q) => currency.find(all, data, q);
  assert.deepEqual(all.slice(0, 5), ['RUB', 'USD', 'EUR', 'CNY', 'GBP']);
  assert.equal(all.length, 55);
  for (const code of all) assert.notEqual(currency.nameOf(data, code), code, `${code}: нужно название`);
  assert.equal(currency.nameOf(data, 'HUF'), 'Венгерский форинт');
  assert.equal(find('usd')[0], 'USD');
  assert.equal(find('USD ')[0], 'USD');
  assert.ok(find('доллар').includes('USD') && find('Доллар').includes('CAD') && !find('доллар').includes('EUR'));
  assert.deepEqual(find('доллар канад'), ['CAD']);
  assert.deepEqual(find('рубль'), ['RUB', 'BYN']);
  assert.deepEqual(find('казах'), ['KZT']);
  assert.deepEqual(find('форинтов'), ['HUF']); // слово из данных ЦБ
  assert.deepEqual(find('щщщ'), []);
  assert.deepEqual(find('  '), all);
  assert.deepEqual(find('.*('), []);
});

// ---- Загрузка ----
const MINUTE = 60000, START = 1800000000000;
function memory(first = {}) {
  const box = new Map(Object.entries(first).map(([k, v]) => [k, JSON.stringify(v)]));
  return { get: (k) => (box.has(k) ? JSON.parse(box.get(k)) : undefined), set: (k, v) => { box.set(k, JSON.stringify(v)); return true; }, fresh() {} };
}
const ok = (body) => async () => ({ ok: true, status: 200, text: async () => body });
function world({ answers, store = memory(), time = START, timeout = 1000 }) {
  const w = { time, asked: [], options: [], seen: [], store };
  w.rates = currency.rates({
    fetch: (url, options) => { w.asked.push(url); w.options.push(options); return answers[Math.min(w.asked.length, answers.length) - 1](url, options); },
    now: () => w.time, store, timeout, changed: () => w.seen.push(`${w.rates.state.data ? 'курсы' : 'пусто'}${w.rates.state.busy ? ' ждём' : ''}${w.rates.state.failed ? ' сбой' : ''}`),
  });
  return w;
}
const down = async () => { throw new TypeError('Failed to fetch'); };
const cache = (loaded) => memory({ rates: { ...data, loaded } });

test('первая загрузка, срок 180 минут, повторное открытие', async () => {
  const w = world({ answers: [ok(XML)] });
  await w.rates.open();
  assert.deepEqual(w.seen, ['пусто ждём', 'курсы']);
  assert.deepEqual(w.asked, [currency.URLS[0]]);
  assert.equal(w.options[0].credentials, 'omit');
  assert.equal(w.options[0].referrerPolicy, 'no-referrer');
  assert.ok(!('headers' in w.options[0]));
  assert.equal(w.store.get('rates').loaded, START);
  w.time += 180 * MINUTE - 1;
  await w.rates.open();
  assert.equal(w.asked.length, 1);
  w.time += 1;
  await w.rates.open();
  assert.equal(w.asked.length, 2);
  assert.equal(w.rates.state.loaded, w.time);
  await w.rates.refresh(); // по кнопке — всегда
  assert.equal(w.asked.length, 3);
  w.time -= 1000 * MINUTE; // часы перевели назад
  await w.rates.open();
  assert.equal(w.asked.length, 4);
});

test('старое сохранённое видно сразу, новое приходит в фоне', async () => {
  const w = world({ answers: [ok(XML.replace('81,9040', '90,0000'))], store: cache(START - 999 * MINUTE) });
  const wait = w.rates.open();
  assert.deepEqual(w.seen, ['курсы ждём']);
  assert.equal(currency.entry(w.rates.state.data, 'USD').value, '81,9040');
  await wait;
  assert.deepEqual(w.seen, ['курсы ждём', 'курсы']);
  assert.equal(currency.entry(w.rates.state.data, 'USD').value, '90,0000');
});

test('нет сети: последние сохранённые с предупреждением, без них ошибка, потом «Повторить»', async () => {
  const old = world({ answers: [down], store: cache(START - 999 * MINUTE) });
  await old.rates.open();
  assert.deepEqual(old.seen, ['курсы ждём', 'курсы сбой']);
  assert.equal(old.rates.state.loaded, START - 999 * MINUTE); // время загрузки прежнее
  assert.deepEqual(old.asked, currency.URLS);
  const none = world({ answers: [down, down, ok(XML)] });
  await none.rates.open();
  assert.deepEqual(none.seen, ['пусто ждём', 'пусто сбой']);
  await none.rates.refresh();
  assert.deepEqual(none.seen.slice(2), ['пусто ждём сбой', 'курсы']);
});

test('запасной адрес: сбой сервера, мусор, молчание', async () => {
  const silent = () => new Promise(() => {});
  const stuck = async () => ({ ok: true, status: 200, text: silent });
  for (const first of [down, async () => ({ ok: false, status: 503, text: async () => XML }), ok('<html>'), silent, stuck, () => { throw new Error('сразу'); }]) {
    const w = world({ answers: [first, ok(JSON_TEXT)], timeout: 20 });
    await w.rates.open();
    assert.deepEqual(w.asked, currency.URLS);
    assert.deepEqual(w.seen, ['пусто ждём', 'курсы']);
    if (first === silent) assert.equal(w.options[0].signal.aborted, true);
  }
});

test('ушли из раздела и вернулись во время загрузки: запрос один', async () => {
  let give;
  const w = world({ answers: [() => new Promise((resolve) => { give = resolve; })] });
  const first = w.rates.open(), second = w.rates.open(), third = w.rates.refresh();
  assert.equal(w.asked.length, 1);
  give(await ok(XML)());
  await Promise.all([first, second, third]);
  assert.equal(w.asked.length, 1);
  assert.ok(w.rates.state.data && !w.rates.state.busy);
});

test('две вкладки: берутся более поздние курсы', async () => {
  const store = memory(), w = world({ answers: [down], store });
  await w.rates.open();
  assert.ok(w.rates.state.failed);
  store.set('rates', { ...data, loaded: START });
  w.rates.reread();
  assert.deepEqual([!!w.rates.state.data, w.rates.state.failed, w.rates.state.loaded], [true, false, START]);
  store.set('rates', { ...data, loaded: START - 5 });
  w.rates.reread();
  assert.equal(w.rates.state.loaded, START);
  store.set('rates', { испорчено: 1 });
  w.rates.reread();
  assert.ok(w.rates.state.data);
});

test('испорченное сохранённое не мешает загрузке', async () => {
  for (const bad of [null, 5, 'x', [], {}, { ...data }, { ...data, loaded: 'вчера' }, { date: '2026-13-01', list: data.list, loaded: START }, { date: data.date, list: [{ code: 'USD' }, null], loaded: START }]) {
    const w = world({ answers: [ok(XML)], store: memory({ rates: bad }) });
    await w.rates.open();
    assert.deepEqual(w.seen, ['пусто ждём', 'курсы'], JSON.stringify(bad)?.slice(0, 60));
  }
});
