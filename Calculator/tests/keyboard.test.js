'use strict';
// Клавиатура: раскладки совпадают с docs/UI.md, каждая клавиша вставляет своё; физические клавиши.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Calc = require('./load.js');
const { keys, icons, physical } = Calc.ui;
const { print, parse } = Calc.core;
const { create, commands } = Calc.editor;

// Что должно быть на вкладках: команда клавиши, '#' у серой, '' у пустой, '@' у действия экрана.
const ANALYSIS = [['lim', 'diff', 'int'], ['lim+', 'diff-v', 'int-v'], ['lim-', 'diff-n', 'int-ab'], ['∞']];
const analysis = (row, i) => (keys.CALCULUS ? ANALYSIS[row][i] : '#');
const EXPECTED = {
  main: [['paren', '>', '7', '8', '9', '÷'], ['frac', 'sqrt', '4', '5', '6', '*'], ['sq', 'x', '1', '2', '3', '-'], ['π', '%', '0', '.', '=', '+']],
  functions: [['abs', '#', 'log10', '#', '#', '#'], ['sub', '#', 'log2', '#', 'z', '!'], ['e', '#', 'log', '#', '#', '#'], ['exp', '#', 'ln', '#', 'sign', '#']],
  trig: [['@angle', 'sin', 'cos', 'tan', 'cot', 'sec', 'csc'], ['deg', 'arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc'],
    ['deg-m', 'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch'], ['deg-s', 'arsinh', 'arcosh', 'artanh', 'arcoth', 'arsech', 'arcsch']],
  calculus: [
    [analysis(0, 0), analysis(0, 1), analysis(0, 2), '#', '#'], [analysis(1, 0), analysis(1, 1), analysis(1, 2), '#', '#'],
    [analysis(2, 0), analysis(2, 1), analysis(2, 2), '#', ''], [analysis(3, 0), '', '#', '#', '']],
};
const MENUS = {
  paren: ['paren', '(', ')'], '>': ['>', '<', '≥', '≤'], frac: ['frac', 'mixed'], sqrt: ['sqrt', 'cbrt', 'root'], sq: ['sq', 'cube', 'pow'],
  x: ['x', 'y', 'z', 'a', 'b', 'n', 'm'], π: ['π', 'pi/2', 'pi/3', 'pi/4', 'pi/6', '2pi'],
};
const all = Object.values(keys.pages).flatMap((p) => p.rows.flat()).filter(Boolean);
const everything = [...all.flatMap((k) => (k.menu ? k.menu : [k])), ...keys.panel];

test('раскладки: состав, порядок и серые клавиши как в UI.md', () => {
  const sign = (k) => (!k ? '' : k.off ? '#' : k.action ? '@' + k.action : k.run);
  for (const [id, rows] of Object.entries(EXPECTED)) {
    const page = keys.pages[id];
    assert.deepEqual(page.rows.map((r) => r.map(sign)), rows, id);
    for (const row of page.rows) assert.equal(row.length, page.columns, id);
  }
  assert.deepEqual(all.filter((k) => k.digit).map((k) => k.run).sort(), [...'0123456789']);
  assert.deepEqual(keys.tabs.map((t) => t.id), ['main', 'functions', 'trig', 'calculus', 'letters']);
  assert.deepEqual(keys.toggles.map((t) => t.id), ['calculus', 'letters']);
  assert.deepEqual(keys.panel.map((k) => k.id), ['history', 'left', 'right', 'enter', 'backspace', 'wipe']);
  assert.equal(keys.panel.length, keys.pages.main.columns, 'каждая кнопка над своей колонкой');
  assert.deepEqual(keys.panel.filter((k) => k.repeat).map((k) => k.id), ['left', 'right', 'backspace']);
});

test('основные действия на широком экране: 9×4, редкое в меню, ни одно действие не потеряно', () => {
  assert.deepEqual(keys.full.rows.map((r) => r.map((k) => k?.run ?? '')), [
    ['paren', '(', ')', '>', '<', '7', '8', '9', '÷'],
    ['sq', 'cube', 'pow', '≥', '≤', '4', '5', '6', '*'],
    ['frac', 'mixed', 'x', 'y', 'z', '1', '2', '3', '-'],
    ['sqrt', 'π', '%', '', '', '0', '.', '=', '+'],
  ]);
  for (const row of keys.full.rows) assert.equal(row.length, keys.full.columns);
  const shown = keys.full.rows.flat().filter(Boolean), runs = (list) => [...new Set(list.flatMap((k) => k.menu ?? [k]).map((k) => k.run))].sort();
  assert.deepEqual(Object.fromEntries(shown.filter((k) => k.menu).map((k) => [k.run, k.menu.map((m) => m.run)])), {
    x: ['x', 'a', 'b', 'n', 'm'], y: ['y', 'a', 'b', 'n', 'm'], z: ['z', 'a', 'b', 'n', 'm'], sqrt: MENUS.sqrt, π: MENUS.π,
  });
  assert.deepEqual(runs(shown), runs(keys.pages.main.rows.flat()));
  for (const k of shown) assert.ok(!k.off && k.label, k.id);
});

