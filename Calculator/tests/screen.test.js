'use strict';
// Экран без DOM: сколько групп клавиш рядом, разделы в адресе, «назад» с панелями и меню, цвета «Истина» и «Ложь».
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Calc = require('./load.js');
const { groups, keys, route, sections, sectionOf, addressOf, icons, settings } = Calc.ui;

// ---- Группы клавиш ----

test('сколько групп помещается', () => {
  // ширина клавиатуры = экран минус меню сбоку: 212, 84 или 56 px (app.css)
  for (const [width, want, about] of [
    [320, 1, '320×568'], [360, 1, '360×780'], [480, 1, '480×780'], [740 - 56, 2, '740×360'], [640 - 56, 2, '640×360'], [568 - 56, 1, '568×320'],
    [768, 2, '768×1024'], [1024 - 84, 3, '1024×600'], [1366 - 84, 4, '1366×768'], [1920 - 212, 4, '1920×1080'], [3840 - 212, 4, '3840×2160'],
  ]) assert.equal(groups.fit(width), want, about);
  for (let w = 200, before = 1; w < 3000; w++) { // шире — не меньше групп
    const now = groups.fit(w);
    assert.ok(now >= before, String(w));
    before = now;
  }
});

test('клавиши не уже 44 px, когда групп несколько', () => {
  for (let w = 300; w < 2600; w += 7) {
    const count = groups.fit(w);
    if (count > 1) assert.ok((w - groups.GUTTER * (count - 1)) / groups.unitsOf(count) >= 44, String(w));
  }
});

test('состав групп: цифры всегда на месте, видно всё или есть вкладка', () => {
  assert.deepEqual(groups.ORDER, keys.tabs.map((t) => t.id));
  for (const count of [1, 2, 3, 4]) {
    for (const page of [...groups.ORDER, 'letters']) {
      for (const slot of groups.ORDER) {
        const { columns, tabs, tab, letters } = groups.plan(count, { page, slot }), ids = columns.map((c) => c.id), name = `${count} ${page} ${slot}`;
        assert.equal(columns.length, count, name);
        assert.equal(new Set(ids).size, count, name);
        assert.ok(ids.includes(page), name); // выбранное видно всегда
        assert.equal(letters, page === 'letters');
        if (count > 1) assert.equal(ids[0], 'main', name);
        if (count > 1) assert.equal(columns.reduce((n, c) => n + c.units, 0), groups.unitsOf(count), name); // ширина не прыгает
        if (!letters) for (const id of groups.ORDER) assert.ok(ids.includes(id) || tabs.includes(id), `${name}: до ${id} не добраться`);
        assert.equal(tab, letters || count === 4 ? null : ids.at(-1), name);
      }
    }
  }
  const ids = (count, page, slot) => groups.plan(count, { page, slot }).columns.map((c) => c.id).join(' ');
  assert.equal(ids(4, 'main'), 'main functions trig calculus');
  assert.equal(ids(4, 'letters', 'main'), 'main functions letters calculus');
  assert.equal(ids(3, 'main'), 'main functions trig');
  assert.equal(ids(3, 'calculus'), 'main functions calculus');
  assert.equal(ids(3, 'letters', 'calculus'), 'main functions letters');
  assert.equal(ids(2, 'main'), 'main functions');
  assert.equal(ids(2, 'trig'), 'main trig');
});

test('поворот телефона туда и обратно не теряет вкладку', () => {
  for (const page of [...groups.ORDER, 'letters']) assert.equal(groups.plan(1, { page, slot: 'trig' }).columns[0].id, page);
});

test('буквы рядом с другими группами: четыре полных ряда', () => {
  const { rows, wide } = keys.pages.letters;
  let used = 0, lines = 1;
  for (const k of rows.flat()) {
    const n = wide.span(k);
    if (used + n > wide.columns) { assert.equal(used, wide.columns); lines++; used = 0; }
    used += n;
  }
  assert.equal(used, wide.columns);
  assert.equal(lines, keys.pages.main.rows.length);
});

// ---- Разделы ----

test('раздел в адресе', () => {
  assert.deepEqual(sections.map((s) => s.id), ['calculator', 'prices', 'converter', 'currency']);
  assert.deepEqual(sections.map((s) => s.title), ['Калькулятор', 'Сравнение цен', 'Конвертер', 'Валюты']);
  for (const { id, title } of sections) {
    assert.equal(sectionOf(addressOf(id)), id);
    assert.ok(title);
    assert.match(icons.sign(id), /^<svg.*<\/svg>$/);
    assert.doesNotMatch(icons.sign(id), /undefined|NaN/);
  }
  for (const other of ['', '#', undefined, null, '#nothing', '#__proto__', '#constructor', '#%', '#prices/1']) assert.equal(sectionOf(other), 'calculator', String(other));
  assert.equal(sectionOf('#PRICES'), 'prices');
});

// Поддельная история браузера: back() и forward() срабатывают не сразу, как в настоящем
function browser(hash = '', state = null, { upright = true, denied = false } = {}) {
  const list = [{ hash, state }], queue = [];
  let at = 0, nav = null;
  const location = { pathname: '/Calculator.html', search: '', get hash() { return list[at].hash; } };
  const entry = (s, url) => { if (denied) throw new Error('SecurityError'); return { state: s, hash: url.includes('#') ? url.slice(url.indexOf('#')) : '' }; };
  const history = {
    get state() { return list[at].state; },
    pushState(s, _, url) { const e = entry(s, url); list.splice(++at, Infinity, e); },
    replaceState(s, _, url) { list[at] = entry(s, url); },
    back() { queue.push(-1); },
  };
  const turn = (d) => { if (list[at + d]) { at += d; nav.popped(); } };
  const shown = [];
  const w = {
    list, shown, upright, history,
    flush() { while (queue.length) turn(queue.shift()); },
    back() { w.flush(); turn(-1); }, forward() { w.flush(); turn(1); },
    get view() { return `${nav.now.section}${nav.now.overlay ? '+' + nav.now.overlay : ''}`; },
    get entry() { return `${sectionOf(list[at].hash)}${list[at].state?.calculatorSheet ? '+' + list[at].state.calculatorSheet : ''}`; },
    reload() { w.flush(); w.nav = nav = make(); nav.start(); },
  };
  const make = () => route({ history, location, allowed: (name) => ['history', 'settings'].includes(name) || (name === 'menu' && w.upright), show: (now) => shown.push(now) });
  w.reload();
  return w;
}
const same = (w, view) => { w.flush(); assert.equal(w.view, view); assert.equal(w.entry, view); };

