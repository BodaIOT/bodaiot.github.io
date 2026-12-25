'use strict';
// Неравенства: вид ответа на эталонах, запись промежутками, поля результата, честный отказ, режим deg, время.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { timed } = require('./time.js');
const { ast: A, parse, print, numeric } = Calc.core;
const { solve } = Calc.engine;
const { line } = require('./line.js');
const groups = require('./cases/inequalities.js');

const answer = (text, options) => line(solve(parse(text), options));
const sets = (text) => solve(parse(text)).sets.map((s) => `${s.left ? '[' : '('}${print(s.lo)}; ${print(s.hi)}${s.right ? ']' : ')'}`).join(' ∪ ');

for (const [name, rows] of Object.entries(groups)) {
  test(`эталоны неравенств: ${name}`, () => { for (const [text, want] of rows) assert.equal(answer(text), want, text); });
}

test('ответ эталона совпадает с неравенством в точках сетки', () => {
  for (const [text] of Object.values(groups).flat()) {
    const ast = parse(text), r = solve(ast), key = A.freeVars(ast);
    if (key.length !== 1 || r.kind === 'undefined') continue;
    for (let x = -12.0371; x < 12; x += 0.1931) {
      const inside = r.kind === 'identity' ? r.main.every((c) => numeric.holds(c, { x })) : r.main.some((c) => numeric.holds(c, { x }));
      assert.equal(inside, numeric.holds(ast, { x }), `${text}: x = ${x}`);
    }
  }
});

test('sets: ответ промежутками', () => {
  assert.equal(sets('x^2>4'), '(-inf; -2) ∪ (2; inf)');
  assert.equal(sets('x^2-5x+6<=0'), '[2; 3]');
  assert.equal(sets('(x-1)/(x+2)>=0'), '(-inf; -2) ∪ [1; inf)');
  assert.equal(sets('sqrt(x)<3'), '[0; 9)');
  assert.equal(sets('(x-3)*(x-1)^2>=0'), '[1; 1] ∪ [3; inf)');
  assert.equal(solve(parse('x^2+1>0')).sets, undefined);
});

test('поля результата: неизвестная, точность, приближённая граница помечена', () => {
  const r = solve(parse('t^2<2'));
  assert.equal(print(r.variable), 't');
  assert.equal(r.exact, true);
  const s = solve(parse('x*e^x>1'));
  assert.equal(s.exact, false);
  assert.equal(s.main[0].r.approx, true);
});

test('не решается честно: failed', () => {
  for (const text of ['x*sin(x)>1', 'x!>5', 'a*sin(x)>1', 'log(2,x)>a*x', 'x≠2', 'i*x>1', 'x>exp(90000)', 'x+y>1;x-y<2']) assert.equal(solve(parse(text)).kind, 'failed', text);
});

test('режим deg', () => {
  for (const [text, want] of [['arcsin(x)>30', 'x>1/2; x<=1 alt x>0.5; x<=1'], ['2x+3>7', 'x>2'], ['arctan(x)<=45', 'x<=1']]) assert.equal(answer(text, { angle: 'deg' }), want, text);
});

test('ввод не меняется, ответ не зависит от предыдущих', () => {
  const list = Object.values(groups).flat();
  for (const [text, want] of [...list].reverse()) {
    const ast = parse(text), before = JSON.stringify(ast);
    assert.equal(line(solve(ast)), want, text);
    assert.equal(JSON.stringify(ast), before, text);
  }
});

test('громадные неравенства: до 3 с и без исключений', () => {
  for (const text of [
    'x^1000>2', '(x+1)^30>2x', '(x^2+1)^20<x', 'x^x^x>2', '9^9^9^x>2', 'x>10^400', '(x-1)(x-2)(x-3)(x-4)(x-5)(x-6)(x-7)(x-8)(x-9)(x-10)>0',
    'abs(abs(abs(abs(x-1)-2)-3)-4)<1', 'sqrt(x)+sqrt(x+1)+sqrt(x+2)+sqrt(x+3)<10', '1/x+1/(x-1)+1/(x-2)+1/(x-3)>=0', 'ln(ln(ln(x)))>1', 'e^(-x^2)>x^3',
    '(e*x+abs(4.5))*abs(x)^(5/3)<=exp(x)-tanh(x)', 'abs(x)^(5/3)+sinh(pi*x)>arccos(x)^(5/3)',
  ]) {
    const [r, ms] = timed(() => solve(parse(text)));
    assert.ok(ms < 3000, `${text}: ${Math.round(ms)} мс`);
    assert.ok(typeof r.kind === 'string', text);
    if (process.env.CALC_STATS) console.log(text, r.kind, Math.round(ms), line(r).slice(0, 200));
  }
});
