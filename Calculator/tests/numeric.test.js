'use strict';
// Независимый вычислитель. Эталоны — школьные значения и Math, а не nerdamer.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ast: A, parse, print, numeric } = require('./load.js').core;
const { equations } = require('./cases/golden.js');
const { check, cases, randomExpression } = require('./gen/random.js');
const { sqrt, PI, E, log } = Math;

const close = (got, want, message, eps = 1e-12) => assert.ok(got === want || Math.abs(got - want) <= eps * Math.max(1, Math.abs(want)), `${message}: ${got} вместо ${want}`);
function table(rows, options, eps) {
  for (const [text, want, env] of rows) {
    const got = numeric.value(parse(text), env || {}, options);
    if (want === undefined || want === 0 || !Number.isFinite(want)) assert.equal(got, want, text); // ноль должен быть точным
    else close(got, want, text, eps);
  }
}

test('арифметика, проценты, смешанные числа, степени', () => table([
  ['2+3*4', 14], ['0.1+0.2', 0.3], ['0.1+0.2-0.3', 0], ['2/3x', 2, { x: 3 }], ['6÷2(1+2)', 9], ['200+10%', 200.1], ['200*10%', 20], ['754 3/8', 754.375], ['-2 1/2', -2.5],
  ['x_1+x', 5, { x_1: 2, x: 3 }], ['-3^2', -9], ['(-3)^2', 9], ['2^3^2', 512], ['2^-2', 0.25], ['4^0.5', 2], ['5^0', 1], ['0^2', 0], ['x', undefined], ['1/3+1/3+1/3-1', 0],
  ['1/0', undefined], ['0/0', undefined], ['0^0', undefined], ['0^(-1)', undefined], ['0*(1/0)', undefined], ['(1/0)^0', undefined], ['10^400', Infinity], ['inf', Infinity], ['inf-inf', undefined], ['0*inf', undefined], ['i', undefined],
]));

test('корни и дробные степени в действительном поле', () => table([
  ['sqrt(16)', 4], ['sqrt(2)^2-2', 0], ['1/(sqrt(2)^2-2)', undefined], ['sqrt(-4)', undefined], ['cbrt(-8)', -2], ['root(3,27)', 3], ['root(5,-32)', -2], ['root(4,-16)', undefined], ['root(4,81)', 3],
  ['root(-2,4)', 0.5], ['root(0,4)', undefined], ['(-8)^(1/3)', -2], ['(-8)^(2/3)', 4], ['(-8)^(-1/3)', -0.5], ['(-8)^(2/6)', -2], ['(-32)^0.2', -2], ['(-4)^(1/2)', undefined], ['(-1)^(3/4)', undefined],
  ['x^(1/3)', -3, { x: -27 }], ['(-2)^x', -8, { x: 3 }], ['(-2)^x', undefined, { x: 0.5 }], ['(-2)^(log(2,8))', -8], ['(-2)^pi', undefined], ['8^(1/3)', 2], ['8^(2/3)', 4],
]));

test('логарифмы, показательная, факториал, модуль, знак', () => table([
  ['log(1000)', 3], ['log(2,8)', 3], ['log(3,81)', 4], ['log(1/2,8)', -3], ['ln(e)', 1], ['ln(e^3)', 3], ['log(5,1)', 0], ['ln(0)', undefined], ['ln(-1)', undefined], ['log(1,5)', undefined], ['log(-2,4)', undefined], ['log(0,4)', undefined], ['log(2,0)', undefined],
  ['exp(1)', E], ['e^2', E * E], ['0!', 1], ['5!', 120], ['20!', 2432902008176640000], ['170!', 7.257415615307994e306], ['171!', Infinity], ['0.5!', undefined], ['(-1)!', undefined], ['(-3)!', undefined],
  ['abs(-3)', 3], ['|2-5|', 3], ['sign(-7)', -1], ['sign(0)', 0], ['sign(4)', 1],
]));

