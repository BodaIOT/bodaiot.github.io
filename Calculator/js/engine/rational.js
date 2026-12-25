'use strict';
// Интеграл рациональной функции от x. Коэффициенты — значения exact.js без x: дроби, корни, буквы.
//
//   rational.coefs(P, key)          многочлен exact.js → [c₀, c₁, …] или null, если это не многочлен от x
//   rational.poly(list, key)        обратно          rational.divide(a, b)   [частное, остаток] списками
//   rational.linear(rows)           решение системы [[a…, b], …] или null (нет решения); лишние неизвестные — нули
//   rational.integrate(v, key, ask) слагаемые первообразной или null
//     ask.sign(v)      знак выражения без x (исключение Need, если он зависит от буквы)
//     ask.over(u, v)   u/v, и v запоминается как «не ноль»
//
// Знаменатель раскладываем на линейные и квадратные множители: над дробями (forms.factorPoly), x⁴ + px² + q, x³ + c и
// возвратные четвёртой степени — с корнями. Простейшие дроби находим методом неопределённых коэффициентов.
(function () {
  const X = Calc.engine.exact;
  const { evaluate, forms, derive } = Calc.engine;
  const { Q, Q1 } = X;

  const xOf = (key) => { const [name, sub] = key.split('_'); return X.symGen(Calc.core.ast.sym(name, sub)); };

  // ---- Многочлены списком коэффициентов ----

  const trim = (a) => { while (a.length && X.isZero(a.at(-1))) a.pop(); return a; };
  function coefs(P, key) {
    const g = xOf(key), out = [];
    for (const t of P.values()) {
      const f = t.m.find((q) => q.g === g), rest = t.m.filter((q) => q !== f);
      if (rest.some((q) => derive.hasGen(q.g, key)) || (f && (f.e.q !== 1n || f.e.p < 0n || f.e.p > 200n))) return null;
      const i = f ? Number(f.e.p) : 0;
      while (out.length <= i) out.push(X.ZERO);
      out[i] = X.add(out[i], X.fromPoly(X.poly(t.c, rest)));
    }
    return trim(out);
  }
  function poly(list, key) {
    const x = X.genPow(xOf(key));
    return list.reduce((s, c, i) => X.add(s, i ? X.mul(c, X.powInt(x, BigInt(i))) : c), X.ZERO);
  }
  const plus = (a, b) => trim(Array.from({ length: Math.max(a.length, b.length) }, (_, i) => X.add(a[i] || X.ZERO, b[i] || X.ZERO)));
  function times(a, b) {
    if (!a.length || !b.length) return [];
    const r = Array(a.length + b.length - 1).fill(X.ZERO);
    a.forEach((x, i) => b.forEach((y, j) => { r[i + j] = X.add(r[i + j], X.mul(x, y)); }));
    return trim(r);
  }
  function divide(a, b) {
    const r = a.slice(), q = [], inv = X.inverse(b.at(-1));
    while (r.length >= b.length) {
      const k = r.length - b.length, c = X.mul(r.at(-1), inv);
      while (q.length <= k) q.push(X.ZERO);
      q[k] = c;
      b.forEach((x, i) => { r[i + k] = X.sub(r[i + k], X.mul(x, c)); });
      r.length--; trim(r);
    }
    return [q, r];
  }
  const power = (a, k) => { let r = [X.UNIT]; for (let i = 0; i < k; i++) r = times(r, a); return r; };

  // Метод Гаусса; у недоопределённой системы свободные неизвестные равны нулю
  function linear(rows) {
    const m = rows.map((r) => r.slice()), size = m[0].length - 1, where = [];
    let row = 0;
    for (let col = 0; col < size && row < m.length; col++) {
      const at = m.findIndex((r, i) => i >= row && !X.isZero(r[col]));
      if (at < 0) continue;
      [m[row], m[at]] = [m[at], m[row]];
      const lead = m[row][col];
      m[row] = m[row].map((x) => X.div(x, lead));
      m.forEach((r, i) => { if (i !== row && !X.isZero(r[col])) { const k = r[col]; m[i] = r.map((x, j) => (X.isZero(m[row][j]) ? x : X.sub(x, X.mul(k, m[row][j])))); } });
      where[col] = row++;
    }
    if (m.slice(row).some((r) => !X.isZero(r[size]))) return null;
    return Array.from({ length: size }, (_, c) => (where[c] === undefined ? X.ZERO : m[where[c]][size]));
  }

  // ---- Множители знаменателя ----

  const root = (v) => X.powRat(v, X.HALF);
  const two = Q(2n), four = Q(4n);
  // Многочлен степени выше второй → произведение многочленов не выше второй или null
  function split(c, ask) {
    const n = c.length - 1;
    if (n <= 2) return [c];
    const lead = c.at(-1), m = c.map((x) => X.div(x, lead)), zero = (i) => X.isZero(m[i]);
    const first = (list) => [list[0].map((x) => X.mul(x, lead)), ...list.slice(1)];
    if (n === 3 && zero(1) && zero(2)) { // x³ + q
      const s = ask.sign(m[0]), r = X.scale(X.powRat(s < 0 ? X.neg(m[0]) : m[0], Q(1n, 3n)), Q(BigInt(s)));
      return first([[r, X.UNIT], [X.mul(r, r), X.neg(r), X.UNIT]]);
    }
    if (n === 4 && zero(1) && zero(3)) { // x⁴ + px² + q
      const [q, , p] = m, D = X.sub(X.mul(p, p), X.scale(q, four));
      if (X.isZero(D)) return null;
      if (ask.sign(D) > 0) { const d = root(D); return first([X.sub(p, d), X.add(p, d)].map((r) => [X.scale(r, X.HALF), X.ZERO, X.UNIT])); }
      const s = root(q), k = root(X.sub(X.scale(s, two), p));
      return first([[s, k, X.UNIT], [s, X.neg(k), X.UNIT]]);
    }
    if (n === 4 && X.isOne(m[0]) && X.same(m[1], m[3])) { // x⁴ + ax³ + bx² + ax + 1: y = x + 1/x
      const [, a, b] = m, D = X.add(X.sub(X.mul(a, a), X.scale(b, four)), X.int(8));
      if (ask.sign(D) <= 0) return null;
      const d = root(D);
      return first([X.sub(a, d), X.add(a, d)].map((y) => [X.UNIT, X.scale(y, X.HALF), X.UNIT]));
    }
    return null;
  }

  // ---- Интеграл ----

  const evenRoot = (v) => X.mapGens(v, (g) => (g.kind === 'a' ? X.fromPoly(g.base) : undefined)); // 1/r·arctan(u/r) от знака r не зависит: |a| → a
  // ∫(Ax + B)/q^k; q = [c, b, a]
  function quadratic([B, A], q, k, key, ask) {
    const [c, b, a] = q, V = poly(q, key), out = [], line = X.add(X.scale(X.mul(a, X.genPow(xOf(key))), two), b);
    const D = X.sub(X.scale(X.mul(a, c), four), X.mul(b, b)); // > 0: корней нет
    const arcs = ask.sign(D) > 0;
    const half = X.scale(ask.over(A, a), X.HALF);
    if (!X.isZero(half)) out.push(k === 1 ? X.mul(half, arcs ? evaluate.log(ask.sign(a) > 0 ? V : X.neg(V)) : evaluate.log(X.abs(V))) : X.neg(X.div(X.scale(half, Q(1n, BigInt(k - 1))), X.powInt(V, BigInt(k - 1)))));
    let rest = X.sub(B, X.mul(half, b));
    for (let i = k; i > 1 && !X.isZero(rest); i--) {
      const m = X.scale(D, Q(BigInt(i - 1)));
      out.push(ask.over(X.mul(rest, line), X.mul(m, X.powInt(V, BigInt(i - 1))), m));
      rest = ask.over(X.scale(X.mul(rest, a), Q(BigInt(2 * (2 * i - 3)))), m);
    }
    if (X.isZero(rest)) return out;
    if (arcs) {
      const r = evenRoot(root(D));
      out.push(ask.over(X.scale(X.mul(rest, evaluate.call('arctan', ask.over(line, r))), two), r));
    } else {
      const r = evenRoot(root(X.neg(D)));
      out.push(ask.over(X.mul(rest, X.sub(evaluate.log(X.abs(X.sub(line, r))), evaluate.log(X.abs(X.add(line, r))))), r));
    }
    return out;
  }

  function integrate(v, key, ask) {
    const n = coefs(v.n, key), d = coefs(v.d, key);
    if (!n || !d) return null;
    const out = [], whole = (list) => list.forEach((c, i) => { if (!X.isZero(c)) out.push(X.scale(X.mul(c, X.powInt(X.genPow(xOf(key)), BigInt(i + 1))), Q(1n, BigInt(i + 1)))); });
    if (d.length === 1) { whole(n.map((c) => ask.over(c, d[0]))); return out; }
    const [q, r] = divide(n, d);
    whole(q);
    if (!r.length) return out;
    // множители: [коэффициенты, кратность]
    const known = forms.factorPoly(v.d), list = [];
    let scale = X.mul(X.rat(known.c), X.fromPoly(X.poly(Q1, known.m.filter(({ g }) => !derive.hasGen(g, key)))));
    for (const { g, e } of known.m) if (derive.hasGen(g, key)) list.push([[X.ZERO, X.UNIT], Number(e.p)]);
    for (const [S, k] of known.sums) {
      const c = coefs(S, key);
      if (!c) return null;
      if (c.length === 1) { scale = X.mul(scale, X.powInt(c[0], k)); continue; }
      const small = split(c, ask);
      if (!small) return null;
      for (const f of small) list.push([f, Number(k)]);
    }
    const total = list.reduce((s, [f, k]) => s + (f.length - 1) * k, 0);
    if (total !== d.length - 1 || total > 16) return null;
    // Σ неизвестные дроби = r/(scale·Π fᵏ)
    const terms = [], columns = [];
    list.forEach(([f, k], i) => {
      const others = list.reduce((s, [p, m], j) => (j === i ? s : times(s, power(p, m))), [X.UNIT]);
      for (let e = 1; e <= k; e++) for (let j = 0; j < f.length - 1; j++) {
        terms.push({ f, e, j });
        columns.push(times(times(others, power(f, k - e)), j ? [X.ZERO, X.UNIT] : [X.UNIT]));
      }
    });
    const right = r.map((c) => ask.over(c, scale));
    const found = linear(Array.from({ length: total }, (_, i) => [...columns.map((c) => c[i] || X.ZERO), right[i] || X.ZERO]));
    if (!found) return null;
    for (const c of found) ask.over(X.UNIT, X.fromPoly(c.d)); // буквы, при которых дроби другие
    for (let i = 0; i < terms.length;) {
      const { f, e } = terms[i], size = f.length - 1, own = found.slice(i, i + size);
      i += size;
      if (own.every(X.isZero)) continue;
      if (size === 2) { out.push(...quadratic([own[0], own[1]], f, e, key, ask)); continue; }
      const V = poly(f, key), c = ask.over(own[0], f[1]);
      out.push(e === 1 ? X.mul(c, evaluate.log(X.abs(V))) : X.neg(X.div(X.scale(c, Q(1n, BigInt(e - 1))), X.powInt(V, BigInt(e - 1)))));
    }
    return out;
  }

  Calc.engine.rational = { coefs, poly, plus, times, divide, linear, integrate, xOf, evenRoot };
})();
