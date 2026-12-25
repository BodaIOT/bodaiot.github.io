'use strict';
// Случайные тригонометрические неравенства и их системы: ответ сверяется со знаком в точках и на границах,
// а уравнения с параметром под корнем и модулем — с корнями при числах вместо параметра.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { check, cases } = require('./gen/random.js');
const { timed } = require('./time.js');
const { line } = require('./line.js');
const { ast: A, parse, numeric } = Calc.core;
const { solve } = Calc.engine;

const OPS = ['>', '<', '>=', '<='];
const angle = (r) => { const k = r.pick(['', '', '2', '3']), c = r.pick(['', '', '+pi/6', '-pi/4', '+1']); return `${k}x${c}`; };
const level = (r) => r.pick(['0', '1/2', '-1/2', 'sqrt(2)/2', '-sqrt(3)/2', '1', '-1', '0.3', '2', '-1/3']);
const makers = {
  simple: (r) => `${r.pick(['sin', 'cos', 'tan', 'cot'])}(${angle(r)})${r.pick(OPS)}${level(r)}`,
  square: (r) => { const f = r.pick(['sin(x)', 'cos(x)', 'tan(x)']); return `${r.int(1, 3)}*${f}^2+${r.int(-4, 4)}*${f}+${r.int(-3, 3)}${r.pick(OPS)}0`.replace(/\+-/g, '-'); },
  mixed: (r) => `${r.int(1, 3)}*sin(${r.pick(['', '2'])}x)${r.pick(['+', '-'])}${r.int(1, 3)}*cos(x)${r.pick(OPS)}${r.int(-3, 3)}`,
  product: (r) => `${r.pick(['sin(x)', 'cos(x)', 'tan(x)'])}${r.pick(['*', '/'])}${r.pick(['sin(2x)', 'cos(2x)', 'cos(3x)', 'sin(x+1)'])}${r.pick(OPS)}0`,
  system: (r) => `${makers.simple(r)};${makers.simple(r)}`,
  range: (r) => { const a = r.int(-6, 4); return `${makers.simple(r)};x${r.pick(['>', '>='])}${a};x${r.pick(['<', '<='])}${a + r.int(1, 9)}`; },
};

for (const [i, kind] of Object.keys(makers).entries()) {
  test(`тригонометрические неравенства: ${kind}`, () => {
    const count = 60, failed = [];
    let slowest = 0;
    check({
      seed: 2100000 + i * 100000, count, show: (t) => t.text, make: (r) => ({ text: makers[kind](r), x: Array.from({ length: 120 }, () => r.real(-9, 9)) }),
      test: ({ text, x: points }) => {
        const ast = parse(text), [r, ms] = timed(() => solve(ast)), rows = ast.t === 'system' ? ast.rows : [ast], note = `${text}: ${line(r)}`;
        slowest = Math.max(slowest, ms);
        if (r.kind === 'failed') { failed.push(text); return; }
        assert.ok(['solutions', 'intervals', 'identity', 'none'].includes(r.kind), note);
        const turns = Array.from({ length: 61 }, (_, k) => k - 30), all = (q) => (q.t === 'system' ? q.rows : [q]);
        const edges = r.main.flatMap(all).flatMap((q) => turns.map((k) => numeric.value(q.r, { k })));
        const inside = (x) => {
          if (r.kind === 'none') return false;
          if (r.kind === 'solutions') return edges.some((e) => Math.abs(e - x) < 1e-9);
          if (r.kind === 'identity') return !edges.some((e) => Math.abs(e - x) < 1e-9);
          return r.main.some((q) => turns.some((k) => all(q).every((c) => { const e = numeric.value(c.r, { k }), d = x - e; return c.op === '=' ? Math.abs(d) < 1e-9 : Math.abs(d) < 1e-9 ? c.op.endsWith('=') : (c.op[0] === '>') === (d > 0); })));
        };
        const close = edges.filter((e) => Math.abs(e) < 9);
        for (const x of [...points, ...close.flatMap((e) => [e - 1e-3, e + 1e-3])]) {
          if (close.some((e) => Math.abs(e - x) < 2e-5)) continue;
          const sides = rows.map((q) => [numeric.value(q.l, { x }), numeric.value(q.r, { x })]);
          if (sides.some(([a, b]) => Math.abs(a - b) < 1e-8)) continue; // у кратной границы разница меньше погрешности: 2cos x·(sin x − 1) при sin x ≈ 1
          const want = rows.map((q, j) => { const [a, b] = sides[j]; return a !== undefined && b !== undefined && (q.op[0] === '>') === (a > b); });
          assert.equal(inside(x), want.every(Boolean), `${note}: x = ${x}`);
        }
        if (r.exact) for (const e of close) { // граница входит, когда нестрогие строки обращаются в равенство, а строгие верны
          const want = rows.map((q) => {
            const a = numeric.value(q.l, { x: e }), b = numeric.value(q.r, { x: e });
            if (a === undefined || b === undefined || Math.abs(a) > 1e8) return false;
            return Math.abs(a - b) < 1e-9 ? q.op.endsWith('=') : (q.op[0] === '>') === (a > b);
          });
          if (rows.some((q) => { const v = [e - 1e-7, e + 1e-7].map((x) => numeric.value(q.l, { x })); return v.some((y) => y === undefined || Math.abs(y) > 1e5); })) continue; // рядом полюс
          assert.equal(inside(e), want.every(Boolean), `${note}: граница ${e}`);
        }
      },
    });
    if (process.env.CALC_STATS) console.log(kind, 'не решено', failed.length, 'из', cases(count), failed.slice(0, 8), 'дольше всего', Math.round(slowest));
    if (!process.env.CALC_SEED) assert.ok(failed.length <= cases(count) * 0.05, failed.slice(0, 5).join(' | '));
  });
}