test('тригонометрия и обратные функции в радианах', () => table([
  ['sin(pi/6)', 0.5], ['sin(pi)', 0], ['cos(pi/2)', 0], ['cos(pi)', -1], ['sin(1000pi)', 0], ['tan(pi/4)', 1], ['tan(pi)', 0], ['cot(pi/4)', 1], ['cot(pi/2)', 0], ['sec(pi/3)', 2], ['csc(pi/6)', 2],
  ['tan(pi/2)', undefined], ['cot(0)', undefined], ['sec(pi/2)', undefined], ['csc(pi)', undefined], ['1/sin(pi)', undefined], ['sin(1/10^20)', 1e-20],
  ['arcsin(1)', PI / 2], ['arccos(-1)', PI], ['arctan(1)', PI / 4], ['arccot(1)', PI / 4], ['arccot(-1)', 3 * PI / 4], ['arccot(0)', PI / 2], ['arcsec(2)', PI / 3], ['arcsec(-2)', 2 * PI / 3], ['arccsc(2)', PI / 6],
  ['arcsin(2)', undefined], ['arccos(-1.5)', undefined], ['arcsec(0.5)', undefined], ['arcsec(0)', undefined], ['arccsc(0.5)', undefined], ['arcsin(sqrt(2)*sqrt(2)/2)', PI / 2],
  ['sin(30°)', 0.5], ["30°30'", 30.5 * PI / 180], ["30°15'36\"", 30.26 * PI / 180], ['-90°', -PI / 2], ['cos(x°)', 0.5, { x: 60 }],
]));

test('гиперболические функции', () => table([
  ['sinh(0)', 0], ['sinh(1)', (E - 1 / E) / 2], ['cosh(1)', (E + 1 / E) / 2], ['tanh(1)', (E * E - 1) / (E * E + 1)], ['coth(1)', (E * E + 1) / (E * E - 1)], ['sech(1)', 2 / (E + 1 / E)], ['csch(1)', 2 / (E - 1 / E)],
  ['coth(0)', undefined], ['csch(0)', undefined], ['arsinh(1)', log(1 + sqrt(2))], ['arcosh(2)', log(2 + sqrt(3))], ['artanh(0.5)', log(3) / 2], ['arcoth(2)', log(3) / 2], ['arsech(0.5)', log(2 + sqrt(3))], ['arcsch(1)', log(1 + sqrt(2))],
  ['arcosh(0.5)', undefined], ['artanh(1)', undefined], ['artanh(-1)', undefined], ['artanh(2)', undefined], ['arcoth(1)', undefined], ['arcoth(0)', undefined], ['arsech(0)', undefined], ['arsech(2)', undefined], ['arcsch(0)', undefined],
]));

test('обратные функции: f(arcf(x)) = x для всех 12 пар', () => {
  for (const f of [...A.TRIG, ...A.HYP]) {
    const inverse = A.TRIG.includes(f) ? 'arc' + f : 'ar' + f;
    let checked = 0;
    for (const x of [-3.7, -1.2, -0.6, 0.3, 0.8, 1.9, 5]) {
      const v = numeric.value(A.fn(f, A.fn(inverse, A.sym('x'))), { x });
      if (v !== undefined) { close(v, x, `${f}(${inverse}(${x}))`, 1e-10); checked++; }
    }
    assert.ok(checked >= 2, f);
  }
});

test('градусы: аргументы и ответы обратных функций', () => table([
  ['sin(30)', 0.5], ['cos(60)', 0.5], ['tan(45)', 1], ['sin(180)', 0], ['cos(90)', 0], ['tan(90)', undefined], ['cot(45)', 1], ['sec(60)', 2], ['csc(30)', 2], ['sin(x)', 1, { x: 90 }],
  ['arcsin(0.5)', 30], ['arccos(0)', 90], ['arctan(1)', 45], ['arccot(-1)', 135], ['arcsec(2)', 60], ['arccsc(2)', 30], ['sin(arcsin(0.3))', 0.3], ['2arctan(1)+1', 91],
  ['sin(30°)', 0.5], ["sin(29°60')", 0.5], ['sin(30°+15)', sqrt(2) / 2], ['30°', 30], ["30°15'36\"", 30.26], ['arcsin(1/2)+30°', 60], ['sin(30°^1)', 0.5], ['-90°', -90], ['sin(ln(e^30))', 0.5], ['sinh(1)', Math.sinh(1)], ['ln(30°)', log(30)],
  ['diff(sin(x),x)', Math.cos(1), { x: 1 }], ['int(sin(x),x,0,pi)', 2],
], { angle: 'deg' }));

