'use strict';
// Анализ на случайных задачах. Истина — конечная разность, сама первообразная, квадратура или построение предела.
// Полный прогон: CALC_CASES=10 (1000 производных, 500 интегралов от производной, 400 определённых, 600 пределов, 200 задач с буквой; CALC_CASES=25 — 500).
// CALC_SHOW=1 печатает нерешённое. Неверных ответов не бывает ни одного, «не удалось решить» — не больше доли в LIMITS.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { ast: A, parse, print, numeric, precise } = Calc.core;
const { solve } = Calc.engine;
const { line } = require('./line.js');
const { check } = require('./gen/random.js');
const gen = require('./gen/calculus.js');

const LIMITS = { derivatives: 0, antiderivatives: 0.12, definite: 0.08, limits: 0.05, letters: 0.3 }; // доля нерешённых
const POINTS = [0.137, 0.41, 0.77, 1.31, 1.9, 2.6, 3.7, 5.3, -0.23, -0.59, -1.17, -1.8, -2.9, -4.6];
const near = (x, y, e) => x === y || Math.abs(x - y) <= e * Math.max(1, Math.abs(x), Math.abs(y));

function report(name, stats) {
  if (process.env.CALC_SHOW) console.log(`${name}: всего ${stats.total}, не решено ${stats.failed.length}\n${stats.failed.join('\n')}`);
  assert.ok(stats.failed.length <= LIMITS[name] * stats.total + 1, `${name}: не решено ${stats.failed.length} из ${stats.total}\n${stats.failed.join('\n')}`);
}
// Производная конечной разностью с уточнением; undefined, если числа ненадёжны
function slope(f, x) {
  const d = (h) => (f({ x: x + h }) - f({ x: x - h })) / (2 * h), r = (h) => (4 * d(h / 2) - d(h)) / 3;
  const h = 1e-2 * Math.max(0.05, Math.abs(x)), a = r(h / 2), b = r(h / 4), c = r(h / 8), best = (16 * c - b) / 15;
  return [a, b, c].every(Number.isFinite) && Math.abs(b - c) <= 1e-7 * Math.max(1, Math.abs(c)) && Math.abs(a - b) <= 1e-5 * Math.max(1, Math.abs(c)) ? best : undefined;
}

test('производные случайных функций против конечной разности', () => {
  const stats = { total: 0, failed: [] };
  check({ seed: 51000, count: 100, make: (r) => gen.func(r, 2), show: (t) => t, test(text) {
    let f;
    try { f = numeric.compile(parse(text)); } catch { return; }
    const truth = POINTS.filter((x) => precise(parse(text), { x })).map( // x^(tanh u) при x < 0: tanh u в double округляется до −1
     (x) => [x, slope(f, x)]).filter(([, y]) => y !== undefined);
    if (truth.length < 2) return;
    const r = solve(A.diff(parse(text), A.sym('x'), A.num(1))), note = `${text} → ${line(r)}`;
    stats.total++;
    if (r.kind === 'failed') { stats.failed.push(text); return; }
    assert.equal(r.kind, 'value', note);
    for (const node of [r.main[0], ...r.alt]) for (const [x, y] of truth) { const v = numeric.value(node, { x }); assert.ok(v !== undefined && near(v, y, 1e-5), `${note}: x = ${x}: ${v} вместо ${y}`); }
  } });
  report('derivatives', stats);
});

test('интеграл от производной случайной функции', () => {
  const stats = { total: 0, failed: [] };
  check({ seed: 52000, count: 50, make: (r) => gen.smooth(r, 2), show: (t) => t, test(text) {
    const F = parse(text), f = numeric.derivative(F, 'x'), G = numeric.compile(F), D = numeric.compile(f);
    const points = POINTS.filter((x) => [x, x + 1e-3].every((y) => Number.isFinite(G({ x: y })) && Number.isFinite(D({ x: y }))));
    if (points.length < 3) return;
    const r = solve(A.int(f, A.sym('x'))), note = `${text} → ${line(r)}`;
    stats.total++;
    if (r.kind === 'failed') { stats.failed.push(`${text}: ∫ ${print(f)}`); return; }
    assert.equal(r.kind, 'value', note);
    for (const node of [r.main[0], ...r.alt]) {
      const g = numeric.compile(node);
      for (const x of points) {
        const got = g({ x: x + 1e-3, C: 0 }) - g({ x, C: 0 }), want = G({ x: x + 1e-3 }) - G({ x }), size = 1e-10 * Math.max(1, Math.abs(g({ x, C: 0 })), Math.abs(G({ x })));
        assert.ok(Math.abs(got - want) <= 1e-7 * Math.abs(want) + size, `${note}: x = ${x}: ${got} вместо ${want}`);
      }
    }
  } });
  report('antiderivatives', stats);
});

