'use strict';
// √(…) = … с параметром: корень обязан быть в ответе ровно тогда, когда он подходит. Корни для сверки считаются здесь же
// из квадратного уравнения, без решателя. Неверный ответ недопустим, «не удалось решить» допустимо у немногих.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { parse, numeric } = Calc.core;

const VALUES = [-37.3, -8.1, -4.7, -3.3, -2.6, -1.7, -0.9, -0.33, -0.07, 0.05, 0.41, 0.77, 1.3, 2.2, 2.9, 3.6, 5.7, 19.3];

function expected(inside, right, a) {
  const l = numeric.compile(inside), r = numeric.compile(right), h = (x) => l({ x, a }) - r({ x, a }) ** 2;
  const C = h(0), A = (h(1) + h(-1)) / 2 - C, B = (h(1) - h(-1)) / 2, D = B * B - 4 * A * C;
  const roots = Math.abs(A) < 1e-12 ? (Math.abs(B) < 1e-12 ? [] : [-C / B]) : D < 0 ? [] : [(-B + Math.sqrt(D)) / 2 / A, (-B - Math.sqrt(D)) / 2 / A];
  return unique(roots.filter((x) => r({ x, a }) >= -1e-9));
}
const unique = (list) => list.filter((x, i) => !list.slice(0, i).some((y) => Math.abs(x - y) < 1e-5)).sort((x, y) => x - y);

test('√(…) = … с параметром: ни одного лишнего и ни одного потерянного корня', () => {
  let solved = 0, total = 0;
  const failed = [];
  for (const c of ['+1', '-1', '+4']) for (const k of ['a*x', '-a*x', 'x^2+a*x']) for (const right of ['x', '-x', '2x', '3x', 'x+1', '1-x', 'x-2']) {
    const text = `sqrt(${k}${c})=${right}`, row = parse(text), result = Calc.engine.solve(row);
    total++;
    if (result.kind === 'failed') { failed.push(text); continue; }
    assert.ok(['solutions', 'cases'].includes(result.kind), text);
    solved++;
    for (const a of VALUES) {
      const fit = result.kind === 'cases' ? result.cases.filter((c) => c.on.some((q) => numeric.holds(q, { a }))) : [{ result }];
      assert.equal(fit.length, 1, `${text}, a = ${a}: подходящих случаев`);
      const { kind, main, conditions, when } = fit[0].result;
      assert.ok(['solutions', 'none'].includes(kind), text);
      const meets = (list) => (list || []).every((q) => numeric.holds(q, { a }));
      const got = meets(conditions) ? main.filter((_, i) => meets(when?.[i])).map((q) => numeric.value(q.r, { a })).filter((x) => x !== undefined) : [];
      const want = expected(row.l.x, row.r, a), mine = unique(got);
      assert.ok(mine.length === want.length && mine.every((x, i) => Math.abs(x - want[i]) < 1e-4), `${text}, a = ${a}: ${mine} вместо ${want}`);
    }
  }
  assert.ok(solved >= total * 0.95, `решено ${solved} из ${total}, нет: ${failed.join(' ; ')}`);
});
