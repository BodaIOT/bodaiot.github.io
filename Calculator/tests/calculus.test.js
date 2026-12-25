'use strict';
// Производные, интегралы, пределы: эталоны из cases/calculus.js. Ответы сравниваются числом в десятках точек,
// первообразные — с точностью до постоянной.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { ast: A, parse, numeric } = Calc.core;
const { solve } = Calc.engine;
const { line } = require('./line.js');
const cases = require('./cases/calculus.js');

const POINTS = [0.37, 0.61, 0.83, 1.13, 1.7, 2.3, 3.1, 4.4, 7.9, -0.29, -0.71, -1.3, -2.2, -3.7, -6.1];
const envs = (keys) => POINTS.map((_, i) => Object.fromEntries(keys.map((k, j) => [k, POINTS[(i * (j + 1) + 4 * j) % POINTS.length]])));
const near = (x, y, e = 1e-9) => x === y || Math.abs(x - y) <= e * Math.max(1, Math.abs(x), Math.abs(y));
const holds = (r, env) => (r.conditions || []).every((c) => numeric.holds(c, env));

function same(r, want, note, least = 3) {
  const node = r.main[0], keys = [...new Set([...A.freeVars(node), ...A.freeVars(want)])];
  let good = 0;
  for (const env of keys.length ? envs(keys) : [{}]) {
    const y = numeric.value(want, env), x = numeric.value(node, env);
    if (y === undefined || !holds(r, env)) continue;
    assert.ok(x !== undefined && near(x, y), `${note}: ${JSON.stringify(env)} ${x} вместо ${y}`);
    good++;
  }
  assert.ok(good >= (keys.length ? least : 1), `${note}: сверилось точек ${good}`);
}
// F − G постоянна на каждом куске ОДЗ: сравниваем соседние точки
function sameUpToConstant(r, want, key, note) {
  const node = r.main[0], C = r.constants.map(A.key), zero = Object.fromEntries(C.map((k) => [k, 0]));
  assert.ok(C.length === 1 && A.some(node, (n) => n.t === 'sym' && A.key(n) === C[0]), `${note}: нет постоянной`);
  const keys = [...new Set([...A.freeVars(node), ...A.freeVars(want), key])].filter((k) => !C.includes(k)), d = numeric.compile(A.sub(node, want));
  let good = 0;
  for (const env of envs(keys)) {
    if (numeric.value(want, env) === undefined || !holds(r, env)) continue;
    const p = d({ ...env, ...zero }), q = d({ ...env, ...zero, [key]: env[key] + 1e-3 });
    if (p !== undefined && q === undefined) continue;
    assert.ok(p !== undefined && Math.abs(p - q) < 1e-9 * Math.max(1, Math.abs(numeric.value(want, env))), `${note}: ${JSON.stringify(env)} ${p} и ${q}`);
    good++;
  }
  assert.ok(good >= 3, `${note}: сверилось точек ${good}`);
}
const outcome = (r) => // слово вместо числа
   ({ nolimit: 'none', diverges: 'diverges', undefined: 'undefined' }[r.kind]);

test(`производные: ${cases.derivatives.length} эталонов`, () => {
  for (const [text, want] of cases.derivatives) {
    const r = solve(parse(text)), note = `${text} → ${line(r)}`;
    assert.equal(r.kind, 'value', note);
    for (const node of [r.main[0], ...r.alt]) same({ ...r, main: [node] }, parse(want), note);
  }
});

test(`первообразные: ${cases.antiderivatives.length} эталонов`, () => {
  for (const [text, want] of cases.antiderivatives) {
    const ast = parse(text), r = solve(ast), note = `${text} → ${line(r)}`;
    assert.equal(r.kind, 'value', note);
    assert.equal(r.main[0].approx, undefined, note);
    for (const node of [r.main[0], ...r.alt]) sameUpToConstant({ ...r, main: [node] }, parse(want), A.key(ast.v), note);
  }
});

test(`определённые и несобственные интегралы: ${cases.definite.length} эталонов`, () => {
  for (const [text, want] of cases.definite) {
    const r = solve(parse(text)), note = `${text} → ${line(r)}`;
    assert.equal(r.kind, 'value', note);
    assert.ok(r.exact && !r.main[0].approx, note);
    same(r, parse(want), note);
  }
});

