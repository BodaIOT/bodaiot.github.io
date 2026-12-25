'use strict';
// Независимые задачи (cases/independent.js): ответ калькулятора сравнивается с ответом, полученным на бумаге, как множество, а не как текст.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { ast: A, parse, print, numeric } = Calc.core;
const { solve } = Calc.engine;
const { line } = require('./line.js');
const { cases, ...groups } = require('./cases/independent.js');

let PUT = { a: 2.3, b: 3.1, c: 0.7, d: 1.9 }; // значения параметров
const WINDOW = 25;
const near = (x, y, tolerance = 1e-9) => Math.abs(x - y) <= tolerance * Math.max(1, Math.abs(x), Math.abs(y));
const rowsOf = (part) => (part.t === 'system' ? part.rows : [part]);
const read = (text) => text.split(' | ').map((part) => ({ approx: part.startsWith('≈'), rows: rowsOf(parse(part.replace(/≈/g, ''))) }));

// Все значения k и n, при которых корни могут попасть в окно
function* integers(parts) {
  const keys = ['k', 'n'].filter((key) => parts.some((p) => p.rows.some((r) => A.freeVars(r).includes(key))));
  const limit = keys.length > 1 ? 9 : 60;
  if (!keys.length) { yield {}; return; }
  for (let k = -limit; k <= limit; k++) if (keys.length < 2) yield { [keys[0]]: k }; else for (let n = -limit; n <= limit; n++) yield { k, n };
}
function tuples(parts, options, conditions = []) {
  const found = [];
  for (const put of integers(parts)) {
    if (!conditions.every((c) => numeric.holds(c, { ...PUT, ...put }))) continue;
    for (const p of parts) {
      if (p.when && !p.when.every((c) => numeric.holds(c, { ...PUT, ...put }))) continue;
      const point = p.rows.map((r) => numeric.value(r.r, { ...PUT, ...put }, options));
      if (Object.keys(put).length && point.some((x) => Math.abs(x) > WINDOW)) continue;
      found.push(point);
    }
  }
  return found;
}
const covers = (list, other, tolerance) => other.every((p) => list.some((q) => p.length === q.length && p.every((x, i) => near(x, q[i], tolerance))));
const plain = (r) => r.main.map((p, i) => ({ rows: rowsOf(p), when: r.when?.[i] || [] }));

// Разбор случаев при данных буквах: подходит ровно один
const choose = (r, put) => {
  if (r.kind !== 'cases') return r;
  const fit = r.cases.filter((c) => c.on.some((q) => numeric.holds(q, put)));
  assert.equal(fit.length, 1, `${line(r)}: подходящих случаев при ${JSON.stringify(put)}`);
  return fit[0].result;
};

function compare(text, want, { deg } = {}) {
  const ast = parse(text), options = { angle: deg ? 'deg' : 'rad' }, r = choose(solve(ast, options), PUT), note = `${text}: ${line(r)} вместо ${want}`;
  const [kind, rest] = /^(none|undefined|identity)(?: (.*))?$/.exec(want)?.slice(1) ?? [];
  if (kind) {
    assert.equal(r.kind, kind, note);
    const [got, need] = [tuples(plain(r), options), rest ? tuples(read(rest.replace(/≠/g, '=')), options) : []];
    assert.ok(covers(got, need) && covers(need, got), note);
    return;
  }
  if (!A.some(ast, (n) => n.t === 'rel')) {
    assert.equal(r.kind, 'value', note);
    assert.equal(r.exact, true, note);
    for (const x of A.freeVars(ast).length ? [0.37, 1.9, 2.6] : [0]) {
      const put = { x, y: x + 0.4, a: 1.7 * x, b: x - 5 };
      assert.ok(near(numeric.value(r.main[0], put, options), numeric.value(parse(want), put, options)), note);
    }
    return;
  }
  if (r.kind === 'endless') { // «endless ≈корни; по одному в lo<x<hi при k≠…» — сами корни, далёкие проверяет endless.gen
    const need = want.replace(/^endless /, '').split(' ').map((s) => numeric.value(parse(s), {}, options)), got = r.main.map((q) => numeric.value(q.r, {}, options));
    assert.ok(want.startsWith('endless ') && got.length === need.length && got.every((x, i) => near(x, need[i], 2e-6)), note);
    return;
  }
  const parts = read(want), rough = parts.some((p) => p.approx);
  assert.ok(['solutions', 'intervals'].includes(r.kind), note);
  if (!rough) assert.equal(r.exact, true, note);
  if (parts.every((p) => p.rows.every((row) => row.op === '='))) {
    const [got, need] = [tuples(plain(r), options, r.conditions), tuples(parts, options)];
    assert.ok(covers(got, need, rough ? 2e-6 : 1e-9), `потеряно, ${note}`);
    assert.ok(covers(need, got, rough ? 2e-6 : 1e-9), `лишнее, ${note}`);
    return;
  }
  // множества: точки сетки, сами границы и точки рядом с ними
  const mine = plain(r), key = A.key(parts[0].rows[0].l), wide = deg ? 60 : 1;
  const holds = (list, x) => { for (const put of integers(list)) if ((list !== mine || (r.conditions || []).every((c) => numeric.holds(c, put))) && list.some((p) => p.rows.every((row) => numeric.holds(row, { ...PUT, ...put, [key]: x }, options)))) return true; return false; };
  const edges = tuples(parts.flatMap((p) => p.rows.map((row) => ({ rows: [row] }))), options).flat().filter((x) => Math.abs(x) < 8 * wide);
  const points = [...edges, ...edges.flatMap((x) => [x - 1e-4, x + 1e-4])];
  for (let x = -7.03; x < 11; x += 0.173) points.push(x * wide);
  for (const x of points) assert.equal(holds(mine, x), holds(parts, x), `x = ${x}, ${note}`);
}

for (const [name, rows] of Object.entries(groups)) {
  test(`независимые задачи: ${name}`, () => {
    const wrong = [];
    for (const row of rows) try { compare(...row); } catch (e) { wrong.push(e.message.split('\n')[0]); }
    assert.deepEqual(wrong, []);
  });
}
test('независимые задачи: ответ зависит от буквы', () => {
  const wrong = [], usual = PUT;
  for (const [text, answers] of cases) for (const [a, want] of Object.entries(answers)) {
    PUT = { ...usual, a: Number(a) };
    try { compare(text, want); } catch (e) { wrong.push(`a = ${a}: ${e.message.split('\n')[0]}`); }
  }
  PUT = usual;
  assert.deepEqual(wrong, []);
});