test('серые клавиши: ровно то, что не считаем, и отложенный анализ', () => {
  const ui = fs.readFileSync(path.join(__dirname, '../docs/UI.md'), 'utf8');
  const count = (title) => { // курсив в таблицах UI.md это серая клавиша
    const part = ui.split(`### ${title}`)[1].split('\n###')[0];
    return part.split('\n').filter((l) => l.startsWith('|')).join('\n').match(/(?<!\*)\*[^*|]+\*(?!\*)/g)?.length || 0;
  };
  const grey = (id) => keys.pages[id].rows.flat().filter((k) => k?.off).length;
  assert.equal(grey('main'), count('1.'));
  assert.equal(grey('functions'), count('2.'));
  assert.equal(grey('trig'), count('3.'));
  assert.equal(grey('calculus'), count('4.') + (keys.CALCULUS ? 0 : ANALYSIS.flat().length));
});

test('меню долгого нажатия: состав, первый пункт это короткое нажатие', () => {
  const owners = all.filter((k) => k.menu);
  assert.deepEqual(Object.fromEntries(owners.map((k) => [k.run, k.menu.map((m) => m.run)])), MENUS);
  for (const k of owners) assert.equal(k.menu[0].run, k.run);
});

test('буквы: вся латиница с заглавными и греческие, i серая', () => {
  const page = keys.pages.letters.rows.flat();
  assert.equal(page.slice(0, 26).map((k) => k.upper.toLowerCase()).join(''), 'abcdefghijklmnopqrstuvwxyz');
  for (const k of page.slice(0, 26)) if (!k.off) assert.equal(k.run, k.upper.toLowerCase());
  assert.deepEqual(page.filter((k) => k.off).map((k) => k.upper), ['I']);
  assert.equal(page.slice(27).map((k) => k.run).join(''), 'αβγθλφ');
  for (const row of keys.pages.letters.rows) assert.equal(row.reduce((n, k) => n + keys.pages.letters.span(k), 0), keys.pages.letters.columns);
});

test('у каждой клавиши есть подпись, рисунок и существующая команда', () => {
  for (const k of everything) {
    assert.ok(k.label, k.id);
    if (!k.off && !k.action) assert.ok(commands.includes(k.run), `${k.id}: ${k.run}`);
    if (k.upper) assert.ok(commands.includes(k.upper), k.upper);
  }
  for (const k of keys.panel) assert.match(icons.sign(k.icon), /^<svg.*<\/svg>$/);
  for (const t of [...keys.tabs, ...keys.toggles]) { assert.ok(t.label); assert.match(icons.tab(t.id), /^<svg.*<\/svg>$/); assert.doesNotMatch(icons.tab(t.id), /undefined|NaN/); }
  // Рисунком сделано всё, что не слово и не знак: имя команды вроде deg-m на клавишу попасть не должно
  for (const k of all.flatMap((x) => x.menu || [x])) {
    assert.doesNotMatch(icons.key(k.icon), /NaN|undefined/, k.id);
    if (!icons.has(k.icon)) assert.match(k.icon, /^(@.|\d|%|rad|exp|ln|sign|(a(r|rc))?(sin|cos|tan|cot|sec|csc)h?)$/, k.icon);
  }
});

