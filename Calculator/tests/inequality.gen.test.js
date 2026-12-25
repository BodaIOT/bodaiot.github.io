'use strict';
// Генераторы этапа 4, неравенства. Каждый ответ сверяется с исходными строками в точках: равномерно, у каждой границы
// с обеих сторон и на самой границе. Для границ значение считается точно, поэтому строгие и нестрогие знаки различаются.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { ast: A, parse, print, numeric } = Calc.core;
const { solve } = Calc.engine;
const { check, cases, randomExpression } = require('./gen/random.js');
const { inequalities } = require('./gen/systems.js');

const shown = (r) => `ответ ${r.kind} ${r.main.map(print).join(' | ')}`;
const inside = (result, x) => { // принадлежит ли точка ответу
  if (result.kind === 'none') return false;
  if (result.kind === 'identity') return result.main.every((c) => numeric.holds(c, { x }));
  return result.main.some((c) => numeric.holds(c, { x }));
};
// Верны ли исходные строки: true, false или null, если double не различает стороны
function truth(rows, x) {
  let sure = true;
  for (const q of rows) {
    const l = numeric.estimate(q.l, { x }), r = numeric.estimate(q.r, { x });
    if (!l || !r) return false;
    const d = l.v - r.v, e = 10 * (l.e + r.e) + 1e-11 * Math.max(1, Math.abs(l.v), Math.abs(r.v));
    if (!(Math.abs(d) > e)) { sure = false; continue; }
    if (q.op === '=' || (q.op[0] === '<') !== d < 0) return false;
  }
  return sure || null;
}
const GRID = Array.from({ length: 81 }, (_, i) => -20.137 + i * 0.5031).concat([-1e3, 1e3, -87.3, 91.7, 0.0013, -0.0017]);
function bounds(result) {
  const out = [];
  A.some(A.system(result.main), (n) => { if (n.t === 'rel') out.push({ x: numeric.value(n.r), node: n.r, approx: !!(n.approx || n.r.approx), row: n }); return false; });
  return out;
}
// Не определена ли строка в самой точке: знаменатель, аргумент логарифма, основание отрицательной степени обращаются в ноль
function hole(row, x) {
  const h = 1e-9 * (Math.abs(x) || 1); // у нуля значение растёт вместе с расстоянием, у остальных чисел почти не меняется
  const zero = (a) => [-h, h].some((d) => Math.abs(numeric.value(a, { x: x + 10 * d }) / numeric.value(a, { x: x + d })) > 1.5);
  return A.some(row, (n) => (n.t === 'div' && zero(n.b)) || (n.t === 'log' && (zero(n.x) || zero(n.base) || zero(A.sub(n.base, 1)))) || (n.t === 'fn' && n.name === 'ln' && zero(n.x)) || (n.t === 'pow' && numeric.value(n.n, { x }) < 0 && zero(n.x)));
}
function onEdge(q, row, x) { // q — строка с подставленной границей
  if (hole(row, x)) return false;
  let l = numeric.estimate(q.l), r = numeric.estimate(q.r);
  if (!l || !r) return false;
  if (![l.v, l.e, r.v, r.e].every(Number.isFinite)) { // край области корня: в double подкоренное может стать −1e−16
    const h = 1e-12 * Math.max(1, Math.abs(x)), t = [x - h, x + h].find((y) => numeric.value(A.sub(row.l, row.r), { x: y }) !== undefined);
    if (t === undefined) return null;
    const d = numeric.value(A.sub(row.l, row.r), { x: t });
    return Math.abs(d) < 1e-3 ? null : (q.op[0] === '<') === d < 0 && q.op !== '=';
  }
  const d = l.v - r.v;
  if (Math.abs(d) <= 10 * (l.e + r.e) + 1e-10 * Math.max(1, Math.abs(l.v), Math.abs(r.v))) return q.op.includes('=');
  // log(9,3 − x) у самого края ОДЗ: соседние числа double дают разные знаки
  if ([-4e-15, 4e-15].some((h) => { const y = numeric.value(A.sub(row.l, row.r), { x: x + h * Math.abs(x) }); return y === undefined || y * d < 0; })) return null;
  return q.op !== '=' && (q.op[0] === '<') === d < 0;
}
function verify(ast, result) {
  const rows = ast.t === 'system' ? ast.rows : [ast], note = shown(result);
  assert.ok(['solutions', 'intervals', 'identity', 'none'].includes(result.kind), note);
  const edges = bounds(result), near = (x) => edges.some((b) => Math.abs(b.x - x) <= 2e-6 * Math.max(1, Math.abs(x)));
  const points = [...GRID];
  for (const { x } of edges) for (const d of [1e-5, 1e-3, 0.03, 0.4]) points.push(x - d * Math.max(1, Math.abs(x)), x + d * Math.max(1, Math.abs(x)));
  for (const x of points) {
    if (near(x)) continue;
    const want = truth(rows, x);
    if (want !== null) assert.equal(inside(result, x), want, `${note}: x = ${x}`);
  }
  for (const b of edges) { // сама граница: в ответ входит тогда и только тогда, когда строки верны
    if (b.approx || edges.some((o) => (o.x || b.x) && Math.abs(o.x - b.x) < 1e-9 && o !== b && print(o.node) !== print(b.node)) || (b.x && Math.abs(b.x) < 1e-9) || print(b.node).length > 30) continue; // 10^(−e⁴): сравнение в double таких чисел не различает
    const put = (a) => (a.t === 'sym' ? b.node : A.map(a, put)), at = rows.map(put);
    const verdicts = at.map((q, i) => onEdge(q, rows[i], b.x));
    if (verdicts.includes(false)) assert.equal(inside(result, b.x), false, `${note}: граница ${print(b.node)}`);
    else if (!verdicts.includes(null)) assert.equal(inside(result, b.x), true, `${note}: граница ${print(b.node)}`);
  }
}

