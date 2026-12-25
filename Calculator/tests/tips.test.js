'use strict';
// Подсказки: описание есть у каждой клавиши на обоих языках, а математика в них проверена ядром.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { i18n } = Calc;
const { keys, tips, sections, graphsKeys } = Calc.ui;
const { parse, print, numeric } = Calc.core;

const all = Object.values(keys.pages).flatMap((p) => p.rows.flat()).filter(Boolean).flatMap((k) => k.menu ? [k, ...k.menu] : [k]);
const each = (fn) => { for (const lang of i18n.langs) { i18n.use(lang); try { fn(lang); } finally { i18n.use('ru'); } } };

test('у каждой клавиши, вкладки и действия есть название и описание', () => each((lang) => {
  const states = [{}, { angle: 'deg' }, { upper: true }];
  const own = [...graphsKeys.pages.main.rows.flat(), ...graphsKeys.full.rows.flat()].flatMap((k) => k.menu ?? [k]); // раскладка «Графиков»
  assert.ok(own.every(Boolean));
  for (const k of [...all, ...keys.tabs, ...keys.toggles, ...keys.panel, ...own, ...graphsKeys.panel]) for (const state of states) {
    const tip = tips.key(k, state), name = `${lang} ${k.id}`;
    for (const text of [tip.title, tip.text, k.label]) {
      assert.ok(text, name);
      assert.doesNotMatch(text, /^(keys|tabs|chrome)\.|[{}]|undefined/, name);
    }
    assert.ok(tip.title.length <= 40, `${name}: длинное название`);
    assert.ok(tip.text.length <= 130, `${name}: длинное описание`);
    assert.match(tip.text, /[.…]$/, name);
    for (const { rows, label } of tip.lines) { Calc.ui.layout(rows, { mode: 'alt' }); assert.ok(label && !/undefined/.test(label), name); }
  }
  for (const { id } of sections) assert.ok(!tips.of(`chrome.${id}`).title.startsWith('chrome.'));
  for (const word of ['menu', 'settings', 'clear']) assert.ok(!tips.of(`chrome.${word}`).title.startsWith('chrome.'));
}));

test('серая клавиша говорит, что ещё не готова, клавиша с меню — что есть варианты', () => each(() => {
  let grey = 0;
  for (const k of all) {
    const tip = tips.key(k);
    assert.equal(tip.off, k.off ? i18n.t('tip.off') : '', k.id);
    assert.equal(tip.more, k.menu ? i18n.t('tip.more') : '', k.id);
    if (k.off) grey++;
  }
  assert.ok(grey > 20);
  const i = keys.pages.letters.rows.flat().find((k) => k.upper === 'I');
  assert.equal(tips.key(i, { upper: true }).off, ''); // заглавная I обычная буква
}));

test('подсказка из плана: арксинус', () => {
  const tip = tips.key(all.find((k) => k.id === 'arcsin'));
  assert.deepEqual([tip.title, tip.text, tip.lines[0].label], ['Арксинус', 'Угол, синус которого равен числу.', 'arcsin(1/2) = π/6']);
  assert.equal(tips.key(all.find((k) => k.id === 'arcsin'), { angle: 'deg' }).lines[0].label, 'arcsin(1/2) = 30°');
  assert.equal(tips.key(all.find((k) => k.id === ',')).lines[0].label, '0,5+0,25 = 0,75');
});

test('примеры верны: их считает ядро, в радианах и в градусах', () => {
  const ids = new Set(all.map((k) => k.id));
  const near = (x, y) => Math.abs(x - y) < 1e-12 * Math.max(1, Math.abs(y));
  for (const [id, [from, rad, deg = rad]] of Object.entries(tips.EXAMPLES)) {
    assert.ok(ids.has(id), id);
    for (const [angle, want] of [['rad', rad], ['deg', deg]]) {
      const ast = parse(from), r = Calc.engine.solve(ast, { angle });
      if (ast.t === 'rel') { assert.equal(r.main.map(print).join(), print(parse(want)), `${id} ${angle}`); continue; }
      assert.equal(r.kind, 'value', id);
      if (['diff', 'int', 'lim'].includes(ast.t)) { assert.equal(print(r.main[0]), print(parse(want)), `${id} ${angle}`); continue; } // сами ответы проверяет calculus.test.js
      const right = numeric.value(parse(want), {}, { angle });
      assert.ok(near(numeric.value(r.main[0], {}, { angle }), right), `${id} ${angle}: ${print(r.main[0])}`);
      assert.ok(near(numeric.value(ast, {}, { angle }), right), `${id} ${angle}`);
    }
  }
});

test('определения верны при любом x', () => {
  for (const [id, text] of Object.entries(tips.DEFINITIONS)) {
    const { l, r } = parse(text);
    let n = 0;
    for (const angle of ['rad', 'deg']) for (const x of [-7.3, -2.4, -1.1, -0.6, -0.2, 0.3, 0.7, 1.2, 2.9, 5.5]) {
      const [a, b] = [l, r].map((side) => numeric.value(side, { x }, { angle }));
      assert.equal(typeof a === 'number', typeof b === 'number', `${id} ${angle} x = ${x}`);
      if (typeof a !== 'number') continue;
      assert.ok(Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(a)), `${id} ${angle} x = ${x}: ${a} и ${b}`);
      n++;
    }
    assert.ok(n >= 8, `${id}: ${n}`);
  }
});

test('числа в описаниях: их тоже считает ядро', () => {
  const facts = [
    ['%', '200+10%', '200,1', '200.1'], ['A', '5!/3!', '20', '20'], ['P', '5!/3!', '20', '20'], ['P', '5!', '120', '120'], ['C', '5!/(2!*3!)', '10', '10'], ['det', '1*4-2*3', '−2', '−2'],
    ['sum', '1+2+3+4+5+6+7+8+9+10', '55', '55'], ['deg-m', "30°30'/1°", '30,5°', '30.5°'], ['deg-s', "30°15'36\"/1°", '30,26°', '30.26°'],
  ];
  for (const [id, text, inRu, inEn] of facts) {
    const want = Number(inEn.replace('−', '-').replace('°', ''));
    assert.ok(Math.abs(numeric.value(parse(text)) - want) < 1e-12, `${id}: ${text}`);
    for (const [lang, part] of [['ru', inRu], ['en', inEn]]) assert.ok(i18n.words[lang].keys[id][1].includes(part), `${lang} ${id}`);
  }
  for (const [id, v] of [['π', Math.PI], ['e', Math.E]]) for (const lang of i18n.langs) assert.ok(i18n.words[lang].keys[id][1].replaceAll(',', '.').includes(v.toFixed(5)), id);
  for (const [id, degrees] of [['π/2', 90], ['π/3', 60], ['π/4', 45], ['π/6', 30], ['2π', 360]]) {
    const run = all.find((k) => k.id === id).run.replace('2pi', '2*pi');
    assert.ok(Math.abs(numeric.value(parse(run)) - degrees * Math.PI / 180) < 1e-12);
    for (const lang of i18n.langs) assert.ok(i18n.words[lang].keys[id][1].includes(`${degrees}°`), id);
  }
});
