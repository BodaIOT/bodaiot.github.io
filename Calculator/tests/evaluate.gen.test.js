'use strict';
// Генераторы этапа 2. Неверный ответ — падение; нерешённые считаются отдельно и сравниваются с порогом.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { ast: A, print, numeric } = Calc.core;
const { solve } = Calc.engine;
const { check, cases, randomExpression } = require('./gen/random.js');
const single = !process.env.CALC_SEED; // доли нерешённых имеют смысл только на полном прогоне

// ---- Арифметика на дробях: ответ считается здесь же на BigInt, без ядра ----

const gcd = (a, b) => (b ? gcd(b, a % b) : a < 0n ? -a : a);
const frac = (p, q) => { if (!q) return null; const g = gcd(p, q) * (q < 0n ? -1n : 1n); return [p / g, q / g]; };
function randomArithmetic(r, depth) { // [AST, [p, q] или null]
  if (depth === 0) {
    const n = BigInt(r.int(0, 30));
    switch (r.int(0, 5)) {
      case 0: { const k = r.int(1, 3), v = BigInt(r.int(0, 999)); return [A.num(`${v / 10n ** BigInt(k)}.${String(v % 10n ** BigInt(k)).padStart(k, '0')}`), frac(v, 10n ** BigInt(k))]; }
      case 1: { const a = BigInt(r.int(0, 9)), b = BigInt(r.int(1, 12)); return [A.mixed(n, a, b), frac(n * b + a, b)]; }
      case 2: { const b = BigInt(r.int(1, 30)); return [A.div(n, b), frac(n, b)]; }
      default: return [A.num(n), [n, 1n]];
    }
  }
  const [x, a] = randomArithmetic(r, depth - 1), [y, b] = randomArithmetic(r, r.int(0, depth - 1));
  const both = (node, f) => [node, a && b && f()];
  switch (r.int(0, 8)) {
    case 0: case 1: return both(A.add(x, y), () => frac(a[0] * b[1] + b[0] * a[1], a[1] * b[1]));
    case 2: return both(A.sub(x, y), () => frac(a[0] * b[1] - b[0] * a[1], a[1] * b[1]));
    case 3: case 4: return both(A.mul(x, y), () => frac(a[0] * b[0], a[1] * b[1]));
    case 5: case 6: return both(A.div(x, y, r.chance(0.3)), () => frac(a[0] * b[1], a[1] * b[0]));
    case 7: return r.chance(0.5) ? [A.neg(x), a && [-a[0], a[1]]] : [A.pct(x), a && frac(a[0], a[1] * 100n)];
    default: {
      const n = r.int(-3, 3);
      return [A.pow(x, n), a && (n > 0 ? [a[0] ** BigInt(n), a[1] ** BigInt(n)] : a[0] === 0n ? null : n === 0 ? [1n, 1n] : frac(a[1] ** BigInt(-n), a[0] ** BigInt(-n)))];
    }
  }
}

test('арифметика на дробях совпадает со счётом на BigInt', () => {
  let compared = 0, unsolved = 0, approximate = 0;
  check({
    seed: 300000, count: 2000, make: (r) => randomArithmetic(r, r.int(1, 4)), show: ([e]) => print(e),
    test: ([e, want]) => {
      const r = solve(e);
      if (r.kind === 'failed') { unsolved++; return; }
      if (!want) { assert.equal(r.kind, 'undefined'); return; }
      assert.equal(r.kind, 'value');
      const value = Number(want[0]) / Number(want[1]);
      for (const form of [...r.main, ...r.alt]) {
        if (form.approx) { // 6 знаков после запятой или 6 значащих цифр
          const got = numeric.value(form);
          assert.ok(Math.abs(got - value) <= Math.max(5.1e-7 * Math.max(1e-3, Math.abs(value)), value > 1e-3 || value < -1e-3 ? 5.1e-7 : 0), `${print(form)} вместо ${value}`);
        } else {
          const { p, q } = A.rational(form);
          assert.deepEqual([p, q], want, print(form));
        }
      }
      assert.equal(r.exact, !r.main[0].approx);
      if (r.main[0].approx) approximate++;
      compared++;
    },
  });
  if (single) {
    assert.equal(unsolved, 0, 'нерешённых в арифметике быть не должно');
    assert.ok(compared > cases(1700), `сравнений ${compared}`);
    assert.ok(approximate < compared * 0.12, `приближённых ${approximate}`);
  }
});

// ---- Общие проверки ответа ----

const close = (a, b, eps) => a !== undefined && b !== undefined && (a === b || Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b)));
// Требования к записи ответа, которые не зависят от задачи.
function tidyForm(node) {
  if (node.approx) return;
  A.some(node, (n) => {
    const p = `в ответе ${print(node)} `;
    assert.ok(!(n.t === 'pow' && n.n.t === 'neg'), p + 'отрицательная степень');
    assert.ok(!(n.t === 'neg' && n.x.t === 'neg'), p + 'двойной минус');
    assert.ok(!(n.t === 'mul' && n.args.some((x) => x.t === 'num' && x.v === '1')), p + 'множитель 1');
    assert.ok(!(n.t === 'mul' && n.args.some((x) => x.t === 'neg')), p + 'минус внутри произведения');
    assert.ok(!(n.t === 'add' && n.args.some((x) => x.t === 'num' && /^0(\.0*)?$/.test(x.v))), p + 'слагаемое 0');
    assert.ok(!(n.t === 'div' && (n.b.t === 'div' || n.a.t === 'div' || n.a.t === 'neg' || n.b.t === 'neg')), p + 'многоэтажная дробь или минус внутри дроби');
    assert.ok(!(n.t === 'div' && A.freeVars(n.b).length === 0 && n.b.t === 'root'), p + 'корень в знаменателе');
    return false;
  });
}