test('комплексные значения', () => {
  const s3 = sqrt(3);
  for (const [text, want] of [
    ['i^2', [-1, 0]], ['(1+2i)*(3-i)', [5, 5]], ['(1+2i)/(3-4i)', [-0.2, 0.4]], ['sqrt(-4)', [0, 2]], ['(-4)^(1/2)', [0, 2]], ['sqrt(3+4i)', [2, 1]], ['sqrt(3-4i)', [2, -1]], ['(-8)^(1/3)', [1, s3]], ['root(3,-8)', [-2, 0]],
    ['abs(3+4i)', [5, 0]], ['ln(-1)', [0, PI]], ['e^(i*pi)', [-1, 0]], ['i^i', [Math.exp(-PI / 2), 0]], ['log(-100)', [2, PI / log(10)]], ['sin(i)', [0, Math.sinh(1)]], ['cos(i)', [Math.cosh(1), 0]], ['tan(i)', [0, Math.tanh(1)]],
    ['arccos(2)+arcsin(2)', [PI / 2, 0]], ['cosh(i*pi)', [-1, 0]], ['(1+i)^10', [0, 32]], ['(1+i)^(-2)', [0, -0.5]], ['5!', [120, 0]], ['1/3', [1 / 3, 0]], ['sin(pi/6)', [0.5, 0]],
    ['1/(i^2+1)', null], ['ln(0)', null], ['0^i', null], ['i!', null], ['x', null], ['tan(pi/2)', null], ['arctan(i)', null],
  ]) {
    const z = numeric.value(parse(text), {}, { complex: true });
    if (!want) { assert.equal(z, undefined, text); continue; }
    close(z.re, want[0], `Re ${text}`); close(z.im, want[1], `Im ${text}`);
  }
  for (const name of A.FUNCTIONS) { // f(arcf(z)) = z и согласие с действительным режимом
    const inverse = A.TRIG.includes(name) ? 'arc' + name : A.HYP.includes(name) ? 'ar' + name : null;
    if (inverse) {
      const z = numeric.value(A.fn(name, A.fn(inverse, A.sym('z'))), { z: { re: 0.7, im: -1.3 } }, { complex: true });
      close(z.re, 0.7, name, 1e-10); close(z.im, -1.3, name, 1e-10);
    }
    for (const x of [0.4, 1.7]) {
      const f = A.fn(name, A.sym('x')), r = numeric.value(f, { x }), z = numeric.value(f, { x }, { complex: true });
      if (r !== undefined) { close(z.re, r, name); assert.equal(z.im, 0); }
    }
    if (name === 'sign') continue;
    const near = numeric.value(A.fn(name, A.sym('z')), { z: { re: 0.4, im: 1e-9 } }, { complex: true }), at = numeric.value(A.fn(name, A.sym('x')), { x: 0.4 }); // формула с Im ≠ 0 продолжает действительную
    if (at !== undefined) { close(near.re, at, name, 1e-6); close(near.im, 0, name, 1e-6); }
  }
});

test('производные: значения', () => table([
  ['diff(x^5,x)', 80, { x: 2 }], ['diff(x^5,x,2)', 160, { x: 2 }], ['diff(x^5,x,6)', 0, { x: 2 }], ['diff(x^5,x,0)', 32, { x: 2 }], ['diff(x^2,x)', 0, { x: 0 }], ['diff(3x,x)', 3, { x: 0 }], ['diff(5,x)', 0, { x: 1 }],
  ['diff(ln(x),x)', 0.5, { x: 2 }], ['diff(ln(x),x)', undefined, { x: -2 }], ['diff(abs(x),x)', -1, { x: -3 }], ['diff(abs(x),x)', undefined, { x: 0 }], ['diff(x^x,x)', 4 * (1 + log(2)), { x: 2 }],
  ['diff(cbrt(x),x)', 1 / 12, { x: -8 }], ['diff(x^(2/3),x)', -1 / 3, { x: -8 }], ['diff(sin(a*x),x,10)', -1024 * Math.sin(1), { x: 0.5, a: 2 }], ['diff(diff(x^2*y^3,x),y)', 24, { x: 1, y: 2 }], ['diff(log(2,x),x)', 1 / log(2), { x: 1 }],
  ['diff(int(sin(x),x),x)', Math.sin(1), { x: 1 }], ['diff(int(t^2,t,x,x^2),x)', 2 * 2 * 16 - 4, { x: 2 }], ['diff(e^x/x,x,3)', 2 * E * -1, { x: 1 }],
]));