// Команда клавиши → что ещё набрать и какое выражение должно получиться.
const RESULTS = {
  paren: ['x', '5(x)'], '(': ['x )', '5(x)'], ')': ['home ( x', 'x'], '>': ['1', '5>1'], '<': ['1', '5<1'], '≥': ['1', '5>=1'], '≤': ['1', '5<=1'],
  '÷': ['2', '5÷2'], '*': ['2', '5*2'], '-': ['2', '5-2'], '+': ['2', '5+2'], '=': ['x', '5=x'], '.': ['2', '5.2'], '%': ['', '5%'], '!': ['', '5!'],
  frac: ['2', '5/2'], mixed: ['1 right 2', '5 1/2'], sqrt: ['x', '5sqrt(x)'], cbrt: ['x', '5root(3,x)'], root: ['4 right x', '5root(4,x)'],
  sq: ['', '5^2'], cube: ['', '5^3'], pow: ['x', '5^x'], 'π': ['', '5pi'], 'pi/2': ['', '5(pi/2)'], 'pi/3': ['', '5(pi/3)'], 'pi/4': ['', '5(pi/4)'], 'pi/6': ['', '5(pi/6)'], '2pi': ['', '5*2pi'],
  abs: ['x', '5abs(x)'], log10: ['x', '5log(10,x)'], log2: ['x', '5log(2,x)'], log: ['3 right x', '5log(3,x)'],
  deg: ['', '5°'], 'deg-m': ['3', "5°3'"], 'deg-s': ['3 right 4', '5°3\'4"'], e: ['', '5e'], sub: ['x right 1', 'x_1', ''],
  '∞': ['', '5inf'], lim: ['x right 0 right x', '5lim(x,x,0)'], 'lim+': ['x right 0 right x', '5lim(x,x,0,+)'], 'lim-': ['x right 0 right x', '5lim(x,x,0,-)'],
  diff: ['x', '5diff(x,x)'], 'diff-v': ['t right t', '5diff(t,t)'], 'diff-n': ['x right 2 right x', '5diff(x,x,2)'],
  int: ['x', '5int(x,x)'], 'int-v': ['t right t', '5int(t,t)'], 'int-ab': ['0 right 1 right t right t', '5int(t,t,0,1)'],
};
test('каждая рабочая клавиша и каждый пункт меню вставляют своё', () => {
  const tried = new Set();
  for (const k of everything) {
    if (k.off || k.action || keys.panel.includes(k)) continue;
    for (const run of [k.run, k.upper].filter(Boolean)) {
      const word = /^[a-zA-Zαβγθλφ]$/.test(run) || /^\d$/.test(run);
      const [more, text, before = '5'] = Object.hasOwn(RESULTS, run) ? RESULTS[run]
        : word ? ['', /\d/.test(run) ? '5' + run : '5*' + run] : ['x', `5${run}(x)`];
      const ed = create();
      const start = run === ')' ? '' : before;
      for (const c of [...start, run, ...more.split(' ').filter(Boolean)]) ed.run(c);
      assert.ok(ed.toAst(), `${run}: не прочитано`);
      assert.equal(print(ed.toAst()), print(parse(text)), run);
      tried.add(run);
    }
  }
  assert.ok(tried.size > 110, String(tried.size));
});

test('на клавиатуре есть всё, что умеет редактор', () => {
  const available = new Set(everything.flatMap((k) => [k.off ? null : k.run, k.upper]));
  const elsewhere = ['up', 'down', 'home', 'end', 'delete', 'clear']; // физическая клавиатура и крестик в поле ввода
  const waiting = keys.CALCULUS ? [] : ANALYSIS.flat();
  assert.deepEqual(commands.filter((c) => !available.has(c) && !elsewhere.includes(c) && !waiting.includes(c)), []);
});

test('физическая клавиатура: знаки, стрелки, русская раскладка, сочетания', () => {
  const press = (key, more) => physical({ key, code: '', ...more });
  for (const c of '0123456789+-*/^()=<>!%,.|xYe') assert.deepEqual(press(c), { type: c }, c);
  const runs = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Home: 'home', End: 'end', Backspace: 'backspace', Delete: 'delete', Enter: 'enter' };
  for (const [key, run] of Object.entries(runs)) assert.deepEqual(press(key), { run });
  assert.deepEqual(press('Escape'), { escape: true });
  assert.deepEqual(press('ч', { code: 'KeyX' }), { type: 'x' });
  assert.deepEqual(press('Ч', { code: 'KeyX', shiftKey: true }), { type: 'X' });
  assert.deepEqual(press('б', { code: 'Comma' }), { type: ',' });
  assert.deepEqual(press('ю', { code: 'Period' }), { type: '.' });
  assert.deepEqual(press('Б', { code: 'Comma', shiftKey: true }), { type: '<' });
  assert.deepEqual(press('Ю', { code: 'Period', shiftKey: true }), { type: '>' });
  assert.deepEqual(press(':', { code: 'Digit6', shiftKey: true }), { type: '^' });
  assert.equal(press('ж', { code: 'Semicolon' }), null);
  for (const more of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }]) assert.equal(press('c', more), null);
  assert.equal(press('ArrowLeft', { ctrlKey: true }), null);
  assert.deepEqual(press('|', { ctrlKey: true, altKey: true, getModifierState: (k) => k === 'AltGraph' }), { type: '|' });
  for (const key of ['Tab', 'F5', 'Shift', 'Dead', 'CapsLock', ' ', 'Unidentified']) assert.equal(press(key), null, key);
});

test('sin и корень набираются русскими буквами на тех же клавишах', () => {
  const ed = create();
  const type = (chars, codes) => [...chars].forEach((key, i) => ed.type(physical({ key, code: codes[i] }).type));
  type('ышт', ['KeyS', 'KeyI', 'KeyN']);
  ed.type('x');
  assert.equal(print(ed.toAst()), 'sin(x)');
});
