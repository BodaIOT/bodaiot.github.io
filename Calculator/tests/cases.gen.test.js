'use strict';
// Разбор случаев по букве: при каждом числе вместо буквы подходит ровно один случай, и его ответ совпадает с исходной
// строкой. Истина считается прямо в точках (core.numeric), решатель в сверке не участвует. Числа берём и на границах
// случаев, и целые: там ответ меняется. «Не удалось решить» допустимо у немногих.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { ast: A, parse, print, numeric } = Calc.core;
const { solve } = Calc.engine;
const { line } = require('./line.js');
const TIMES = Number(process.env.CALC_CASES) || 1;

const rowsOf = (q) => (q.t === 'system' ? q.rows : [q]);
const near = (x, y, e = 1e-6) => Math.abs(x - y) <= e * Math.max(1, Math.abs(x), Math.abs(y));
const all = (list, env) => (list || []).every((q) => numeric.holds(q, env));

// Ответ при данных буквах: { kind, main } или null, если условия не выполнены
function choose(r, env, note) {
  if (r.kind === 'cases') {
    const fit = r.cases.filter((c) => c.on.some((q) => numeric.holds(q, env)));
    assert.equal(fit.length, 1, `${note}: подходящих случаев при ${JSON.stringify(env)}`);
    r = fit[0].result;
  }
  if (!all(r.conditions, env)) return null; // про такие буквы ответ ничего не говорит
  if (r.variables) { // параметр не свободен: x = 0, a = 0
    const main = r.main.filter((q) => numeric.holds(q.rows[1], env)).map((q) => q.rows[0]);
    return { kind: main.length ? 'solutions' : 'none', main };
  }
  return { kind: r.kind, main: r.main.filter((_, i) => all(r.when?.[i], env)) };
}

function compare(text, values, stats) {
  const row = parse(text), r = solve(row), key = 'x', note0 = `${text} → ${line(r)}`;
  stats.total++;
  if (r.kind === 'failed') { stats.failed.push(text); return; }
  assert.ok(['cases', 'solutions', 'intervals', 'identity', 'none'].includes(r.kind), note0);
  if (r.kind === 'cases') { stats.split++; assert.deepEqual(structuredClone(r), r, note0); }
  if (r.kind === 'intervals' && A.key(r.variable) !== key) { stats.failed.push(text); return; }
  const l = numeric.compile(row.l), g = numeric.compile(row.r), extra = [];
  // границы случаев и точки рядом с ними
  if (r.kind === 'cases' && values.length && Object.keys(values[0]).length === 1) {
    const param = Object.keys(values[0])[0];
    for (const c of r.cases) for (const q of c.on.flatMap(rowsOf)) { const v = numeric.value(q.r); extra.push({ [param]: v - 1e-3 }, { [param]: v + 1e-3 }); if (Number(v.toFixed(4)) === v) extra.push({ [param]: v }); }
  }
  for (const env of [...values, ...extra]) {
    const note = `${note0}, ${JSON.stringify(env)}`, own = choose(r, env, note0);
    if (!own) continue;
    const { kind, main } = own, value = (q) => numeric.value(q.r, env), edges = main.flatMap(rowsOf).map(value);
    if (r.kind === 'cases') for (const x of edges) assert.ok(Number.isFinite(x), note);
    const has = (x) => (kind === 'identity' ? !edges.some((e) => near(e, x)) : kind === 'none' ? false : main.some((q) => (q.op === '=' ? near(value(q), x) : numeric.holds(q, { ...env, x }))));
    const f = (x) => { const a = l({ ...env, x }), b = g({ ...env, x }); return a === undefined || b === undefined ? NaN : a - b; };
    if (row.op === '=') for (const x of edges) if (kind === 'solutions' && x !== undefined) assert.ok(numeric.holds(row, { ...env, x }, { tolerance: 1e-6 }), `${note}: лишний ${x}`);
    let before = NaN, hits = 0;
    for (let i = 0; i <= 900; i++) {
      const x = -18.0317 + i * 0.0401, d = f(x);
      stats.points++;
      if (row.op === '=') {
        const zero = Math.abs(d) < 1e-12 * Math.max(1, Math.abs(l({ ...env, x })));
        if (zero) hits++;
        if (kind === 'intervals' || kind === 'identity') assert.equal(has(x), zero, `${note}: x = ${x}`);
        else {
          assert.ok(!zero || has(x), `${note}: x = ${x}`);
          if (before * d < 0 && !main.some((q) => value(q) > x - 0.0402 && value(q) < x + 1e-9)) {
            let [lo, hi] = [x - 0.0401, x];
            for (let j = 0; j < 60; j++) { const m = (lo + hi) / 2; if (f(m) * before > 0) lo = m; else hi = m; }
            assert.ok(!(Math.abs(f(lo)) < 1e-6 && Math.abs(f(hi)) < 1e-6), `${note}: потерян ${lo}`);
          }
        }
        before = d;
      } else if (!edges.some((e) => near(e, x, 1e-9)) && !(Math.abs(d) < 1e-9)) assert.equal(has(x), row.op[0] === '>' ? d > 0 : d < 0, `${note}: x = ${x}`);
    }
    assert.ok(hits < 3 || kind === 'intervals' || kind === 'identity', note);
  }
}
const report = (name, s, share) => {
  if (process.env.CALC_SHOW) console.log(`${name}: ${s.total}, со случаями ${s.split}, точек ${s.points}, не решено ${s.failed.length}: ${s.failed.join(' ; ')}`);
  assert.ok(s.failed.length <= share * s.total, `${name}: не решено ${s.failed.length} из ${s.total}: ${s.failed.join(' ; ')}`);
};
const fresh = () => ({ total: 0, split: 0, points: 0, failed: [] });
const ONE = [-6.3, -4, -3, -2.2, -2, -1.5, -1, -0.5, -0.13, 0, 0.13, 0.5, 1, 1.5, 2, 2.2, 3, 4, 6.3].map((a) => ({ a }));
const run = (name, texts, share, values = ONE, step = 1) => test(name, () => {
  const stats = fresh();
  texts.forEach((text, i) => { if (TIMES > 1 || i % step === 0) compare(text, values, stats); });
  report(name, stats, share);
});