test('разделы и «назад»', () => {
  const w = browser();
  same(w, 'calculator');
  w.nav.go('prices'); same(w, 'prices');
  w.nav.go('currency'); same(w, 'currency');
  w.nav.go('currency'); // тот же раздел: ни записи, ни перерисовки
  assert.equal(w.list.length, 3);
  assert.equal(w.shown.length, 3);
  w.back(); same(w, 'prices');
  w.back(); same(w, 'calculator');
  w.forward(); same(w, 'prices');
  w.reload(); same(w, 'prices');
  w.nav.go('calculator'); same(w, 'calculator');
  assert.equal(w.list.at(-1).hash, ''); // у калькулятора адрес без #
  same(browser('#converter'), 'converter');
});

test('панель: открыть, закрыть, «назад», «вперёд», перезагрузка', () => {
  const w = browser('#prices');
  w.nav.open('settings'); same(w, 'prices+settings');
  w.nav.close(); same(w, 'prices');
  w.nav.open('settings'); w.back(); same(w, 'prices');
  w.forward(); same(w, 'prices+settings');
  w.reload(); same(w, 'prices+settings');
  w.nav.close(); same(w, 'prices');
  assert.equal(w.list.length, 2);
});

test('переход из выехавшего меню: «назад» ведёт в прежний раздел, а не в меню', () => {
  const w = browser();
  w.nav.open('menu'); same(w, 'calculator+menu');
  w.nav.go('prices'); same(w, 'prices');
  assert.equal(w.list.length, 2);
  w.nav.open('menu'); w.nav.go('prices'); same(w, 'prices'); // выбрали тот же: меню просто закрылось
  w.back(); same(w, 'calculator');
});

test('нажатия быстрее, чем браузер успел вернуться', () => {
  const w = browser();
  w.nav.open('history'); w.nav.close(); w.nav.open('settings'); same(w, 'calculator+settings');
  w.nav.close(); w.nav.go('prices'); assert.equal(w.view, 'prices'); same(w, 'prices');
  w.nav.open('menu'); w.nav.close(); w.nav.open('menu'); w.nav.go('currency'); same(w, 'currency');
  w.nav.open('menu'); w.nav.close(); w.nav.go('converter'); w.nav.open('settings'); same(w, 'converter+settings');
  w.back(); same(w, 'converter');
  w.back(); same(w, 'currency');
});

test('горизонтальный экран: меню не выезжает, запись о нём пропускается', () => {
  const w = browser();
  w.nav.open('menu');
  w.upright = false; // повернули, app.js закрывает меню
  w.nav.close(); same(w, 'calculator');
  w.nav.open('menu'); same(w, 'calculator');
  w.forward();
  assert.equal(w.view, 'calculator');
  w.nav.go('prices'); same(w, 'prices');
});

test('чужое и испорченное состояние, запрет на запись истории', () => {
  for (const state of [{ calculatorSheet: 5 }, { calculatorSheet: 'constructor' }, { calculatorSheet: {} }, 'x', 7]) assert.equal(browser('#prices', state).view, 'prices');
  const w = browser('', null, { denied: true });
  w.nav.open('settings'); assert.equal(w.view, 'calculator+settings');
  w.nav.close(); assert.equal(w.view, 'calculator');
  w.nav.go('prices'); assert.equal(w.view, 'prices');
});

test('случайные нажатия: видно всегда то, что в записи браузера', () => {
  const random = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let seed = 1; seed <= 300; seed++) {
    const next = random(seed), pick = (list) => list[Math.floor(next() * list.length)], w = browser(), did = [];
    for (let i = 0; i < 30; i++) {
      const [name, what] = pick([['go', pick(sections).id], ['open', pick(['menu', 'history', 'settings'])], ['close'], ['back'], ['forward'], ['reload'], ['flush']]);
      did.push(`${name} ${what || ''}`);
      if (w.nav[name]) w.nav[name](what); else w[name]();
      if (!w.nav[name]) assert.equal(w.entry, w.view, `зерно ${seed}: ${did.join(', ')}`);
    }
    w.flush();
    assert.equal(w.entry, w.view, `зерно ${seed}: ${did.join(', ')}`);
  }
});

// ---- Цвета ----

test('«Истина» и «Ложь»: контраст с фоном не ниже 4,5 в обеих темах', () => {
  const css = fs.readFileSync(path.join(__dirname, '../css/theme.css'), 'utf8');
  const dark = css.split('[data-theme="dark"] {')[1].split('}')[0], light = css.split('[data-theme="light"] {')[1].split('}')[0];
  for (const [theme, part] of Object.entries({ light, dark })) {
    const color = (name) => new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(part)[1];
    for (const name of ['yes', 'no']) for (const back of ['page', 'key-pressed']) assert.ok(settings.contrast(color(name), color(back)) >= 4.5, `${theme} ${name} на ${back}`);
  }
});
