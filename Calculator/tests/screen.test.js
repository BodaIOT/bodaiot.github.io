'use strict';
// Экран без DOM: сколько групп клавиш рядом, разделы в адресе, «назад» с панелями и меню, цвета «Истина» и «Ложь».
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Calc = require('./load.js');
const { groups, keys, route, sections, sectionOf, addressOf, icons, settings } = Calc.ui;

// ---- Группы клавиш ----

const { START, ORDER, TABS, EXTRAS, UNITS, GUTTER, NARROWEST } = groups;
const STATES = ['main', ...TABS].flatMap((page) => TABS.flatMap((slot) => [null, ...EXTRAS].map((extra) => ({ page, slot, extra }))));
const shownAt = (width, state) => groups.plan(width, { ...START, ...state }).columns.map((c) => c.id).join(' ');
const keyWidth = (width, { columns, units }) => (width - GUTTER * (columns.length - 1)) / units;

test('что видно на разных экранах', () => {
  // ширина клавиатуры = экран минус меню сбоку: 212, 84 или 56 px (app.css)
  for (const [width, about, plain, calculus, letters] of [
    [320, '320×568', 'main', 'calculus', 'letters'], [360, '360×780', 'main', 'calculus', 'letters'], [480, '480×780', 'main', 'calculus', 'letters'],
    [568 - 56, '568×320', 'main', 'calculus', 'letters'],
    [640 - 56, '640×360', 'main functions', 'main calculus', 'main letters'], [740 - 56, '740×360', 'main functions', 'main calculus', 'main letters'],
    [768, '768×1024', 'full functions', 'full calculus', 'full letters'],
    [1024 - 84, '1024×600', 'full functions', 'main functions calculus', 'main functions letters'],
    [1366 - 84, '1366×768', 'full functions trig', 'full functions trig calculus', 'main functions trig letters'],
    [1920 - 212, '1920×1080', 'full functions trig', 'full functions trig calculus', 'full functions trig letters'],
  ]) {
    assert.equal(shownAt(width), plain, about);
    assert.equal(shownAt(width, { extra: 'calculus' }), calculus, about);
    assert.equal(shownAt(width, { extra: 'letters' }), letters, about);
  }
  assert.equal(shownAt(684, { slot: 'trig' }), 'main trig');
  assert.equal(shownAt(940, { slot: 'trig', extra: 'letters' }), 'main trig letters');
});

test('при любой ширине: клавиши не уже 44 px, выбранное видно, до остального одно нажатие', () => {
  for (const id of [...ORDER]) assert.equal(UNITS[id], id === 'letters' ? 7 : keys.pages[id].columns, id);
  assert.equal(UNITS.full, keys.full.columns);
  assert.deepEqual(ORDER, keys.tabs.map((t) => t.id));
  assert.deepEqual(EXTRAS, keys.toggles.map((t) => t.id));
  for (let width = 280; width < 2600; width += 3) for (const state of STATES) {
    const plan = groups.plan(width, state), ids = plan.columns.map((c) => c.id), name = `${width} ${JSON.stringify(state)}: ${ids}`;
    assert.equal(new Set(ids).size, ids.length, name);
    assert.equal(plan.units, plan.columns.reduce((n, c) => n + c.units, 0), name);
    if (!plan.single) {
      assert.ok(keyWidth(width, plan) >= NARROWEST, name);
      assert.ok(ids[0] === 'full' || ids[0] === 'main', name); // цифры всегда под рукой
      assert.ok(!plan.tabs.length || (plan.tabsAt > 0 && plan.tabsAt < ids.length), name);
      assert.ok(plan.tab === null || ids[plan.tabsAt] === plan.tab, name);
    }
    if (state.extra) assert.ok(ids.includes(state.extra), name);
    for (const id of ORDER) {
      if (ids.includes(id) || (id === 'main' && ids.includes('full'))) continue;
      const next = groups.choose(state, id, plan);
      assert.ok(plan.tabs.includes(id) || EXTRAS.includes(id), `${name}: нет кнопки для ${id}`);
      assert.ok(groups.plan(width, next).columns.some((c) => c.id === id), `${name}: ${id} не открылась`);
    }
  }
});

test('дополнительный столбец: открыть, переключить, спрятать; остальное не меняется', () => {
  for (const width of [684, 768, 940, 1282, 1708]) for (const slot of TABS) {
    const press = (state, id) => groups.choose(state, id, groups.plan(width, state)), start = { ...START, slot };
    const one = press(start, 'calculus'), two = press(one, 'letters');
    assert.deepEqual([one.extra, two.extra], ['calculus', 'letters']);
    assert.deepEqual(press(two, 'letters'), start);
  }
  const at = (width, state, id) => groups.choose({ ...START, ...state }, id, groups.plan(width, { ...START, ...state })).extra;
  assert.equal(at(684, { extra: 'letters' }, 'trig'), null, 'столбец стоял на месте тригонометрии');
  assert.equal(at(940, { extra: 'letters' }, 'trig'), 'letters', 'места хватает обоим');
  assert.equal(at(360, { extra: 'letters' }, 'letters'), 'letters', 'на телефоне это вкладка, она не выключается');
  assert.equal(at(360, { extra: 'letters' }, 'main'), null);
});

test('поворот и изменение размера не теряют вкладку и столбец', () => {
  for (const id of ORDER) {
    const state = groups.choose(START, id, groups.plan(360, START));
    assert.equal(groups.plan(360, state).tab, id);
    assert.ok(id === 'main' || shownAt(684, state).includes(id), id); // повернули: выбранное на виду
  }
  const wide = groups.choose(START, 'letters', groups.plan(1282, START));
  assert.equal(groups.plan(360, wide).tab, 'letters');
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
  assert.deepEqual(sections.map((s) => s.id), ['calculator', 'graphs', 'prices', 'converter', 'currency', 'screens']);
  assert.deepEqual(sections.map((s) => s.title), ['Калькулятор', 'Графики', 'Сравнение цен', 'Конвертер', 'Валюты', 'Экраны']);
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
