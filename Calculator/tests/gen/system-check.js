'use strict';
// Генераторы этапа 4, системы. Неверное или потерянное решение — падение; нерешённые считаются отдельно.
// Проверки разложены по файлам system.*.gen.test.js, чтобы Node считал их параллельно.
// Каждое решение подставляется во все исходные строки, а пропущенные ищет свой метод Ньютона из случайных точек.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../load.js');
const { timed } = require('../time.js');
const { ast: A, parse, print, numeric } = Calc.core;
const { solve } = Calc.engine;
const { rng, check, cases, randomExpression } = require('./random.js');
const { systems, seek } = require('./systems.js');

const COUNT = { linear: 1000, trigonometric: 150 };
const LIMITS = { linear: 0, degenerate: 0, quadratic: 0.01, polynomial: 0.02, random: 0.02, rational: 0.02 }; // остальные 5 %
const near = (a, b, eps = 2e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
const step = (x) => (Math.abs(x) < 1e-3 ? 1e-5 : 2e-6) * (x && Math.abs(x) < 1e-3 ? Math.abs(x) : Math.max(1, Math.abs(x))); // показано 6 знаков
const shown = (r) => `ответ ${r.kind} ${r.main.map(print).join(' | ')}`;

// Решения из ответа числами: функция (свободные буквы, номера серий) → точка
const points = (result, options) => result.main.map((s, index) => {
  assert.equal(s.t, 'system');
  const f = s.rows.map((row) => { assert.equal(row.op, '='); return [A.key(row.l), numeric.compile(row.r, options), !!row.approx]; });
  const letters = A.freeVars(A.system(s.rows.map((row) => A.rel('=', row.r, 0))));
  return { letters, when: (e) => !result.when || result.when[index].every((c) => numeric.holds(c, e, options)), approx: f.some((x) => x[2]), powers: s.rows.map((row) => A.some(row.r, (n) => n.t === 'pow' && n.n.t !== 'num')), tiny: /10\^\(-\d{3}/.test(print(s)), at: (env) => Object.fromEntries(f.map(([k, g]) => [k, g(env)])) };
});
function covered(list, target, env, keys, integer, close = near) { // при каких-нибудь k и n решение совпадает с точкой
  return list.some((s) => {
    const ks = integer.filter((k) => s.letters.includes(k)), reach = ks.length > 1 ? 16 : 150;
    const go = (i, e) => (i === ks.length ? (() => { const p = s.at({ ...e, ...target }); return s.when({ ...e, ...target }) && keys.every((k) => p[k] !== undefined && close(p[k], target[k])); })() : Array.from({ length: 2 * reach + 1 }, (_, j) => j - reach).some((k) => go(i + 1, { ...e, [ks[i]]: k })));
    return go(0, env);
  });
}

// Мал ли определитель Якоби в точке: только там двойное решение размывается
function degenerate(ast, p, env, keys, options) {
  const f = ast.rows.slice(0, keys.length).map((q) => numeric.compile(A.sub(q.l, q.r), options)), h = 1e-5;
  const J = f.map((g) => keys.map((k) => (g({ ...env, ...p, [k]: p[k] + h }) - g({ ...env, ...p, [k]: p[k] - h })) / (2 * h)));
  return keys.length !== 2 || J.flat().some((v) => !(Math.abs(v) < 1e3)) || Math.abs(J[0][0] * J[1][1] - J[0][1] * J[1][0]) < 0.02;
}

function verify(ast, result, t, r, options = {}) {
  // параметров может не хватить: x + y + z = a, x − y = b, 2x + z = 1 решается только при a = 1 − b, и тогда неизвестны все буквы
  const wide = t.env && result.variables && result.variables.length > t.keys.length;
  const env = wide ? {} : t.env || {}, keys = wide ? result.variables.map(A.key) : t.keys;
  const note = shown(result);
  const found = seek(ast, keys, r, { options, env });
  if (result.kind === 'none') { assert.deepEqual(t.known, [], note); assert.deepEqual(found, [], `${note}: пропущено`); return; }
  assert.ok(!t.none, `${note}: решений нет`);
  assert.equal(result.kind, 'solutions', note);
  assert.deepEqual(result.variables.map(A.key), keys, note);
  if ((result.conditions || []).some((c) => A.freeVars(c).every((k) => k in env) && !numeric.holds(c, env, options))) return;
  const list = points(result, options), free = (result.free || []).map(A.key);
  if (t.free !== undefined) assert.equal(free.length, t.free, `${note}: свободных букв ${free}`);
  let good = 0;
  for (const s of list) for (let i = 0; i < (s.letters.length ? 13 : 1); i++) {
    const own = { ...env };
    for (const k of s.letters) if (!(k in own)) own[k] = result.integer.includes(k) ? [0, 1, -1, 2, -3, 5, 0, 4, -2][(i * (k === 'k' ? 1 : 2) + (k === 'k' ? 0 : 1)) % 9] : [0.7, -1.3, 2.6, 0.31, -0.2, 5.2, 1.9, -3.7, 0.9, -17.3, 14.9, -7.6, 8.7][i];
    const p = { ...env, ...s.at(own) };
    if (!s.when({ ...own, ...p })) continue;
    if (free.length && result.conditions && !result.conditions.every((c) => A.freeVars(c).some((k) => !s.letters.includes(k)) || numeric.holds(c, own, options))) continue;
    if (Object.values(p).includes(undefined)) { assert.ok(t.env || free.length || s.powers.includes(true), `${note}: не вычисляется`); continue; }
    good++;
    if (Object.values(p).some((v) => Math.abs(v) > 1e5 || (v && Math.abs(v) < 1e-12)) || s.tiny || keys.some((k, j) => p[k] === 0 && s.powers[j])) continue; // в double уже не проверить
    if (s.approx) { // 6 знаков: рядом обязано быть настоящее решение
      const fine = ast.rows.every((q) => { const d = (e) => { const [a, b] = [numeric.value(q.l, e, options), numeric.value(q.r, e, options)]; return a === undefined || b === undefined ? NaN : a - b; }; const v = [[0, 0], ...[1, 1e-3, 1e-5].flatMap((h) => [[h, h], [h, -h], [-h, h], [-h, -h]])].flatMap(([a, b]) => (keys.length > 2 ? [0, a, -a] : [0]).map((c) => d({ ...p, [keys[0]]: p[keys[0]] + a * step(p[keys[0]]), [keys[1]]: p[keys[1]] + b * step(p[keys[1]]), ...(keys[2] ? { [keys[2]]: p[keys[2]] + c * step(p[keys[2]]) } : {}) }))).filter((x) => !Number.isNaN(x)); return Math.min(...v) <= 1e-9 && Math.max(...v) >= -1e-9; });
      assert.ok(fine, `${note}: ${JSON.stringify(p)} не решение`);
    } else assert.ok(numeric.holds(ast, p, { ...options, tolerance: 1e-7 }), `${note}: ${JSON.stringify(p)} не решение`);
  }
  assert.ok(good || t.env || list.some((s) => s.powers.includes(true)), `${note}: ни одной точки`);
  for (const p of t.known) assert.ok(covered(list, p, env, keys, result.integer), `${note}: потеряно ${JSON.stringify(p)}`);
  for (const p of found) {
    if (result.integer.length && keys.some((k) => Math.abs(p[k]) > 15)) continue; // далеко, номера серий столько не перебираем
    if (covered(list, p, env, keys, result.integer)) continue;
    // у кратного решения Ньютон останавливается раньше: между точками уравнения неотличимы от нуля
    const blurred = covered(list, p, env, keys, result.integer, (a, b) => near(a, b, 1e-3) && ast.rows.every((q) => { const e = { ...env, ...p }, [u, v] = [numeric.value(q.l, e, options), numeric.value(q.r, e, options)]; return Math.abs(u - v) < 1e-9; })) && degenerate(ast, p, env, keys, options);
    assert.ok(blurred, `${note}: потеряно ${JSON.stringify(p)}`);
  }
  if (t.only && !free.length) assert.equal(list.length, t.known.length, note);
  if (!t.env && !free.length) { // без повторов
    const flat = list.map((s) => { const p = s.at({ k: 1, n: 2, m: 3 }); return keys.map((k) => String(p[k] && p[k].toPrecision(12))).join(); });
    assert.equal(new Set(flat).size, flat.length, `${note}: повторы`);
  }
}

exports.kinds = (...list) => { for (const [i, kind] of Object.keys(systems).entries()) {
  if (!list.includes(kind)) continue;
  test(`системы: ${kind}`, () => {
    const stats = { total: 0, failed: [], slowest: 0, slow: '' }, count = COUNT[kind] || 300;
    check({
      seed: 900000 + i * 20000, count, make: (r) => ({ ...systems[kind](r), r }), show: (t) => t.text,
      test: (t) => {
        const ast = parse(t.text), [result, ms] = timed(() => solve(ast));
        stats.total++;
        if (ms > stats.slowest) { stats.slowest = ms; stats.slow = t.text; }
        if (result.kind === 'failed') { stats.failed.push(t.text); return; }
        verify(ast, result, t, t.r);
      },
    });
    if (process.env.CALC_STATS) console.log(kind, 'всего', stats.total, 'не решено', stats.failed.length, 'дольше всего', Math.round(stats.slowest), 'мс', stats.slow, stats.failed.slice(0, 12));
    if (process.env.CALC_SEED) return;
    assert.ok(stats.failed.length <= cases(count) * (LIMITS[kind] ?? 0.05), `не решено ${stats.failed.length}: ${stats.failed.slice(0, 5).join(' | ')}`);
    assert.ok(stats.slowest < 3000, `${stats.slow}: ${Math.round(stats.slowest)} мс`);
  });
} };

// Произвольные системы: решения заранее неизвестны, нерешённых может быть много
exports.random = () => test('системы: произвольные выражения', () => {
  const stats = { solutions: 0, none: 0, failed: 0, other: 0, slowest: 0, slow: '' };
  const functions = ['sin', 'cos', 'ln', 'exp', 'arctan'];
  check({
    seed: 1400000 + Number(process.env.CALC_FUZZ || 0), count: 200,
    make: (r) => {
      const side = (d) => randomExpression(r, { depth: d, vars: ['x', 'y'], functions });
      for (;;) {
        const rows = [0, 1].map(() => A.rel('=', side(r.int(1, 2)), r.chance(0.5) ? A.num(r.int(0, 5)) : side(1))), ast = A.system(rows);
        if (A.freeVars(ast).length === 2 && rows.every((q) => A.freeVars(q).length) && !A.some(ast, (n) => n.t === 'fact')) return Object.assign(ast, { r });
      }
    },
    test: (ast) => {
      const r = ast.r, [result, ms] = timed(() => solve(ast));
      if (ms > stats.slowest) { stats.slowest = ms; stats.slow = print(ast); }
      if (!(result.kind in stats)) { stats.other++; return; }
      stats[result.kind]++;
      if (result.kind !== 'failed') verify(ast, result, { keys: ['x', 'y'], known: [] }, rng(r.int(1, 1e9)));
    },
  });
  if (process.env.CALC_STATS) console.log(stats);
  if (!process.env.CALC_SEED) {
    assert.ok(stats.failed <= cases(200) * 0.35, JSON.stringify(stats));
    assert.ok(stats.slowest < 3000, `${stats.slow}: ${Math.round(stats.slowest)} мс`);
  }
});
