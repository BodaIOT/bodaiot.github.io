'use strict';
// Повышенная точность (core/precise.js) и упрощение кратных углов. Числа-эталоны взяты из рядов и справочников,
// а не из калькулятора; случайные выражения сверяются с numeric и с тождествами, которые известны заранее.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { ast: A, parse, print, numeric, precise } = Calc.core;
const { solve } = Calc.engine;
const { check, cases } = require('./gen/random.js');
const { line } = require('./line.js');

const PRECISE = [
  ['pi', Math.PI], ['e', Math.E], ['ln(2)', Math.LN2],
  ['10^8*(sqrt(10^14+1)-10^7)', 5 - 1.25e-14], // √(n² + 1) − n = 1/(2n) − 1/(8n³) + …
  ['sqrt(10^20+1)-10^10', 5e-11], ['sqrt(10^40+1)-sqrt(10^40-1)', 1e-20], ['ln(1+10^(-30))', 1e-30], ['10^30*(e^(10^(-30))-1)', 1], ['pi/2-arctan(10^30)', 1e-30],
  ['sin(10^22)', -0.8522008497671888], ['cos(10^22)', 0.5232147853951389], // известный пример трудного приведения угла
  ['e^(pi*sqrt(163))-262537412640768744', -7.49927402801814e-13], // число Рамануджана
  ['(1+10^(-15))^(10^15)', Math.E * (1 - 5e-16)], ['cosh(50)-sinh(50)', Math.exp(-50)], ['arcsin(1)', Math.PI / 2], ['arccos(-1)', Math.PI], ['artanh(1-10^(-20))', Math.log(2e20) / 2],
  ['(-8)^(1/3)', -2], ['root(5,-32)', -2], ['(-8)^(2/3)', 4], ['20!/(18!)', 380], ['200+10%', 200.1], ['2 1/2', 2.5],
];
test('повышенная точность: эталоны', () => {
  for (const [text, want] of PRECISE) {
    const r = precise(parse(text));
    assert.ok(Math.abs(r.v - want) <= 1e-14 * Math.abs(want) + r.e, `${text}: ${r.v} вместо ${want}`);
    assert.ok(r.e <= 1e-15 * Math.abs(want) * 4, `${text}: погрешность ${r.e}`);
  }
  for (const text of ['1/0', 'ln(0)', 'ln(-1)', 'sqrt(-4)', '0^0', 'arcsin(2)', 'arcosh(1/2)', '(-1)!', 'x', 'root(4,-16)', 'csch(0)']) assert.equal(precise(parse(text)), undefined, text);
  for (const text of ['i', 'int(x,x)', '1/(sqrt(2)^2-2)', '(sqrt(2)^2-2)^0', 'e^(10^6)']) assert.ok(Number.isNaN(precise(parse(text)).v), text); // не знает и не выдумывает
  assert.ok(Math.abs(precise(parse('(sqrt(2)-1)^200'), {}, { far: true }).v / (Math.SQRT2 - 1) ** 200 - 1) < 1e-12);
  assert.ok(Math.abs(precise(parse('sin(30)'), {}, { angle: 'deg' }).v - 0.5) < 1e-15);
});

test('повышенная точность совпадает с numeric там, где double хватает', () => {
  // у numeric погрешность — оценка, поэтому допуск с запасом
  check({
    seed: 4100000, count: 6000, show: ({ node, env }) => `${print(node)} при ${JSON.stringify(env)}`,
    make: (r) => {
      const x = A.sym('x'), leaf = () => (r.chance(0.5) ? x : A.num(r.real(0, 4).toFixed(3))), f = (u) => A.fn(r.pick(A.FUNCTIONS), u);
      const node = r.pick([() => f(leaf()), () => A.add(f(leaf()), A.neg(f(leaf()))), () => A.mul(f(leaf()), f(leaf())), () => A.div(leaf(), f(leaf())), () => A.pow(f(leaf()), A.div(r.int(1, 5), r.int(1, 4))), () => A.root(f(leaf()), r.int(2, 5)), () => A.log(leaf(), f(leaf()))])();
      return { node, env: { x: r.real(-3, 5) } };
    },
    test: ({ node, env }) => {
      const p = precise(node, env), q = numeric.estimate(node, env);
      if (!p || !q) { assert.equal(p, q); return; }
      if (Number.isNaN(p.v) || !Number.isFinite(q.v)) return;
      assert.ok(Math.abs(p.v - q.v) <= 40 * q.e + p.e, `${p.v} и ${q.v} ± ${q.e}`);
    },
  });
});

