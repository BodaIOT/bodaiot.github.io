'use strict';
// Генераторы этапа 3. Неверный или потерянный корень — падение; нерешённые считаются отдельно и сравниваются с порогом.
// Каждый ответ проверяется трижды: подстановкой, сверкой с корнями из построения и своим перебором по сетке.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { timed } = require('./time.js');
const { ast: A, parse, print, numeric } = Calc.core;
const { solve } = Calc.engine;
const { check, cases, randomExpression } = require('./gen/random.js');
const { makers } = require('./gen/equations.js');

const LIMITS = { linear: 0, quadratic: 0, polynomial: 0.01, rational: 0.01, fractions: 0.01, radical: 0.05, modulus: 0.05, exponential: 0.05, logarithmic: 0.05, trigonometric: 0.05, parametric: 0.05, mixed: 0.05 };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));

// Корни из ответа числами: серии — при k от −40 до 40
function numbers(result, env, options, turns = 40) {
  const out = [];
  for (const [i, row] of result.main.entries()) {
    if (result.when && !result.when[i].every((c) => numeric.holds(c, env, options))) continue; // условие у этого корня своё
    assert.equal(row.t, 'rel');
    assert.equal(A.key(row.l), 'x');
    const series = A.freeVars(row.r).includes('k');
    for (const k of series ? Array.from({ length: 2 * turns + 1 }, (_, i) => i - turns) : [0]) {
      const x = numeric.value(row.r, { ...env, k }, options);
      if (x !== undefined) out.push({ x, approx: !!row.approx, k, series });
    }
  }
  return out;
}

// Независимый поиск по сетке: только явная смена знака непрерывной функции.
function crossings(ast, env, options, reach) {
  const l = numeric.compile(ast.l, options), r = numeric.compile(ast.r, options);
  const f = (x) => { const e = { ...env, x }, a = l(e), b = r(e); return a === undefined || b === undefined ? NaN : a - b; };
  // точка, где обращается в ноль какой-нибудь знаменатель: cos x/(3x/(x + e)) = 0 при x = −e
  const hole = (x) => A.some(ast, (n) => { const below = n.t === 'div' ? n.b : n.t === 'pow' && numeric.value(n.n) < 0 ? n.x : null, d = below && Math.abs(numeric.value(below, { ...env, x }, options)); return d !== null && (d < 1e-9 || d > 1e9); }); // или бесконечен: 5/tan x = 0
  const out = [], n = 3000, step = (2 * reach) / n;
  let a = -reach + step * 0.317, fa = f(a);
  for (let i = 0; i < n; i++) {
    const b = a + step, fb = f(b);
    if (fa * fb < 0 && Math.min(Math.abs(fa), Math.abs(fb)) > 1e-9) {
      let [lo, hi, v] = [a, b, fa];
      for (let j = 0; j < 80; j++) { const m = (lo + hi) / 2, w = f(m); if (w * v > 0) { lo = m; v = w; } else hi = m; }
      if (Math.abs(f(lo)) < 1e-7 * Math.max(Math.abs(fa), Math.abs(fb)) && ![1e9, 1e6].some((k) => Number.isNaN(f(Math.round(lo * k) / k))) && !hole(lo)) out.push(lo); // корень вне ОДЗ: (x + 1)/(x(x + 1)) = −1
    }
    a = b; fa = fb;
  }
  return out;
}

