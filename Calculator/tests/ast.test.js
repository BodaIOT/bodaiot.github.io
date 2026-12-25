'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ast: A, parse } = require('./load.js').core;

test('num: канонический вид чисел', () => {
  for (const [v, want] of [[5, '5'], ['5.', '5'], ['.5', '0.5'], ['1e3', '1000'], ['1.5e-7', '0.00000015'], ['1.25e1', '12.5'], [1e21, '1' + '0'.repeat(21)], [10n ** 30n, '1' + '0'.repeat(30)], [0.1, '0.1']]) assert.deepEqual(A.num(v), { t: 'num', v: want });
  assert.deepEqual(A.num(-2), A.neg(2));
  for (const bad of ['', '.', 'x', '1.2.3', NaN, Infinity]) assert.throws(() => A.num(bad));
});

test('add и mul плоские, минус у mixed и deg снаружи', () => {
  const x = A.sym('x');
  assert.deepEqual(A.add(A.add(1, x), 2), A.add(1, x, 2));
  assert.deepEqual(A.mul(2, A.mul(x, 3)), A.mul(2, x, 3));
  assert.deepEqual([A.add(), A.mul(), A.add(x), A.mul(x)], [A.num(0), A.num(1), x, x]);
  assert.deepEqual(A.mixed(-2, 1, 3), A.neg(A.mixed(2, 1, 3)));
  assert.deepEqual(A.deg(-30, 15), A.neg(A.deg(30, 15)));
  assert.throws(() => A.fn('foo', x));
  assert.throws(() => A.rel('!=', x, x));
  assert.throws(() => A.constant('q'));
});

test('freeVars: связанные переменные не считаются', () => {
  for (const [text, want] of [
    ['2+pi*e', []], ['a*x^2+b*x+c', ['a', 'b', 'c', 'x']], ['x_1+x', ['x', 'x_1']], ['int(a*x,x)', ['a', 'x']], ['int(a*x,x,0,b)', ['a', 'b']],
    ['int(x,x,0,x)', ['x']], ['lim(x*y,x,a)', ['a', 'y']], ['diff(x^2*a,x)', ['a', 'x']], ['diff(5,x)', []], ['x=1;y>z', ['x', 'y', 'z']],
  ]) assert.deepEqual(A.freeVars(parse(text)), want, text);
});

test('equal: порядок важен, вид дроби нет', () => {
  assert.ok(A.equal(parse('6÷2'), parse('6/2')));
  for (const [p, q] of [['a+b', 'b+a'], ['x', 'y'], ['x_1', 'x'], ['a+b', 'a+b+c'], ['x<1', 'x<=1'], ['30°', "30°15'"], ['int(x,x)', 'int(x,x,0,1)'], ['diff(x,x)', 'diff(x,y)'], ['sin(x)', 'cos(x)'], ['lim(x,x,0,+)', 'lim(x,x,0)'], ['2', 'x']]) {
    assert.ok(!A.equal(parse(p), parse(q)), `${p} и ${q}`);
    assert.ok(A.equal(parse(p), parse(p)));
  }
});

test('map и some', () => {
  const swap = (n) => (n.t === 'sym' ? A.sym('y') : A.map(n, swap));
  assert.deepEqual(swap(parse('sin(x)^2+int(x,x,0,x)')), parse('sin(y)^2+int(y,y,0,y)'));
  assert.ok(A.some(parse('1+sqrt(x!)'), (n) => n.t === 'fact'));
  assert.ok(!A.some(parse('1+sqrt(x)'), (n) => n.t === 'fact'));
});

test('rational: точные дроби', () => {
  for (const [text, want] of [
    ['2/6', '1/3'], ['0.125', '1/8'], ['-1.5', '-3/2'], ['754 3/8', '6035/8'], ['1/2+1/3', '5/6'], ['2/3*3/2', '1/1'], ['5%', '1/20'], ['(2/3)^-2', '9/4'], ['0/5', '0/1'],
    ['1/(-2)', '-1/2'], ['1/0', null], ['0^0', null], ['0^(-1)', null], ['2^(1/2)', null], ['pi', null], ['x', null], ['2^1000', null],
  ]) {
    const r = A.rational(parse(text));
    assert.equal(r && `${r.p}/${r.q}`, want, text);
  }
});