test('определённые интегралы против квадратуры', () => {
  const stats = { total: 0, failed: [] };
  check({ seed: 53000, count: 40, make: gen.integrand, show: (t) => `int(${t.f},x,${t.a},${t.b})`, test({ f, a, b }) {
    const text = `int(${f},x,${a},${b})`, ast = parse(text), r = solve(ast), note = `${text} → ${line(r)}`, want = numeric.value(ast);
    stats.total++;
    if (r.kind === 'failed') { stats.failed.push(text); return; }
    if (want === undefined) { // квадратура не сошлась: расходится, функции нет на части отрезка или у края растёт, как 1/√x
      if (r.kind === 'value') stats.unclear = (stats.unclear || 0) + 1;
      assert.ok(['diverges', 'undefined'].includes(r.kind) || /sqrt|\^\(-/.test(f), note);
      return;
    }
    assert.equal(r.kind, 'value', `${note}, квадратура ${want}`);
    assert.ok(near(numeric.value(r.main[0]), want, 2e-6), `${note}, квадратура ${want}`);
  } });
  report('definite', stats);
});

test('пределы, известные из построения', () => {
  const stats = { total: 0, failed: [] };
  check({ seed: 54000, count: 60, make: gen.limit, show: (t) => t.text, test({ text, value }) {
    const r = solve(parse(text)), note = `${text} → ${line(r)}, должно быть ${value}`;
    stats.total++;
    if (r.kind === 'failed') { stats.failed.push(text); return; }
    if (value === 'none') { assert.equal(r.kind, 'nolimit', note); return; }
    if (value === 'undefined') { assert.equal(r.kind, 'undefined', note); return; }
    assert.equal(r.kind, 'value', note);
    assert.ok(near(numeric.value(r.main[0]), value, 1e-9), note);
  } });
  report('limits', stats);
});

// Одно из чисел задачи заменено буквой a. При каждом её значении ответ обязан совпасть с квадратурой или с построенным пределом
test('ответ с буквой верен при каждом её значении', () => {
  const stats = { total: 0, failed: [] };
  const make = (r) => {
    const known = r.chance(0.4) ? gen.limit(r) : null, q = known ? null : gen.integrand(r), text = known ? known.text : `int(${q.f},x,${q.a},${q.b})`;
    const spots = [...text.matchAll(/(?<![\d./^a-z])\d+(?![\d.])/g)].filter((m) => !/root\($/.test(text.slice(0, m.index)));
    if (!spots.length) return { text: 'int(a,x,0,1)', values: [2] };
    const m = r.pick(spots), rest = text.slice(m.index + m[0].length);
    return { text: `${text.slice(0, m.index)}a${/^[a-z(]/.test(rest) ? '*' : ''}${rest}`, known, values: known ? [Number(m[0])] : [-3, -1, -0.5, 0, 0.5, 1, 2, 3.5] };
  };
  check({ seed: 55000, count: 20, make, show: (t) => t.text, test({ text, known, values }) {
    const ast = parse(text), r = solve(ast), note = `${text} → ${line(r)}`;
    stats.total++;
    if (r.kind === 'failed') { stats.failed.push(text); return; }
    for (const a of values) {
      const fit = r.kind === 'cases' ? r.cases.filter((c) => c.on.some((q) => numeric.holds(q, { a }))) : [{ result: r }];
      assert.equal(fit.length, 1, `${note}: a = ${a}`);
      const own = fit[0].result;
      if (!(own.conditions || []).every((c) => numeric.holds(c, { a }))) continue;
      const got = own.kind === 'value' ? numeric.value(own.main[0], { a }) : own.kind === 'nolimit' ? 'none' : own.kind;
      if (got === undefined) continue; // при этом a в ответе ноль под дробью или ln 0: он ничего не обещает
      const want = known ? known.value : numeric.value(ast, { a });
      if (want === undefined) { assert.ok(typeof got === 'string' || /sqrt|\^\(-|ln/.test(text), `${note}: a = ${a}, квадратура не сошлась`); continue; }
      assert.ok(typeof want === 'string' ? got === want : typeof got === 'number' && near(got, want, 2e-6), `${note}: a = ${a}: ${got} вместо ${want}`);
    }
  } });
  report('letters', stats);
});
