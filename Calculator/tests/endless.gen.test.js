'use strict';
// Бесконечно много решений без общего периода: серии промежутков (x·sin x > 0), корни sin(x²) = 1/2, ближайшие корни tan x = x.
// Решатель здесь не участвует: знак и корни исходной строки считает core.numeric прямо в точках.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { parse, print, numeric } = Calc.core;
const { solve } = Calc.engine;
const TIMES = Number(process.env.CALC_CASES) || 1;

const holds = (list, env) => (list || []).every((q) => numeric.holds(q, env));
// Верно ли неравенство в точке; null, если стороны почти равны
const truth = (ast, x) => {
  const l = numeric.value(ast.l, { x }), r = numeric.value(ast.r, { x });
  if (l === undefined || r === undefined) return false;
  return Math.abs(l - r) < 1e-9 ? null : ast.op[0] === '>' ? l > r : l < r;
};
const report = (name, total, failed, share) => {
  if (process.env.CALC_SHOW) console.log(`${name}: ${total}, не решено ${failed.length}: ${failed.join(' ; ')}`);
  assert.ok(failed.length <= share * total, `${name}: не решено ${failed.length} из ${total}: ${failed.join(' ; ')}`);
};
// Корни по смене знака на густой сетке; разрывы отсеиваются по величине
function crossings(ast, from, to, n) {
  const l = numeric.compile(ast.l), r = numeric.compile(ast.r), f = (x) => { const a = l({ x }), b = r({ x }); return a === undefined || b === undefined ? NaN : a - b; };
  const out = [];
  let a = from, fa = f(a);
  for (let i = 1; i <= n; i++) {
    const b = from + ((to - from) * i) / n, fb = f(b);
    if (fa * fb < 0) {
      let [lo, hi] = [a, b];
      for (let j = 0; j < 80; j++) { const m = (lo + hi) / 2; if (f(m) * fa > 0) lo = m; else hi = m; }
      if (Math.abs(f(lo)) < 1e-5 && Math.abs(f(hi)) < 1e-5) out.push((lo + hi) / 2);
    }
    a = b; fa = fb;
  }
  return out;
}

test('серии промежутков: многочлен на тригонометрию', () => {
  const plain = ['x', '(x-1)', '(x+2)', '(x^2-4)', '(x^2+1)', '(x-pi)', '1/x*', 'sqrt(x)', 'abs(x)', 'x^3', '(5-x)', '1/(x-2)*'], waves = ['sin(x)', 'cos(x)', 'sin(2x)', '(cos(x)-1/2)', 'tan(x)', '(1-cos(x))', 'sin(x)^2', '(sin(x)+1)', 'sin(x)*cos(x)', '(2sin(x)+1)', 'cos(x/2)', '(sin(x)-1/3)'];
  const failed = [];
  let total = 0, points = 0;
  for (const [i, p] of plain.entries()) for (const [j, w] of waves.entries()) for (const [m, op] of ['>', '<', '>=', '<='].entries()) {
    if (TIMES === 1 && (i + j + m) % 3) continue;
    const text = `${p}${p.endsWith('*') ? '' : '*'}${w}${op}0`, ast = parse(text), r = solve(ast);
    total++;
    if (r.kind === 'failed') { failed.push(text); continue; }
    const note = `${text} → ${r.kind} ${r.main.map(print).join(' | ')} ${(r.conditions || []).map(print).join()}`;
    assert.ok(['intervals', 'solutions', 'identity', 'none'].includes(r.kind), note);
    const letter = r.integer[0], ks = Array.from({ length: 41 }, (_, k) => k - 20);
    const has = (x) => {
      if (r.kind === 'none') return false;
      const any = (q) => (letter ? ks.some((k) => holds(r.conditions, { [letter]: k }) && numeric.holds(q, { x, [letter]: k })) : numeric.holds(q, { x }));
      return r.kind === 'identity' ? r.main.every((q) => (letter ? ks.every((k) => numeric.holds(q, { x, [letter]: k })) : numeric.holds(q, { x }))) : r.main.some(any);
    };
    for (let n = 0; n < 160; n++) {
      const x = -23.17 + n * 0.28913;
      const want = truth(ast, x);
      if (want === null) continue;
      assert.equal(has(x), want, `${note}: x = ${x}`);
      points++;
    }
    // границы и сами точки: 0 у x·sin x > 0 не входит, у x·sin x ≥ 0 входит
    if (/^[<>]$/.test(op)) for (const x of [0, 1, 2, -2, 5]) assert.equal(has(x), numeric.holds(ast, { x }), `${note}: x = ${x}`);
    if (op.length === 2) for (const x of [0, 1, 2, -2, 5]) if (numeric.holds(ast, { x })) assert.ok(has(x), `${note}: x = ${x}`);
  }
  assert.ok(points > 1000);
  report('серии промежутков', total, failed, 0.02);
});