function run(kind, seed, stats) {
  check({
    seed, count: 300, make: (r) => makers[kind](r), show: (t) => `${t.text}${t.angle === 'deg' ? ' (deg)' : ''} корни ${t.roots}`,
    test: (t) => {
      const ast = parse(t.text), options = { angle: t.angle || 'rad' }, env = t.env || {};
      const [result, ms] = timed(() => solve(ast, options));
      stats.slowest = Math.max(stats.slowest, ms);
      stats.total++;
      if (result.kind === 'failed') { stats.failed.push(t.text); return; }
      if (t.roots === null) return; // вырожденные значения параметров
      const shown = `ответ ${result.kind} ${result.main.map(print).join('; ')}`;
      if (result.kind === 'none') { assert.deepEqual(t.roots, [], shown); assert.deepEqual(crossings(ast, env, options, 10), [], shown); return; }
      assert.equal(result.kind, 'solutions', shown);
      if ((result.conditions || []).some((c) => !numeric.holds(c, env, options))) return; // ответ оговорён для других параметров
      const found = numbers(result, env, options);
      for (const { x, approx } of found) {
        const left = numeric.value(ast.l, { ...env, x }, options), right = numeric.value(ast.r, { ...env, x }, options);
        if (approx) { // 6 знаков: рядом обязан быть настоящий корень
          const h = 2e-6 * Math.max(1, Math.abs(x)), v = [x - h, x, x + h].map((y) => numeric.value(ast.l, { ...env, x: y }, options) - numeric.value(ast.r, { ...env, x: y }, options));
          assert.ok(v[0] * v[2] <= 0 || Math.abs(v[1]) < 1e-9, `${shown}: x = ${x} не корень`);
        } else { // края ОДЗ округляются, поэтому допускаем сдвиг в последнем знаке
          const ok = [x, x + 1e-13 * Math.max(1, Math.abs(x)), x - 1e-13 * Math.max(1, Math.abs(x))].some((y) => numeric.holds(ast, { ...env, x: y }, { ...options, tolerance: 1e-6 }));
          assert.ok(ok, `${shown}: x = ${x} не подходит, ${left} и ${right}`);
        }
        if (t.only) assert.ok(t.roots.some((y) => near(x, y, 1e-5)), `${shown}: лишний корень ${x}`);
      }
      const covered = (y) => found.some(({ x }) => near(x, y, 2e-6));
      for (const y of t.roots) {
        const list = t.period ? [y, y + t.period, y - t.period] : [y];
        for (const z of list) assert.ok(covered(z), `${shown}: потерян корень ${z}`);
      }
      const reach = t.period ? t.period : 10;
      const f = (x) => numeric.value(ast.l, { ...env, x }, options) - numeric.value(ast.r, { ...env, x }, options);
      // у кратного корня смена знака из-за округления бывает чуть в стороне, там функция неотличима от нуля
      const blurred = (y) => found.some(({ x }) => near(x, y, 1e-3) && Math.abs(f((x + y) / 2)) < 1e-11);
      for (const y of crossings(ast, env, options, reach)) assert.ok(covered(y) || blurred(y), `${shown}: перебором найден корень ${y}`);
      const values = found.filter((q) => q.k === 0).map((q) => q.x);
      if (!t.env) assert.equal(new Set(values.map((x) => x.toPrecision(9))).size, values.length, `${shown}: корень повторяется`);
      if (!t.env) assert.deepEqual(result.main.filter((r) => !A.freeVars(r.r).length).map((r) => numeric.value(r.r)), result.main.filter((r) => !A.freeVars(r.r).length).map((r) => numeric.value(r.r)).sort((a, b) => a - b), `${shown}: корни не по порядку`);
    },
  });
}

for (const [i, kind] of Object.keys(makers).entries()) {
  test(`уравнения: ${kind}`, () => {
    const stats = { total: 0, failed: [], slowest: 0 };
    run(kind, 700000 + i * 10000, stats);
    if (process.env.CALC_STATS) console.log(kind, 'всего', stats.total, 'не решено', stats.failed.length, 'дольше всего', Math.round(stats.slowest), 'мс', stats.failed.slice(0, 5));
    if (process.env.CALC_SEED) return;
    assert.ok(stats.failed.length <= cases(300) * LIMITS[kind], `не решено ${stats.failed.length}: ${stats.failed.slice(0, 5).join(' | ')}`);
    assert.ok(stats.slowest < 3000, `${Math.round(stats.slowest)} мс`);
  });
}