test('первообразной нет: приближённое значение со знаком ≈', () => {
  for (const [text, want] of cases.approximate) {
    const r = solve(parse(text)), note = `${text} → ${line(r)}`;
    assert.equal(r.kind, 'value', note);
    assert.ok(r.main[0].approx && !r.exact, note);
    assert.ok(Math.abs(numeric.value(r.main[0]) - want) <= 6e-7 * Math.max(1, Math.abs(want)), note);
  }
});

test('расходящиеся интегралы', () => {
  for (const text of cases.diverging) assert.equal(solve(parse(text)).kind, 'diverges', text);
});

test(`пределы: ${cases.limits.length} эталонов`, () => {
  for (const [text, want] of cases.limits) {
    const r = solve(parse(text)), note = `${text} → ${line(r)}`;
    if (want === 'undefined') { assert.equal(r.kind, 'undefined', note); continue; }
    if (want.startsWith('none')) {
      assert.equal(r.kind, 'nolimit', note);
      const sides = want.slice(5);
      assert.equal(!!r.sides, !!sides, note);
      if (sides) sides.split(',').forEach((s, i) => assert.equal(numeric.value(r.sides[i]), numeric.value(parse(s)), note));
      continue;
    }
    assert.equal(r.kind, 'value', note);
    same(r, parse(want), note);
  }
});

test('ответ зависит от буквы: случаи и условия', () => {
  for (const [text, key, values] of cases.letters) {
    const r = solve(parse(text));
    for (const [v, want] of Object.entries(values)) {
      const env = { [key]: Number(v) }, note = `${text} при ${key} = ${v} → ${line(r)}`;
      const fit = r.kind === 'cases' ? r.cases.filter((c) => c.on.some((q) => numeric.holds(q, env))) : [{ result: r }];
      assert.equal(fit.length, 1, note);
      const own = fit[0].result;
      if (!holds(own, env)) { assert.equal(want, null, note); continue; }
      if (want === null) assert.fail(`${note}: при этом числе ответа быть не должно`);
      if (outcome(own)) {
        assert.equal(outcome(own), want.split(' ')[0], note);
        if (want.startsWith('none ')) want.slice(5).split(',').forEach((s, i) => assert.ok(near(numeric.value(own.sides[i], env), numeric.value(parse(s))), note));
        continue;
      }
      const at = (function put(n) { return n.t === 'sym' && A.key(n) === key ? parse(`(${v})`) : A.children(n).length ? A.map(n, put) : n; })(own.main[0]);
      if (own.constants) sameUpToConstant({ main: [at], constants: own.constants }, parse(want), 'x', note); else same({ main: [at] }, parse(want), note);
    }
  }
});

test('узлы внутри выражений, уравнений и неравенств', () => {
  for (const [text, want] of cases.mixed) {
    const r = solve(parse(text)), note = `${text} → ${line(r)}`;
    if (typeof want === 'string') assert.equal(line({ ...r, alt: /alt/.test(want) ? r.alt : [] }), want, note); else same(r, parse(want.value), note);
  }
});

test('не умеем: failed, а не выдумка; функции нет: не определено', () => {
  for (const text of cases.failed) assert.equal(solve(parse(text)).kind, 'failed', text);
  for (const text of cases.undefinedValues) assert.equal(solve(parse(text)).kind, 'undefined', text);
});

test('анализ всегда в радианах: градусы снаружи пересчитываются', () => {
  const deg = (text) => solve(parse(text), { angle: 'deg' });
  assert.equal(line(deg('diff(sin(x),x)')), 'value cos(x)');
  assert.equal(line(deg('sin(30)+int(cos(x),x,0,pi/2)')), 'value 3/2 alt 1 1/2 | 1.5');
  assert.equal(line(deg('lim(sin(x)/x,x,0)')), 'value 1');
  same(deg('sin(x)*diff(x,x)'), parse('sin(pi*x/180)'), 'sin x снаружи в градусах');
});

test('результат переживает передачу из Worker и сохранение', () => {
  for (const text of ['int(x,x)', 'int(1/x,x,-1,1)', 'lim(1/x,x,0)', 'lim(e^(a*x),x,inf)', 'lim(1/x^2,x,0)', 'int(e^(-x^2),x,0,1)']) {
    const r = solve(parse(text));
    assert.deepEqual(structuredClone(r), r, text);
    assert.deepEqual(JSON.parse(JSON.stringify(r)), r, text);
  }
});

test('каждый ответ не дольше предела', () => {
  for (const [text] of [...cases.definite, ...cases.limits, ...cases.letters]) {
    const start = performance.now();
    solve(parse(text));
    assert.ok(performance.now() - start < 3000, text);
  }
});