test('корни sin u(x) = c: каждый подходит, ни один не потерян', () => {
  const inner = ['x^2', 'x^2+1', 'x^2-x', '1/x', 'sqrt(x)', 'e^x', 'ln(x)', 'x^3', 'abs(x)', '2^x', 'x^2-4', '1/x^2', '3-x^2', '-x^2', 'sqrt(x+2)', '2x^2', '1/(x-1)'], failed = [];
  let total = 0, roots = 0;
  for (const [i, u] of inner.entries()) for (const [j, f] of ['sin', 'cos', 'tan'].entries()) for (const [m, c] of ['0', '1/2', '-1/2', '1', '1/3'].entries()) {
    if (TIMES === 1 && (i + j + m) % 2) continue;
    const text = `${f}(${u})=${c}`, ast = parse(text), r = solve(ast);
    total++;
    if (r.kind === 'failed') { failed.push(text); continue; }
    const note = `${text} → ${r.kind} ${r.main.map(print).join(' | ')} ${(r.conditions || []).map(print).join()}`;
    assert.equal(r.kind, 'solutions', note);
    const own = [], letter = r.integer[0];
    r.main.forEach((q, row) => {
      let seen = 0;
      for (let k = -400; k <= 400; k++) {
        const env = { [letter]: k }, x = numeric.value(q.r, env), allowed = holds(r.conditions, env) && holds(r.when?.[row], env);
        if (!allowed) { if (x !== undefined && Number.isFinite(x) && Math.abs(k) < 5) assert.ok(!numeric.holds(ast, { x }) || r.main.length > 0, note); continue; }
        assert.notEqual(x, undefined, `${note}: k = ${k}`);
        if (Math.abs(k) < 30 && Math.abs(x) < 1e6 && Math.abs(x) > 1e-6) { assert.ok(numeric.holds(ast, { x }, { tolerance: 1e-5 }), `${note}: k = ${k}, x = ${x}`); seen++; }
        own.push(x);
      }
      assert.ok(seen > 2, note);
    });
    for (const [from, to] of [[-6, -0.12], [0.12, 6]]) for (const x of crossings(ast, from, to, 40000)) {
      if (u === '1/(x-1)' && Math.abs(x - 1) < 0.01) continue; // сгущаются к 1, k за пределами перебора
      assert.ok(own.some((y) => Math.abs(x - y) < 1e-5), `${note}: потерян ${x}`);
      roots++;
    }
  }
  assert.ok(roots > 300);
  report('корни sin u(x) = c', total, failed, 0.05);
});

test('ближайшие корни: те самые, и в каждом промежутке ровно по одному', () => {
  const right = ['x', '2x+1', 'x/3', '1/x', 'x^2', '1/(x^2+1)', 'x-4', '-x', '3/x', '(x+1)/x^2'], failed = [];
  let total = 0, spread = 0;
  for (const [i, f] of ['tan(x)', 'cot(x)', 'sin(x)', 'cos(x)', '2sin(x)', 'tan(x/2)', 'cos(2x)', 'x*sin(x)', 'x^2*cos(x)'].entries()) for (const [j, g] of right.entries()) {
    if (TIMES === 1 && (i + j) % 2) continue;
    const text = `${f}=${g}`, ast = parse(text), r = solve(ast);
    if (['solutions', 'none'].includes(r.kind)) continue; // корней конечное число или есть формула
    total++;
    if (r.kind === 'failed') { failed.push(text); continue; }
    assert.equal(r.kind, 'endless', text);
    const main = r.main.map((q) => numeric.value(q.r)), reach = Math.max(...main.map(Math.abs)), note = `${text} → ${main.join(' ')}`;
    for (const x of main) assert.ok(numeric.holds(ast, { x }, { tolerance: 1e-4 }) || crossings(ast, x - 1e-4, x + 1e-4, 1).length, `${note}: ${x}`);
    for (const x of crossings(ast, -reach - 0.1, reach + 0.1, 30011)) if (Math.abs(x) < reach - 1e-5) assert.ok(main.some((y) => Math.abs(x - y) < 1e-4), `${note}: потерян ${x}`);
    if (!r.spread) continue;
    spread++;
    for (const k of [-31, -12, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 13, 30]) {
      if (!holds(r.conditions, { [r.integer[0]]: k })) continue;
      const [lo, hi] = r.spread[0].rows.map((q) => numeric.value(q.r, { [r.integer[0]]: k })), d = (hi - lo) * 1e-7;
      const got = crossings(ast, lo + d, hi - d, 20011), touch = main.filter((x) => x > lo && x < hi && !got.some((y) => Math.abs(x - y) < 1e-4));
      assert.equal(got.length + touch.length, 1, `${note}: k = ${k}, (${lo}; ${hi}): ${got.join(' ')}`);
    }
  }
  assert.ok(spread > 8, String(spread));
  report('ближайшие корни', total, failed, 0.1);
});