// Центральная разность четвёртого порядка с проверкой, что шаг подходит.
// У огромных f разность тонет в округлении.
function slope(f, x) {
  if (Math.abs(f(x)) > 1e5) return NaN;
  const at = (h) => (8 * (f(x + h) - f(x - h)) - (f(x + 2 * h) - f(x - 2 * h))) / (12 * h);
  const p = at(1e-3), q = at(5e-4);
  return Math.abs(p - q) <= 1e-7 * Math.max(1, Math.abs(p)) ? q : NaN;
}
test('производные случайных выражений совпадают с разностной', () => {
  let compared = 0, undefinedCount = 0;
  check({
    seed: 200000, count: 1000, make: (r) => ({ e: randomExpression(r, { depth: r.int(1, 3), vars: ['x'], functions: A.FUNCTIONS }), x: r.real(-2, 3) }),
    show: ({ e, x }) => `${print(e)} при x=${x}`,
    test: ({ e, x }) => {
      const f = numeric.compile(e), want = slope((t) => f({ x: t }) ?? NaN, x);
      if (!Number.isFinite(want) || Math.abs(want) > 1e6) return;
      const got = numeric.value(A.diff(e, A.sym('x')), { x });
      if (got === undefined) { undefinedCount++; return; } // край ОДЗ внутри, где правило даёт 0·∞: arcsec(x/x), (|x|/x)′
      close(got, want, 'производная', 1e-5);
      compared++;
    },
  });
  if (!process.env.CALC_SEED) {
    assert.ok(compared > cases(400), `сравнений ${compared}`);
    assert.ok(undefinedCount <= compared * 0.02, `без ответа ${undefinedCount}`);
  }
});

test('определённые интегралы', () => table([
  ['int(x^2,x,0,3)', 9], ['int(x^2,x,3,0)', -9], ['int(x,x,2,2)', 0], ['int(sin(x),x,0,pi)', 2], ['int(|x-1|,x,0,3)', 2.5], ['int(sign(x-0.3),x,-1,1)', -0.6], ['int(a*x,x,0,b)', 6, { a: 3, b: 2 }], ['int(sin(100x),x,0,3)', (1 - Math.cos(300)) / 100],
  ['int(1/x^2,x,1,inf)', 1], ['int(e^(-x^2),x,-inf,inf)', sqrt(PI)], ['int(e^x,x,-inf,0)', 1], ['int(x^3*e^(-x),x,0,inf)', 6], ['int(1/sqrt(x),x,0,1)', 2], ['int(1/sqrt(x-1),x,1,2)', 2], ['int(ln(x),x,0,1)', -1], ['int(1/sqrt(1-x^2),x,-1,1)', PI], ['int(ln|x-0.3|,x,-1,1)', 1.3 * log(1.3) + 0.7 * log(0.7) - 2],
  ['int(int(x*y,x,0,1),y,0,2)', 1],
], {}, 1e-6));

test('расходящиеся и неопределённые интегралы — undefined, а не число', () => table([
  'int(1/x,x,-1,1)', 'int(1/x,x,-1,2)', 'int(1/(x-0.3),x,-1,1)', 'int(1/x,x,0,1)', 'int(1/(x-1),x,1,2)', 'int(1/(x-1),x,0,1)', 'int(1/x,x,1,inf)', 'int(1/x^2,x,-1,2)', 'int(1/(x-pi/3)^2,x,0,3)', 'int(tan(x),x,0,pi)',
  'int(sin(x),x,0,inf)', 'int(x,x,0,inf)', 'int(x^2,x,0,inf)', 'int(x^3,x,0,inf)', 'int(x^3+1,x,-inf,inf)', 'int(ln(x),x,-1,1)', 'int(x,x)', 'lim(x,x,0)',
].map((t) => [t, undefined])));

test('holds: уравнения, неравенства, системы', () => {
  for (const [text, env, want] of [
    ['x^2=4', { x: -2 }, true], ['x^2=4', { x: 2.001 }, false], ['x<2', { x: 2 }, false], ['x<=2', { x: 2 }, true], ['x>=2', { x: 1.9 }, false], ['x>1', { x: 2 }, true], ['sqrt(x)>-1', { x: -1 }, false],
    ['1/x=1/x', { x: 0 }, false], ['x+y=3;x-y=1', { x: 2, y: 1 }, true], ['x+y=3;x-y=1', { x: 1, y: 2 }, false], ['x=1000000', { x: 1000000.0001 }, true],
  ]) assert.equal(numeric.holds(parse(text), env), want, text);
  assert.ok(numeric.holds(parse('x^2+1=0'), { x: { re: 0, im: 1 } }, { complex: true }));
  assert.ok(numeric.holds(parse('sin(x)=1/2'), { x: 150 }, { angle: 'deg' }));
});

test('эталоны: numeric совпадает с функцией f и подтверждает корни', () => {
  for (const { text, f, roots } of equations) {
    const eq = parse(text), g = numeric.compile(A.sub(eq.l, eq.r));
    for (const r of roots) assert.ok(numeric.holds(eq, { x: r }), `${text}: x=${r}`);
    for (let x = -9.7; x < 10; x += 0.613) {
      const want = f(x), got = g({ x });
      if (Number.isFinite(want)) close(got, want, `${text} при x=${x}`, 1e-9);
      else assert.equal(got, undefined, `${text} при x=${x}`);
    }
  }
});
