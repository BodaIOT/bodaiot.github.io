'use strict';
// Системы: вид ответа на эталонах, подстановка, поля результата, честный отказ, режим deg, края и время.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { timed } = require('./time.js');
const { ast: A, parse, print, numeric } = Calc.core;
const { solve } = Calc.engine;
const { line } = require('./line.js');
const groups = require('./cases/systems.js');

const answer = (text, options) => line(solve(parse(text), options));

for (const [name, rows] of Object.entries(groups)) {
  test(`эталоны систем: ${name}`, () => { for (const [text, want] of rows) assert.equal(answer(text), want, text); });
}

test('каждое решение эталона подставляется во все строки', () => {
  for (const [text] of Object.values(groups).flat()) {
    const ast = parse(text), r = solve(ast);
    for (const s of r.main) for (const [i, u] of [0.4, 0.9, 0.23].entries()) {
      const rows = s.t === 'system' ? s.rows : [s], put = { k: [0, 1, -2][i], n: [1, -1, 3][i] };
      for (const row of rows) for (const key of A.freeVars(row.r)) if (!r.integer.includes(key)) put[key] = u + 1.7 * 'abcdePSyzx'.indexOf(key);
      if (r.conditions && !r.conditions.every((c) => numeric.holds(c, put))) continue;
      const at = { ...put };
      for (const row of rows) at[A.key(row.l)] = numeric.value(row.r, put);
      if (Object.values(at).some((v) => v === undefined || !Number.isFinite(v))) continue; // √(a² − 4b) при этих a и b не существует
      if (rows.some((row) => row.op !== '=')) continue;
      const rough = rows.some((row) => row.approx);
      for (const row of ast.rows) assert.ok(numeric.holds(row, at, { tolerance: rough ? 1e-4 : 1e-8 }), `${text}: ${print(s)} в ${print(row)}`);
    }
  }
});

test('поля результата: неизвестные по порядку, свободные буквы, условия, серии, точность', () => {
  const get = (text) => solve(parse(text));
  const names = (list) => list.map(A.key);
  assert.deepEqual(names(get('z+a=1;x-a=2;a=3').variables), ['x', 'z', 'a']);
  assert.deepEqual(names(get('b-a=1;a+b=3').variables), ['a', 'b']);
  assert.deepEqual(names(get('x+y=a;x-y=b').variables), ['x', 'y']);
  assert.deepEqual(names(get('x+y=1;2x+2y=2').free), ['y']);
  assert.equal(get('x+y=3;x-y=1').free, undefined);
  assert.equal(A.key(get('x^2=4;x>0').variable), 'x');
  assert.deepEqual(get('sin(x)=1/2;cos(y)=0').integer, ['k', 'n']);
  assert.equal(get('x+y=3;x-y=1').exact, true);
  assert.equal(get('x^2+y=3;y^2+x=5').exact, false);
  assert.equal(get('x^5+y=2;x+y^2=1').real, true); // комплексные решения есть, но мы их не нашли
  assert.equal(get('x+y=1;x+y=2').real, undefined);
  for (const s of get('x+y=5;x*y=6').main) assert.ok(s.t === 'system' && s.rows.every((r) => r.op === '='));
});

test('не решается честно: failed, а не выдумка', () => {
  for (const text of ['x+y=3;x+2', 'x>y;x+y>1', 'sin(x*y)=1;x+y=3', 'x!=6;x+y=5', 'x+y+z=3;x^2+y^2+z^2=3', 'i*x=1;y=2', 'x≠1;y=2']) assert.equal(solve(parse(text)).kind, 'failed', text);
});

// Найдено генераторами
test('ошибки, найденные генераторами', () => {
  for (const [text, want] of [
    ['x=1;y=2', 'x=1; y=2'],
    ['y^3=y+1;x=abs(x)', 'x=x; ≈y=1.324718 при x>=0 free x'], // терялись все x, кроме нуля
    ['-2x+4y-2z+3t=-47;0=0;-6x+12y-6z+9t=-141;4x=4x', 'x=3*t/2+2*y-z+47/2; y=y; z=z; t=t free y, z, t'], // строки без букв тоже считаются
    ['(e+y)^(1/5)=0;ln(x)=ln(x)', 'x=x; y=-e alt x=x; ≈y=-2.718282 при x>0 free x'], // область ln терялась
    ['x-y=pi/2;cos(x)*cos(y)=1/2', 'x=pi/4+pi*k; y=-pi/4+pi*k'],
    ['cos(x)/(y/x)=4;root(4,pi/y)=x+e', 'failed'], // решений бесконечно много
  ]) assert.equal(answer(text), want, text);
});

test('режим deg', () => {
  for (const [text, want] of [
    ['x+y=90;sin(x)=1/2;x>0;x<90', 'x=30; y=60'],
    ['sin(x)=1;cos(y)=1', 'x=90°+360°*k; y=360°*n'],
    ['x+y=3;x-y=1', 'x=2; y=1'],
  ]) assert.equal(answer(text, { angle: 'deg' }), want, text);
});

test('ввод не меняется, ответ не зависит от предыдущих, строки ответа переживают печать', () => {
  const list = Object.values(groups).flat();
  for (const [text] of [...list].reverse()) {
    const ast = parse(text), before = JSON.stringify(ast), r = solve(ast);
    assert.equal(JSON.stringify(ast), before, text);
    for (const s of [...r.main, ...r.alt]) for (const row of s.t === 'system' ? s.rows : [s]) assert.equal(print(parse(print(row))), print(row), text);
  }
  for (const [text, want] of list) assert.equal(answer(text), want, text);
});

test('громадные и неудобные системы: до 3 с и без исключений', () => {
  const chain = (n) => Array.from({ length: n }, (_, i) => `${'abcdfghj'[i]}+${'abcdfghj'[(i + 1) % n]}=${i + 1}`).join(';');
  for (const text of [
    chain(5), chain(7), 'x^7+y^5=3;x^4*y-y^6=1', 'x^20+y^20=2;x*y=1', '(x+y)^30=1;x-y=0', 'x^x+y^y=5;x+y=3', 'sin(x)+sin(y)+sin(z)=1;x+y+z=pi;x-y=0',
    'x^2+y^2+z^2=14;x*y*z=6;x+y+z=6', '99999999999999999999x+y=1;x-88888888888888888888y=2', 'sqrt(x+sqrt(y))=2;sqrt(y+sqrt(x))=2', 'sin(y^3)=2;y+x+sqrt(y)=root(5,y)',
    'x^4+y^4+z^4=3;x^3+y^3+z^3=3;x+y*z=2', 'abs(x-abs(y))=1;abs(y-abs(x))=2', 'e^(x*y)=2;ln(x+y)=1', Array.from({ length: 30 }, (_, i) => `x>${i}`).join(';'),
  ]) {
    const [r, ms] = timed(() => solve(parse(text)));
    assert.ok(ms < 3000, `${text}: ${Math.round(ms)} мс`);
    assert.ok(typeof r.kind === 'string', text);
    if (process.env.CALC_STATS) console.log(text, r.kind, Math.round(ms), line(r).slice(0, 200));
  }
});