for (const [i, kind] of Object.keys(inequalities).entries()) {
  test(`неравенства: ${kind}`, () => {
    const stats = { total: 0, failed: [], slowest: 0, slow: '' }, count = 120;
    check({
      seed: 1500000 + i * 10000, count, make: (r) => inequalities[kind](r), show: (t) => t,
      test: (text) => {
        const ast = parse(text), start = performance.now(), result = solve(ast), ms = performance.now() - start;
        stats.total++;
        if (ms > stats.slowest) { stats.slowest = ms; stats.slow = text; }
        if (result.kind === 'failed') { stats.failed.push(text); return; }
        if (!A.freeVars(ast).length) return; // 0x < 5 пишется без x
        verify(ast, result);
      },
    });
    if (process.env.CALC_STATS) console.log(kind, 'всего', stats.total, 'не решено', stats.failed.length, 'дольше всего', Math.round(stats.slowest), 'мс', stats.slow, stats.failed.slice(0, 8));
    if (process.env.CALC_SEED) return;
    assert.ok(stats.failed.length <= cases(count) * 0.02, `не решено ${stats.failed.length}: ${stats.failed.slice(0, 5).join(' | ')}`);
    assert.ok(stats.slowest < 3000, `${stats.slow}: ${Math.round(stats.slowest)} мс`);
  });
}

test('неравенства: произвольные выражения', () => {
  const stats = { intervals: 0, solutions: 0, identity: 0, none: 0, failed: 0, undefined: 0, slowest: 0, slow: '' };
  const functions = ['arctan', 'arcsin', 'ln', 'exp', 'sinh', 'tanh', 'arccos'];
  check({
    seed: 1700000 + Number(process.env.CALC_FUZZ || 0), count: 250,
    make: (r) => {
      for (;;) {
        const l = randomExpression(r, { depth: r.int(1, 3), vars: ['x'], functions }), right = r.chance(0.7) ? A.num(r.int(0, 5)) : randomExpression(r, { depth: r.int(0, 2), vars: ['x'], functions }), ast = A.rel(r.pick(['<', '>', '<=', '>=']), l, right);
        if (A.freeVars(ast).length && !A.some(ast, (n) => n.t === 'fact')) return ast;
      }
    },
    test: (ast) => {
      const start = performance.now(), result = solve(ast), ms = performance.now() - start;
      if (ms > stats.slowest) { stats.slowest = ms; stats.slow = print(ast); }
      stats[result.kind]++;
      if (result.kind !== 'failed' && result.kind !== 'undefined') verify(ast, result);
    },
  });
  if (process.env.CALC_STATS) console.log(stats);
  if (!process.env.CALC_SEED) {
    assert.ok(stats.failed <= cases(250) * 0.1, JSON.stringify(stats));
    assert.ok(stats.slowest < 3000, `${stats.slow}: ${Math.round(stats.slowest)} мс`);
  }
});