test('параметр под корнем и модулем: у каждого корня своё условие', () => {
  const linear = (r) => r.pick(['x+a', 'x-a', '2x+a', 'x+2a', 'a-x']);
  const failed = [];
  check({
    seed: 2900000, count: 25, show: (t) => t,
    make: (r) => r.pick([() => `sqrt(${linear(r)})=${r.pick(['x', 'x+1', '2x', 'x-2', '3-x'])}`, () => `sqrt(x+${r.int(1, 5)})=${linear(r)}`, () => `abs(${linear(r)})=${r.int(0, 4)}`, () => `sqrt(x^2+${r.int(1, 4)}a)=${r.pick(['x+1', 'x-2', '2x'])}`])(),
    test: (text) => {
      const ast = parse(text), r = solve(ast), note = `${text}: ${line(r)}`;
      if (r.kind === 'failed') { failed.push(text); return; }
      assert.equal(r.kind, 'solutions', note);
      for (const a of [-7.3, -2, -1, -0.6, -0.2, 0, 0.15, 0.7, 1, 2, 3.4, 9]) {
        if ((r.conditions || []).some((c) => !numeric.holds(c, { a }))) continue;
        const got = r.main.filter((_, i) => !r.when || r.when[i].every((c) => numeric.holds(c, { a }))).map((q) => numeric.value(q.r, { a })).filter((x) => x !== undefined);
        for (const x of got) assert.ok(numeric.holds(ast, { a, x }, { tolerance: 1e-6 }), `${note}: a = ${a}, лишний ${x}`);
        const [u, v] = [ast.l, ast.r].map((s) => numeric.compile(s)), f = (x) => { const e = { a, x }, [p, q] = [u(e), v(e)]; return p === undefined || q === undefined ? NaN : p - q; };
        for (let x = -30.0137, w = f(x); x < 30; x += 0.05) { // смена знака, которой нет в ответе
          const before = w;
          w = f(x + 0.05);
          if (before * w < 0) assert.ok(got.some((g) => g > x - 1e-6 && g < x + 0.05 + 1e-6), `${note}: a = ${a}, потерян около ${x}`);
        }
      }
    },
  });
  if (process.env.CALC_STATS) console.log('параметр: не решено', failed.length, failed.slice(0, 8));
  if (!process.env.CALC_SEED) assert.ok(failed.length <= cases(25) * 0.1, failed.join(' | '));
});
