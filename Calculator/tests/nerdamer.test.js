'use strict';
// Перевод AST в nerdamer и её ответов обратно.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ast: A, parse, print, numeric } = require('./load.js').core;
const N = parse.nerdamer;

test('печать для nerdamer', () => {
  for (const [text, want] of [
    ['xy', 'v_x*v_y'], ['x_1+S+C', 'v_x_1+v_S+v_C'], ['ln(x)', 'log(v_x)'], ['log(2,x)', 'log(v_x,2)'], ['log(x)', 'log(v_x,10)'], ['root(3,x)', 'v_x^(1/3)'], ['sqrt(x)', 'sqrt(v_x)'], ['5%', '5/100'], ['2 1/3', '2+1/3'],
    ['30°', '30*pi/180'], ['x!', 'factorial(v_x)'], ['arcsin(x)', 'asin(v_x)'], ['arsinh(x)', 'asinh(v_x)'], ['arcosh(x)', 'acosh(v_x)'], ['arcsch(x)', 'acsch(v_x)'], ['arccsc(x)', 'acsc(v_x)'], ['arccot(x)', 'pi/2-atan(v_x)'],
    ['2^-x', '2^(-v_x)'], ['6÷2', '6/2'], ['inf', 'Inf'], ['x=1', 'v_x=1'], ['diff(x^5,x,2)', 'diff(v_x^5,v_x,2)'], ['int(x,x)', 'integrate(v_x,v_x)'], ['int(x,x,0,1)', 'defint(v_x,v_x,0,1)'],
    ['lim(x,x,0)', 'limit(v_x,v_x,0,both)'], ['lim(x,x,0,+)', 'limit(v_x,v_x,0,right)'], ['lim(x,x,0,-)', 'limit(v_x,v_x,0,left)'], ['abs(3-pi)', '-(3-pi)'], ['sign(3-pi)', '-1'],
  ]) assert.equal(print.nerdamer(parse(text)), want, text);
  assert.throws(() => print.nerdamer(parse('x=1;y=2')));
});

test('разбор текста nerdamer', () => {
  for (const [text, want] of [
    ['Inf', 'inf'], ['-Inf', '-inf'], ['1e-7', '0.0000001'], ['v_x_1^2', 'x_1^2'], ['log(v_x)', 'ln(x)'], ['log(v_x,2)', 'log(2,x)'], ['log(v_x)*log(2)^-1', 'ln(x)*ln(2)^-1'], ['(1/6)*pi+2*_n*pi', '1/6*pi+2*_n*pi'],
    ['asin(2)', 'arcsin(2)'], ['asinh(v_x)', 'arsinh(x)'], ['fact(v_x)', 'x!'], ['e^x', 'e^x'], ['2*i', '2*i'], ['integrate(v_x, v_x)', 'int(x,x)'], ['limit(v_x^-1, v_x, 0, both)', 'lim(x^-1,x,0)'], ['limit(v_x, v_x, 0, right)', 'lim(x,x,0,+)'], ['v_x=2', 'x=2'], ['nthroot(v_x,3)', 'root(3,x)'],
  ]) assert.deepEqual(N(text), parse(want), text);
  for (const text of ['erf(v_x)', 'mod(5,3)', 'foo', 'v_x v_y', '2+']) assert.throws(() => N(text), SyntaxError, text);
});

test('объекты nerdamer: скобки и точные дроби не теряются', () => {
  for (const [text, want] of [
    ['e^(x^2+x)', 'e^(x^2+x)'], ['x/1.5', '2/3*x'], ['0.1x', '0.1*x'], ['-x', '-x'], ['-x/2', '-(1/2*x)'], ['-inf', '-inf'], ['5!', '120'], ['x!', 'x!'], ['i^2', '-1'], ['sin(x)^2', 'sin(x)^2'], ['x=2', 'x=2'], ['20.050', '20.05'], ['100.0', '100'],
  ]) assert.deepEqual(N(nerdamer(print.nerdamer(parse(text)))), parse(want), text);
  assert.throws(() => N(nerdamer('erf(v_x)')), SyntaxError);
});

test('каждая функция переживает путь туда и обратно', () => {
  for (const make of [...A.FUNCTIONS.map((f) => (x) => A.fn(f, x)), (x) => A.log(2, x), (x) => A.log(x, 2), A.sqrt, (x) => A.root(x, 3), (x) => A.root(x, 4), A.abs, A.fact, A.pct, (x) => A.deg(x, x, x), (x) => A.mixed(x, 1, 3), (x) => A.pow(x, x)]) {
    const f = make(A.sym('x')), back = N(nerdamer(print.nerdamer(f)));
    let checked = 0;
    for (const x of [-2.5, -0.4, 0.3, 0.9, 1.7, 2, 4]) {
      const a = numeric.value(f, { x }), b = numeric.value(back, { x });
      if (a === undefined) continue;
      assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)), `${print(f)} при ${x}: ${a} и ${b} (${print(back)})`);
      checked++;
    }
    assert.ok(checked, print(f));
  }
});

test('множества и решения систем', () => {
  const roots = (eq) => parse.nerdamerSet(nerdamer.solve(print.nerdamer(parse(eq)), 'v_x'));
  const texts = (list) => list.map((r) => print(r));
  assert.deepEqual(texts(roots('x^2=4')), ['2', '-2']);
  assert.deepEqual(roots('x=x'), 'all');
  assert.deepEqual(roots('x=x+1'), []);
  assert.ok(roots('sin(x)=1/2').every((r) => A.freeVars(r).join() === '_n'));
  assert.deepEqual(texts(parse.nerdamerSet('{2, -2, (1/2)*pi}')), ['2', '-2', '1/2*pi']);
  assert.deepEqual([parse.nerdamerSet('{}'), parse.nerdamerSet('{all}')], [[], 'all']);

  const solve = (rows, vars) => nerdamer.solveSystem(rows.map((r) => print.nerdamer(parse(r))), vars.map(print.nerdamerName));
  for (const form of [(s) => s, (s) => s.text()]) {
    const show = (s) => parse.nerdamerSystem(form(s)).map((r) => Object.entries(r).map(([k, v]) => `${k}=${print(v)}`).join());
    assert.deepEqual(show(solve(['x+y=3', 'x-y=1'], ['x', 'y'])), ['x=2,y=1']);
    assert.deepEqual(show(solve(['x_1+y=3', 'x_1-y=1'], ['x_1', 'y'])), ['x_1=2,y=1']);
    assert.equal(show(solve(['x^2+y^2=25', 'x+y=7'], ['x', 'y'])).length, 2);
    assert.deepEqual(show(solve(['x+y=1', 'x+y=2'], ['x', 'y'])), []);
  }
});
