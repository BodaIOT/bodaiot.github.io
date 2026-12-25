'use strict';
// Разбор текста и печать: по таблице на каждый тип узла. Каждый разобранный пример ещё и печатается обратно.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ast: A, parse, print } = require('./load.js').core;
const { equations } = require('./cases/golden.js');

const [x, y, a, b, S] = ['x', 'y', 'a', 'b', 'S'].map((n) => A.sym(n));
const [pi, e, inf, i] = ['pi', 'e', 'inf', 'i'].map(A.constant);
const { num, sym, add, sub, mul, neg, abs, fact, pct, div, mixed, pow, root, sqrt, fn, log, deg, rel, system, diff, int, lim } = A;

const TABLE = {
  num: [['0', num(0)], ['12.5', num('12.5')], ['.5', num('0.5')], ['5.', num('5')], ['0.10', num('0.10')], ['12345678901234567890', num('12345678901234567890')]],
  sym: [['x', x], ['S', S], ['x_1', sym('x', '1')], ['x_12', sym('x', '12')], ['x_{ab}', sym('x', 'ab')], ['α', sym('α')], ['alpha+θ_n', add(sym('α'), sym('θ', 'n'))], ['_n', sym('_n')]],
  const: [['pi', pi], ['π', pi], ['e', e], ['inf', inf], ['∞', inf], ['i', i], ['2pi', mul(2, pi)], ['ex', mul(e, x)]],
  add: [['1+2', add(1, 2)], ['x-1', sub(x, 1)], ['a-b+x', add(a, neg(b), x)], ['a-(b-x)', sub(a, sub(b, x))], ['a+(b+x)', add(a, b, x)], ['-x+1', add(neg(x), 1)], ['+x+1', add(x, 1)], ['a--b', add(a, neg(neg(b)))], ['a − b', sub(a, b)]],
  mul: [['2*x', mul(2, x)], ['2x', mul(2, x)], ['xy', mul(x, y)], ['x(x+1)', mul(x, add(x, 1))], ['2sin(x)', mul(2, fn('sin', x))], ['(x+1)(x-1)', mul(add(x, 1), sub(x, 1))], ['2*-3', mul(2, neg(3))], ['2·x×y', mul(2, x, y)], ['2|x|', mul(2, abs(x))], ['(x+1)3', mul(add(x, 1), 3)], ['xsin(x)', mul(x, fn('sin', x))], ['2x^2y', mul(2, pow(x, 2), y)]],
  neg: [['-x', neg(x)], ['-x^2', neg(pow(x, 2))], ['(-x)^2', pow(neg(x), 2)], ['-2x', neg(mul(2, x))], ['--x', neg(neg(x))], ['-(a+b)', neg(add(a, b))], ['-a/b', neg(div(a, b))], ['(-a)/b', div(neg(a), b)], ['-5!', neg(fact(5))]],
  div: [['1/2', div(1, 2)], ['2/3x', mul(div(2, 3), x)], ['a/b/x', div(div(a, b), x)], ['a/(b/x)', div(a, div(b, x))], ['a*b/x', div(mul(a, b), x)], ['a*(b/x)', mul(a, div(b, x))], ['6÷2', div(6, 2, true)], ['6÷2(1+2)', mul(div(6, 2, true), add(1, 2))], ['(x+1)/(x-1)', div(add(x, 1), sub(x, 1))], ['1/-x', div(1, neg(x))], ['5/x^2', div(5, pow(x, 2))]],
  mixed: [['754 3/8', mixed(754, 3, 8)], ['-2 1/3', neg(mixed(2, 1, 3))], ['x*2 1/2', mul(x, mixed(2, 1, 2))], ['2 1/2x', mul(mixed(2, 1, 2), x)], ['(2 1/2)^2', pow(mixed(2, 1, 2), 2)], ['1/(2 1/2)', div(1, mixed(2, 1, 2))], ['mixed(x,1,2)', mixed(x, 1, 2)], ['x=754 3/8', rel('=', x, mixed(754, 3, 8))], ['1 1/2+2 1/3', add(mixed(1, 1, 2), mixed(2, 1, 3))]],
  pow: [['x^2', pow(x, 2)], ['2^3^2', pow(2, pow(3, 2))], ['(2^3)^2', pow(pow(2, 3), 2)], ['2^-3', pow(2, neg(3))], ['2^-3^2', pow(2, neg(pow(3, 2)))], ['e^(2x)', pow(e, mul(2, x))], ['e^2x', mul(pow(e, 2), x)], ['x^(1/3)', pow(x, div(1, 3))], ['2^3!', pow(2, fact(3))], ['sin(x)^2', pow(fn('sin', x), 2)], ['x^n^_n', pow(x, pow(sym('n'), sym('_n')))]],
  root: [['sqrt(x)', sqrt(x)], ['sqrt(x+3)', sqrt(add(x, 3))], ['cbrt(8)', root(8, 3)], ['root(3,-8)', root(neg(8), 3)], ['root(n,x)', root(x, sym('n'))], ['2sqrt(2)', mul(2, sqrt(2))], ['sqrt(x)^3', pow(sqrt(x), 3)]],
  abs: [['abs(x)', abs(x)], ['|x|', abs(x)], ['|x-2|+1', add(abs(sub(x, 2)), 1)], ['|x||y|', mul(abs(x), abs(y))], ['|2(|x|+1)|', abs(mul(2, add(abs(x), 1)))], ['ln|x|', fn('ln', abs(x))], ['-|x|^2', neg(pow(abs(x), 2))]],
  fact: [['5!', fact(5)], ['x!', fact(x)], ['(x+1)!', fact(add(x, 1))], ['2x!', mul(2, fact(x))], ['5!=120', rel('=', fact(5), 120)], ['(3!)!', fact(fact(3))], ['3!^2', pow(fact(3), 2)], ['(3^2)!', fact(pow(3, 2))]],
  pct: [['10%', pct(10)], ['200+10%', add(200, pct(10))], ['x%', pct(x)], ['(1+x)%', pct(add(1, x))], ['200*10%', mul(200, pct(10))], ['5%%', pct(pct(5))]],
  deg: [['30°', deg(30)], ["30°15'", deg(30, 15)], ["30°15'20\"", deg(30, 15, 20)], ['30°15′20″', deg(30, 15, 20)], ['sin(30°)', fn('sin', deg(30))], ['30°x', mul(deg(30), x)], ['30°(x+1)', mul(deg(30), add(x, 1))], ["x°(y)'", deg(x, y)], ['-30°', neg(deg(30))], ['(-30)°', neg(deg(30))]],
  log: [['log(x)', log(10, x)], ['log(2,x)', log(2, x)], ['log(a+1,x)', log(add(a, 1), x)], ['log(2,8)*x', mul(log(2, 8), x)], ['lg(5)', log(10, 5)], ['log(4,x)^2', pow(log(4, x), 2)]],
  fn: [...A.FUNCTIONS.map((f) => [`${f}(x)`, fn(f, x)]), ['asin(x)', fn('arcsin', x)], ['asinh(x)', fn('arsinh', x)], ['arcsinh(x)', fn('arsinh', x)], ['acosh(x)', fn('arcosh', x)], ['acsc(x)', fn('arccsc', x)], ['acsch(x)', fn('arcsch', x)], ['sin (x)', fn('sin', x)]],
  rel: [['x=1', rel('=', x, 1)], ['x<1', rel('<', x, 1)], ['x>1', rel('>', x, 1)], ['x<=1', rel('<=', x, 1)], ['x>=1', rel('>=', x, 1)], ['x≤1', rel('<=', x, 1)], ['x≥1', rel('>=', x, 1)], ['5/x=32/4828', rel('=', div(5, x), div(32, 4828))]],
  system: [['x+y=3;x-y=1', system([rel('=', add(x, y), 3), rel('=', sub(x, y), 1)])], ['x=1\ny=2', system([rel('=', x, 1), rel('=', y, 2)])], ['x>1; x<5; x>=2', system([rel('>', x, 1), rel('<', x, 5), rel('>=', x, 2)])], ['x=1;', rel('=', x, 1)], ['x;y', system([x, y])]],
  diff: [['diff(x^5,x)', diff(pow(x, 5), x)], ['diff(x^5,x,2)', diff(pow(x, 5), x, 2)], ['diff(sin(y),y)', diff(fn('sin', y), y)], ['diff(x,x_1)', diff(x, sym('x', '1'))], ['2diff(x,x)+1', add(mul(2, diff(x, x)), 1)]],
  int: [['int(x,x)', int(x, x)], ['int(x^2,x,0,3)', int(pow(x, 2), x, 0, 3)], ['int(1/x,x,1,inf)', int(div(1, x), x, 1, inf)], ['int(y,y,-1,a)', int(y, y, neg(1), a)], ['int(int(x,x),x)', int(int(x, x), x)]],
  lim: [['lim(1/x,x,0)', lim(div(1, x), x, 0)], ['lim(1/x,x,0,+)', lim(div(1, x), x, 0, '+')], ['lim(1/x,x,0,-)', lim(div(1, x), x, 0, '-')], ['lim(x,x,-inf)', lim(x, x, neg(inf))], ['lim(y,y,a+1,+)', lim(y, y, add(a, 1), '+')]],
};