const inner = ['x', 'x-1', 'x-a', '2x+1', 'x+a', 'a*x', 'a*x-1'], sides = ['x', 'a', 'x+a', 'a*x', '1-x', '2x-a', '2'];
run('случаи: модуль с одной буквой', inner.flatMap((u) => sides.map((v) => `abs(${u})=${v}`)).filter((t) => t.includes('a', 4) && /a/.test(t.replaceAll('abs', ''))), 0.05, ONE, 2);
run('случаи: два модуля', ['x', 'x-1', 'x-a', '2x'].flatMap((u) => ['x+1', 'x-a', 'x+a'].flatMap((v) => [`abs(${u})+abs(${v})=a`, `abs(${u})-abs(${v})=1`, `abs(${u})+abs(${v})=3`])).filter((t) => /a/.test(t.replaceAll('abs', ''))), 0.1, ONE, 3);
run('случаи: корень с одной буквой', ['a*x-1', 'x^2+a*x+2', 'x^2+a*x+4', 'x+a', 'a-x', 'x^2+a'].flatMap((u) => ['x+1', 'x-2', '1-x', 'x', 'a'].map((v) => `sqrt(${u})=${v}`)), 0.05, ONE, 3);
run('случаи: линейные и квадратные неравенства', ['a*x', '(a-1)*x', 'x^2', 'x^2+a*x+1', 'x^2-a*x', 'a*x^2+x+1', '(x-a)*(x+2)', '(x-a)/(x-1)', 'a/x', 'x^2+2x+a', '(x^2-a)*(x-1)', '(a^2-1)*x'].flatMap((u) => ['>1', '<=a', '>=0', '<x'].map((v) => u + v)).filter((t) => t !== 'x^2>=0' && t !== 'x^2<x'), 0.05, ONE, 2);
run('случаи: неравенства с модулем, корнем и степенью', ['abs(x)', 'abs(x-1)', 'abs(x-a)', 'sqrt(x)', 'sqrt(x+a)', '2^x', 'abs(x)+abs(x-1)'].flatMap((u) => ['>a', '<=a', '<x', '>=a*x'].map((v) => u + v)).filter((t) => /a/.test(t.replaceAll('abs', ''))), 0.25, ONE, 2);
run('случаи: кубические уравнения', ['x^3+a*x+1', 'x^3+a*x-2', 'x^3-3x+a', 'x^3+x+a', 'x^3+a*x^2+1', '2x^3-3x+a', 'x^3+3x^2+a', 'x^3+a*x+a', 'x^3-x^2+a*x+2', 'x^3-a*x^2+a', 'x^3+2x^2-a*x+1'].map((u) => `${u}=0`), 0.3);
const TWO = [-3, -1.2, 0, 0.7, 2].flatMap((a) => [-2, 0, 1.3].flatMap((b) => [-1, 0, 2.4].map((c) => ({ a, b, c }))));
run('случаи: несколько букв', ['a*x+b>c', 'a*x<b', 'a*x+b>=0', '(a-b)*x<c', 'a*x>b*x+c', 'c-a*x<=b', 'a*x+b*x>1', '(a-1)*x+b<=c'], 0, TWO);
run('случаи: x³ + px + q', ['x^3+a*x+b=0', 'x^3+a*x=b', 'x^3-a=b*x'], 0.4, [...TWO.map(({ a, b }) => ({ a, b })), { a: -3, b: 2 }, { a: -3, b: -2 }, { a: -12, b: 16 }, { a: -7, b: 6 }, { a: 1, b: 2 }]);