// Произвольные уравнения: корни заранее неизвестны, поэтому только подстановка и перебор. Нерешённых здесь может быть много.
test('уравнения: произвольные выражения', () => {
  const stats = { solutions: 0, none: 0, failed: 0, other: 0, slowest: 0, slow: '' };
  const functions = ['sin', 'cos', 'tan', 'arctan', 'arcsin', 'ln', 'exp', 'sinh', 'cosh'];
  check({
    seed: 860000 + Number(process.env.CALC_FUZZ || 0), count: 300,
    make: (r) => {
      for (;;) {
        const l = randomExpression(r, { depth: r.int(1, 3), vars: ['x'], functions }), right = r.chance(0.6) ? A.num(r.int(0, 5)) : randomExpression(r, { depth: r.int(0, 2), vars: ['x'], functions });
        if (A.freeVars(l).length && !A.some(l, (n) => n.t === 'fact') && !A.some(right, (n) => n.t === 'fact')) return A.rel('=', l, right);
      }
    },
    test: (ast) => {
      const [result, ms] = timed(() => solve(ast));
      if (ms > stats.slowest) { stats.slowest = ms; stats.slow = print(ast); }
      if (!(result.kind in stats)) { stats.other++; return; }
      stats[result.kind]++;
      if (result.kind === 'failed') return;
      const f = (x) => { const a = numeric.value(ast.l, { x }), b = numeric.value(ast.r, { x }); return a === undefined || b === undefined ? NaN : a - b; };
      const shown = `ответ ${result.kind} ${result.main.map(print).join('; ')}`;
      const found = result.kind === 'none' ? [] : numbers(result, {}, {}, 600); // у cos(27x) = 0 на [−10; 10] почти двести корней
      const skip = new Set((result.conditions || []).length ? found.filter(({ k, series }) => series && !result.conditions.every((c) => numeric.holds(c, { k }))) : []);
      const good = found.filter((t) => !skip.has(t) && Math.abs(t.x) < 1e150 && (t.x !== 0 || result.main.some((m) => print(m) === 'x=0' || A.freeVars(m.r).length))); // 3^1000 и 10^(−4096) в double не помещаются
      for (const { x } of good.filter((t) => Math.abs(t.k) <= 40)) {
        const h = 2e-6 * Math.max(0.5, Math.abs(x)), v = [x - h, x, x + h].map(f), top = Math.max(1, Math.abs(numeric.value(ast.l, { x }) || 0));
        const wide = [x - 1e-2 * Math.max(1e-3, Math.abs(x)), x + 1e-2 * Math.max(1e-3, Math.abs(x))].map(f).filter((y) => !Number.isNaN(y)).map(Math.abs);
        const fine = Array.from({ length: 401 }, (_, i) => f(x + (h * (i - 200)) / 200)).filter((y) => !Number.isNaN(y)); // рядом может быть край ОДЗ
        const smallest = Math.min(...fine.map(Math.abs));
        // корень вплотную к краю ОДЗ, √(x + 3,6 + lg x) = x: знак меняется между краем и соседней точкой
        const edge = () => {
          for (const y of [x - h, x + h]) {
            if (!Number.isNaN(f(y))) continue;
            let bad = y, fit = [x, x + h, x - h].find((z) => !Number.isNaN(f(z)));
            const far = f(fit);
            for (let i = 0; i < 100; i++) { const m = (bad + fit) / 2; if (Number.isNaN(f(m))) bad = m; else fit = m; }
            if (f(fit) * far <= 0 || Math.abs(x - fit) < 1e-13 * Math.max(1, Math.abs(x))) return true; // 3^(−32) − e в double не отличить от края
          }
          return false;
        };
        const ok = edge() || smallest < 1e-3 * Math.max(0, ...wide) || fine.some((y, i) => i && y * fine[i - 1] <= 0) || v.some((y) => Math.abs(y) < 1e-9 * top) || (wide.length && v.some((y) => Math.abs(y) < 1e-3 * Math.max(...wide)));
        assert.ok(ok, `${shown}: x = ${x} не корень, ${v}`);
      }
      for (const y of crossings(ast, {}, {}, 10)) {
        assert.ok(good.some(({ x }) => near(x, y, 2e-6) || (near(x, y, 1e-2) && Math.abs(f((x + y) / 2)) < 1e-11)), `${shown}: перебором найден корень ${y}`);
      }
    },
  });
  if (process.env.CALC_STATS) console.log(stats);
  if (!process.env.CALC_SEED) {
    assert.ok(stats.failed <= cases(300) * 0.2, JSON.stringify(stats));
    assert.ok(stats.slowest < 3000, `${stats.slow}: ${Math.round(stats.slowest)} мс`);
  }
});
