'use strict';
// Уравнения с одной неизвестной: вид ответа на эталонах, полнота корней, края и время.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { timed } = require('./time.js');
const { ast: A, parse, print, numeric } = Calc.core;
const { solve, roots } = Calc.engine;
const { equations } = require('./cases/golden.js');
const cases = require('./cases/equations.js');

const show = (x) => (x.approx ? '≈' : '') + print(x);
const join = (list) => list.map(show).join('; ');
const line = (r) => [
  r.kind === 'solutions' ? '' : r.kind, join(r.main), r.alt.length ? `| ${join(r.alt)}` : '',
  r.complex.length ? `C ${join(r.complex)}` : '', r.conditions && r.conditions.length ? `при ${join(r.conditions)}` : '',
].filter(Boolean).join(' ');
const answer = (text, options) => line(solve(parse(text), options));
const { failed, degrees, ...groups } = cases;

for (const [name, rows] of Object.entries(groups)) {
  test(`эталоны: ${name}`, () => { for (const [text, want] of rows) assert.equal(answer(text), want, text); });
}
test('эталоны: режим deg', () => { for (const [text, want] of degrees) assert.equal(answer(text, { angle: 'deg' }), want, text); });

// Бесконечный список, показанный как конечный, — это потерянные корни
test('бесконечно много непериодических корней: failed, а не их часть', () => {
  for (const text of failed) assert.equal(solve(parse(text)).kind, 'failed', text);
});

test('каждый корень эталона подставляется в уравнение; приближённый — со сменой знака рядом', () => {
  const angles = [...Object.entries(groups).filter(([n]) => n !== 'parameters' && n !== 'huge').flatMap(([, rows]) => rows.map(([t]) => [t, 'rad'])), ...degrees.map(([t]) => [t, 'deg'])];
  for (const [text, angle] of angles) {
    const ast = parse(text), r = solve(ast, { angle });
    if (r.kind !== 'solutions' || A.some(ast, (n) => n.t === 'fact')) continue;
    for (const row of r.main) for (const k of r.integer.length ? [-3, -1, 0, 1, 2, 7] : [0]) {
      if (r.conditions && !r.conditions.every((c) => numeric.holds(c, { k }))) continue;
      const x = numeric.value(row.r, { k }, { angle }), at = (y) => numeric.value(A.sub(ast.l, ast.r), { [A.key(row.l)]: y }, { angle });
      if (!row.approx) { assert.ok(numeric.holds(ast, { [A.key(row.l)]: x }, { angle, tolerance: 1e-7 }), `${text}: ${x}`); continue; }
      const h = 2e-6 * Math.max(1, Math.abs(x)), [a, b] = [at(x - h), at(x + h)];
      assert.ok(a * b <= 0, `${text}: ${x}`);
    }
  }
});

test('golden.js: все корни на [−10; 10] и ни одного лишнего', () => {
  for (const { text, roots: want } of equations) {
    const r = solve(parse(text));
    assert.ok(['solutions', 'none'].includes(r.kind), text);
    const got = [];
    for (const row of r.main) for (let k = -30; k <= 30; k++) {
      const x = numeric.value(row.r, { k });
      if ((!r.integer.length || Math.abs(x) <= 10) && !got.some((y) => Math.abs(x - y) < 1e-6 * Math.max(1, Math.abs(x)))) got.push(x);
    }
    got.sort((a, b) => a - b);
    const sorted = [...want].sort((a, b) => a - b);
    assert.equal(got.length, sorted.length, `${text}: ${got} вместо ${sorted}`);
    got.forEach((x, i) => assert.ok(Math.abs(x - sorted[i]) <= 1e-6 * Math.max(1, Math.abs(x)), `${text}: ${x} вместо ${sorted[i]}`));
  }
});

test('поля результата: неизвестная, номер серии, точность', () => {
  const r = solve(parse('sin(t)=1/3'));
  assert.equal(print(r.variable), 't');
  assert.deepEqual(r.integer, ['k']);
  assert.equal(r.exact, true);
  assert.equal(solve(parse('cos(x)=x')).exact, false);
  assert.equal(solve(parse('2+2=5')).variable, undefined);
  assert.deepEqual(solve(parse('sin(x)=k')).integer, ['n']); // k занята параметром
  assert.equal(print(solve(parse('a*y=2')).variable), 'y'); // правило выбора неизвестной
});

test('ввод не меняется, ответ не зависит от предыдущих, строки ответа переживают печать', () => {
  for (const text of ['x^4-10x^2+1=0', 'sin(x)=1/3', 'a*x^2+b*x+c=0', 'e^(2x)-3e^x+2=0']) {
    const ast = parse(text), before = JSON.stringify(ast), first = solve(ast);
    assert.equal(JSON.stringify(ast), before, text);
    solve(parse('cos(x)=1/7'));
    assert.deepEqual(solve(ast), first, text);
    assert.deepEqual(JSON.parse(JSON.stringify(first)), first, text);
    for (const row of first.main) assert.ok(A.equal(parse(print(row)), { ...row, approx: undefined }) || print(parse(print(row))) === print(row), print(row));
  }
});

test('громадные входы: до 3 с и без исключений', () => {
  const heavy = ['x^1000=2', 'x^1000-x=1', '(x+1)^30=2x', '(x^2+1)^20=x', '123456789012345678901234567890x=1', 'x^2-123456789012345678901234567890=0',
    'x^x^x=2', '2^2^2^x=2^16', 'x^(10^9)=2', '(x+1)^1000=x', 'sin(x)^50=x', 'sin(1000x)=x', '9^9^9^x=2', 'x=10^400', 'x/10^400=1', 'sin(97x)+cos(89x)=1/7',
    'abs(abs(abs(abs(x-1)-2)-3)-4)=1', 'sqrt(x)+sqrt(x+1)+sqrt(x+2)+sqrt(x+3)+sqrt(x+5)=10', 'root(7,x^3+x)=x^2', '(x+a)^5=b', 'a^x+b^x=c'];
  for (const text of heavy) {
    const [r, ms] = timed(() => solve(parse(text)));
    assert.ok(ms < 3000, `${text}: ${Math.round(ms)} мс`);
    assert.ok(r.kind, text);
  }
});

test('≠ разбирается, печатается и проверяется', () => {
  const ast = parse('x≠2');
  assert.equal(print(ast), 'x≠2');
  assert.equal(numeric.holds(ast, { x: 3 }), true);
  assert.equal(numeric.holds(ast, { x: 2 }), false);
});

test('roots: корни целых многочленов', () => {
  const near = (list, want) => { assert.equal(list.length, want.length, `${list}`); list.forEach((x, i) => assert.ok(Math.abs(x - want[i]) < 1e-9 * Math.max(1, Math.abs(x)), `${x}`)); };
  near(roots.numeric([-2, 0, 1]), [-Math.SQRT2, Math.SQRT2]);
  near(roots.numeric([1, 0, 1]), []);
  near(roots.numeric([6, -5, 1]), [2, 3]);
  const found = roots.scan((x) => (x - 1) * (x - 1), roots.grid(), (x) => ({ v: (x - 1) ** 2, e: 1e-16 }));
  assert.equal(found.length, 1);
  assert.equal(found[0].kind, 'touch');
});