test('числа с корнями, логарифмами и функциями: ответ равен исходному', () => {
  const stats = { solved: 0, failed: 0, undefined: 0 };
  check({
    seed: 400000, count: 1500,
    make: (r) => ({ e: randomExpression(r, { depth: r.int(1, 3), vars: ['x'] }), angle: r.pick(['rad', 'rad', 'deg']), k: r.int(1, 12) }),
    show: ({ e, angle, k }) => `${print(e)} при x=${k}, ${angle}`,
    test: ({ e, angle, k }) => {
      const at = (n) => (n.t === 'sym' ? A.num(k) : A.map(n, at));
      const task = at(e), options = { angle };
      const r = solve(task, options), want = numeric.estimate(task, {}, options);
      if (r.kind === 'failed') { stats.failed++; return; }
      if (r.kind === 'undefined') {
        assert.ok(!want || Number.isNaN(want.v) || want.e > 1e-9 * Math.abs(want.v), `не определено, а numeric даёт ${want?.v}`);
        stats.undefined++;
        return;
      }
      assert.equal(r.kind, 'value');
      stats.solved++;
      r.main.forEach(tidyForm);
      if (!want || !Number.isFinite(want.v)) return;
      for (const form of [...r.main, ...r.alt]) {
        const got = numeric.value(form, {}, options), eps = form.approx ? 6e-7 : 1e-9;
        assert.ok(close(want.v, got, eps + 10 * want.e / Math.max(1, Math.abs(want.v))), `${print(form)}: ${got} вместо ${want.v}`);
      }
    },
  });
  if (process.env.CALC_STATS) console.log(stats);
  if (single) assert.ok(stats.failed <= cases(1500) * 0.03, JSON.stringify(stats));
});

test('упрощение с буквами не меняет значение', () => {
  const stats = { solved: 0, failed: 0, undefined: 0, compared: 0 };
  check({
    seed: 500000, count: 1000,
    make: (r) => {
      const e = randomExpression(r, { depth: r.int(1, 3) });
      return { e: A.freeVars(e).length ? e : A.mul(e, A.sym('x')), points: Array.from({ length: 12 }, () => ({ x: r.real(-4, 4), y: r.real(-4, 4) })) };
    },
    show: ({ e }) => print(e),
    test: ({ e, points }) => {
      const r = solve(e);
      if (r.kind === 'failed') { stats.failed++; return; }
      const defined = points.map((p) => [p, numeric.estimate(e, p)]).filter(([, a]) => a && Number.isFinite(a.v) && a.e < 1e-7 * Math.max(1, Math.abs(a.v)));
      if (r.kind === 'undefined') { assert.equal(defined.length, 0, 'не определено, а numeric даёт число'); stats.undefined++; return; }
      stats.solved++;
      r.main.forEach(tidyForm);
      for (const [p, a] of defined) for (const form of [...r.main, ...r.alt]) {
        const b = numeric.estimate(form, p);
        assert.ok(b, `${print(form)} не определено в ${JSON.stringify(p)}, должно быть ${a.v}`);
        if (Number.isNaN(b.v)) continue;
        assert.ok(Math.abs(a.v - b.v) <= (form.approx ? 6e-7 : 1e-7) * Math.max(1, Math.abs(a.v)) + 10 * (a.e + b.e), `${print(form)} в ${JSON.stringify(p)}: ${b.v} вместо ${a.v}`);
        stats.compared++;
      }
    },
  });
  if (process.env.CALC_STATS) console.log(stats);
  if (single) {
    assert.ok(stats.failed <= cases(1000) * 0.05, JSON.stringify(stats));
    assert.ok(stats.compared > cases(4000), JSON.stringify(stats));
  }
});

test('многочлен из множителей: раскрывается и раскладывается обратно', () => {
  const x = A.sym('x'), y = A.sym('y');
  check({
    seed: 600000, count: 300,
    make: (r) => Array.from({ length: r.int(2, 4) }, () => {
      const [a, b] = [r.int(1, 4), r.pick([-7, -5, -3, -2, -1, 1, 2, 3, 5, 7])];
      return A.add(A.mul(a, x), r.chance(0.25) ? A.mul(b, y) : A.num(b));
    }),
    show: (list) => print(A.mul(...list)),
    test: (list) => {
      const e = A.mul(...list), r = solve(e);
      assert.equal(r.kind, 'value');
      // длинный многочлен (больше 7 слагаемых) стоит вторым, после разложения
      const expanded = [...r.main, ...r.alt].find((f) => !A.some(f, (n) => n.t === 'mul' && n.args.some((c) => c.t === 'add')) && f.t === 'add');
      assert.ok(expanded, `не раскрыто: ${print(r.main[0])}`);
      const back = solve(expanded).main[0]; // раскрытый многочлен упрощать некуда, поэтому главным становится разложение
      const count = (n) => (n.t === 'mul' ? n.args.reduce((s, c) => s + count(c), 0) : n.t === 'pow' ? count(n.x) * Number(n.n.v) : n.t === 'neg' ? count(n.x) : n.t === 'add' ? 1 : 0);
      assert.equal(count(back), list.length, `${print(expanded)} → ${print(back)}`);
      for (const p of [{ x: 1.3, y: -0.7 }, { x: -2.1, y: 3.4 }]) assert.ok(close(numeric.value(e, p), numeric.value(back, p), 1e-9), print(back));
    },
  });
});