test('вычитание почти равных чисел: ответ есть, цифры верны', () => {
  const rows = [
    ['10^8*(sqrt(10^14+1)-10^7)', 5], ['sin(10^22)', -0.852201], ['cos(10^22)', 0.523215], ['e^(pi*sqrt(163))-262537412640768744', -7.499274e-13], ['sqrt(10^20+1)-10^10', 5e-11],
    ['(sqrt(2)-1)^40', 4.886215e-16], ['(1+10^(-15))^(10^15)', 2.718282], ['sqrt(10^40+1)-sqrt(10^40-1)', 1e-20], ['10^30*(e^(10^(-30))-1)', 1], ['e^(pi*sqrt(163))', 2.625374e17],
  ];
  for (const [text, want] of rows) {
    const r = solve(parse(text)), forms = [...r.main, ...r.alt].filter((a) => a.approx);
    assert.equal(r.kind, 'value', text);
    assert.ok(forms.length && Math.abs(numeric.value(forms.at(-1)) - want) <= 1e-6 * Math.abs(want), `${text}: ${line(r)}`);
  }
  assert.equal(solve(parse('e^(pi*sqrt(163))<262537412640768744')).kind, 'identity');
  assert.equal(solve(parse('e^(pi*sqrt(163))=262537412640768744')).kind, 'none');
  assert.equal(solve(parse('sqrt(10^14+1)-10^7>5/10^8')).kind, 'none');
  // найдено этим этапом: основание, известное в double неточно, давало 3,035
  assert.ok(Math.abs(numeric.value(solve(parse('(1+10^(-9))^(10^10)')).main[0]) - Math.exp(10)) < 0.1);
});

test('√(n² + m) − n при больших n: сверка с разложением', () => {
  check({
    seed: 4200000, count: 150, show: (t) => t.text,
    make: (r) => { const k = r.int(8, 25), m = r.int(1, 99); return { text: `10^${k}*(sqrt(10^${2 * k}+${m})-10^${k})`, want: m / 2 }; },
    test: ({ text, want }) => { const r = solve(parse(text)); assert.equal(r.kind, 'value'); assert.ok(Math.abs(numeric.value([...r.main, ...r.alt].at(-1)) - want) < 1e-5 * want, line(r)); },
  });
});

// ---- Кратные углы ----

test('кратные углы сворачиваются в число', () => {
  const rows = [
    ['sin(3x)/sin(x)-cos(3x)/cos(x)', '2'], ['sin(2x)/sin(x)-2cos(x)', '0'], ['(sin(5x)cos(4x)-cos(5x)sin(4x))/sin(x)', '1'], ['cos(4x)+8sin(x)^2*cos(x)^2', '1'], ['tan(x)*cot(x)', '1'],
    ['sin(x)^4+cos(x)^4+sin(2x)^2/2', '1'], ['sin(5x)/sin(x)-cos(5x)/cos(x)', '4*cos(2*x)'], ['4sin(x)^3-3sin(x)+sin(3x)', '0'], ['tan(2x)-2tan(x)/(1-tan(x)^2)', '0'],
    ['(sin(x)+sin(3x)+sin(5x))/(cos(x)+cos(3x)+cos(5x))', 'tan(3*x)'], ['cos(x)cos(2x)cos(4x)*8sin(x)', 'sin(8*x)'], ['sin(x+y)*sin(x-y)-sin(x)^2+sin(y)^2', '0'], ['sin(6x)/sin(2x)-cos(6x)/cos(2x)', '2'],
  ];
  for (const [text, want] of rows) assert.equal(print(solve(parse(text)).main[0]), want, text);
});

test('случайные тождества кратных углов', () => {
  const failed = [];
  check({
    seed: 4300000, count: 60, show: (t) => t.text,
    make: (r) => {
      const n = r.int(2, 6), m = r.int(1, 5), c = r.int(-4, 5), u = r.pick(['x', '2x', 'x+y']);
      const s = (f, k) => `${f}(${k}(${u}))`;
      return r.pick([
        () => ({ text: `(${s('sin', n + 1)}*${s('cos', n)}-${s('cos', n + 1)}*${s('sin', n)})/${s('sin', 1)}+(${c})`, want: 1 + c }),
        () => ({ text: `${s('sin', n)}^2+${s('cos', 2 * n)}/2+(${c})`, want: 0.5 + c }),
        () => ({ text: `(${s('sin', n + m)}-${s('sin', n)}*${s('cos', m)})/(${s('cos', n)}*${s('sin', m)})+(${c})`, want: 1 + c }),
        () => ({ text: `(${s('cos', n)}*${s('cos', m)}*2-${s('cos', n + m)})/${s('cos', n - m)}+(${c})`, want: 1 + c }),
        () => ({ text: `${s('sin', 3)}/${s('sin', 1)}+4${s('sin', 1)}^2+(${c})`, want: 3 + c }),
      ])();
    },
    test: ({ text, want }) => {
      const r = solve(parse(text)), v = r.kind === 'value' ? r.main[0] : null;
      if (!v || A.freeVars(v).length) { failed.push(text); if (v) assert.ok(Math.abs(numeric.value(v, { x: 0.71, y: 0.33 }) - want) < 1e-6, print(v)); return; }
      assert.ok(Math.abs(numeric.value(v) - want) < 1e-9, print(v));
    },
  });
  if (process.env.CALC_STATS) console.log('кратные углы: не свёрнуто', failed.length, failed.slice(0, 5));
  if (!process.env.CALC_SEED) assert.ok(failed.length <= cases(60) * 0.05, failed.slice(0, 5).join(' | '));
});