for (const [type, rows] of Object.entries(TABLE)) {
  test(`разбор и печать: ${type}`, () => {
    assert.ok(rows.length >= 5);
    for (const [text, tree] of rows) {
      assert.deepEqual(parse(text), tree, text);
      assert.deepEqual(parse(print(tree)), tree, `${text} → ${print(tree)}`);
    }
  });
}
test('таблица охватывает все типы узлов', () => assert.deepEqual(Object.keys(TABLE).sort(), Object.keys(A.SLOTS).sort()));

test('печать: канонический вид', () => {
  for (const [text, printed] of [
    ['2x(x+1)', '2*x*(x+1)'], ['a-(-b)', 'a-(-b)'], ['-(-x)', '-(-x)'], ['((x))', 'x'], ['(a*b)/c', 'a*b/c'], ['2/3x', '2/3*x'],
    ['(x^2)^3', '(x^2)^3'], ['2^(3^2)', '2^3^2'], ['x^(-1)', 'x^(-1)'], ['|x|', 'abs(x)'], ['ln|x|', 'ln(abs(x))'], ['asin(x)', 'arcsin(x)'],
    ['30°15′', "30°15'"], ['x=1;y=2', 'x=1; y=2'], ['6÷2', '6÷2'], ['x*(2 1/2)', 'x*(2 1/2)'], ['alpha', 'α'], ['(-2)^2', '(-2)^2'],
  ]) assert.equal(print(parse(text)), printed);
});

test('ошибки разбора — SyntaxError', () => {
  for (const text of ['', ' ', ';', '2+', '*2', '(x', 'x)', '()', '2 3', '2..3', '1.2.3', 'x^', '/2', '5!!', '1<x<3', 'x=1=2', 'sin x', 'sinx', 'sin()', 'sin(x,y)',
    'log(1,2,3)', 'int(x,x,0)', 'int(x,2)', 'diff(x)', 'lim(x,x)', 'lim(x,x,0,1)', 'lim(x,x,0,+1)', 'root(2)', 'x @ 2', '|x', '||', 'x_', '2^2 1/3', '1/2 1/3', '2 1/3^2', '{x}', "30'", '=', 'x=', '2,5']) {
    assert.throws(() => parse(text), SyntaxError, `«${text}» должно быть ошибкой`);
  }
});

test('все эталоны разбираются и печатаются обратно', () => {
  for (const { text } of equations) {
    const tree = parse(text);
    assert.equal(tree.t, 'rel');
    assert.deepEqual(A.freeVars(tree), ['x'], text);
    assert.deepEqual(parse(print(tree)), tree, text);
  }
});
