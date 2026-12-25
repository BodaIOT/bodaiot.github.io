'use strict';
// Уравнения с одной неизвестной, в том числе с параметрами.
//
//   equation.solve(rel, { angle })   результат (вид — в docs/ARCHITECTURE.md, раздел «Результат solve»)
//
// Для inequality.js и system.js (этап 4). Порядок: open(…), затем остальное; настройки exact.context общие на всю задачу.
//   equation.open(ast, options, letters)   начинает расчёт: выбирает основание логарифмов, заводит общий task
//   equation.items(rel, node, options)     { items, all, conditions }: корни относительно буквы node, проверенные и
//                                          дополненные перебором; Hard, если полнота не установлена
//   equation.display(node, item, { k, only })  [главные строки, строки ниже] для одного корня
//   equation.conditions(list)              [{ op, v }] → узлы условий a ≠ 0
//
// Ход решения:
//   1. F = левая − правая часть как точное значение exact.js. Числитель раскладываем на множители и сводим
//      к многочлену от одной образующей (x, 2^x, ln x, sin x, √(x+3)…), затем обращаем её.
//      Каждый шаг может добавить посторонние корни, но не потерять настоящие. Если шаг не доказан: complete = false.
//   2. Каждый кандидат подставляем в исходное уравнение (check): так уходят посторонние и нарушающие ОДЗ.
//   3. Перебор по оси или по периоду (roots.scan) ищет пропущенное. Найденный корень пробуем узнать
//      (1/2, √3, π/4…) и доказать точной подстановкой, иначе он приближённый.
//
// Корень внутри: { v, p?, approx? }, где v — значение exact.js, p — период серии v + p·k. У приближённого
// корня v это рациональное число, близкое к настоящему, а в вычислениях с ним используется только double.
(function () {
  const { ast: A, numeric, precise } = Calc.core;
  const X = Calc.engine.exact;
  const { evaluate, forms, roots } = Calc.engine;
  const { Q, Q1, HALF } = X;

  class Hard extends Error {} // способ не подходит: остаётся численный поиск
  const LIMIT = 2500; // мс на уравнение; дальше только то, что уже найдено
  const MAX_DEPTH = 16;
  const MAX_ROOTS = 40; // больше корней списком не показываем
  let task = null; // { x: образующая неизвестной, node, key, ast, options, conditions, until, depth }

  const soft = (e) => e instanceof Hard || e instanceof X.TooBig || e instanceof X.Unsure || e instanceof X.Undefined || e instanceof evaluate.Unsupported || e instanceof RangeError;
  const tick = () => { X.refresh(); if (performance.now() > task.until) throw new Hard('время'); };

  // ---- Мелочи ----

  const pi2 = () => X.scale(evaluate.halfTurn(), Q(2n));
  const half = (v) => X.scale(v, HALF);
  const number = (v) => { // значение без букв → double; NaN, если точности не хватает
    const q = X.ratOf(v);
    if (q) return ratio(q);
    const r = numeric.estimate(forms.toAst(v), {}, task.options);
    if (!r) return NaN;
    return r.e <= 1e-9 * Math.abs(r.v) ? r.v : X.precise(v) ?? finer(v)?.v ?? r.v;
  };
  const finer = (v) => { const p = precise(forms.toAst(v), {}, task.options); return p && p.e <= 1e-7 * Math.abs(p.v) ? p : null; };
  // Хватает ли точности на шесть верных знаков: в 5·10⁶ − √(25·10¹² − 1) у double их не остаётся
  const vague = (v) => {
    if (X.ratOf(v)) return false;
    const r = numeric.estimate(forms.toAst(v), {}, task.options);
    return !!r && !(r.e <= 1e-7 * Math.abs(r.v)) && X.precise(v) === null && !finer(v);
  };
  function ratio(q) { // без переполнения на длинных дробях
    const shift = Math.max(0, X.bits(q.p) - 1000, X.bits(q.q) - 1000);
    return shift ? Number(q.p >> BigInt(shift)) / Number(q.q >> BigInt(shift)) : Number(q.p) / Number(q.q);
  }
  const near = (x) => { if (!Number.isFinite(x)) throw new Hard('не число'); return X.rat(A.rational(A.num(x))); };
  const sign = (v, approx) => (approx ? Math.sign(number(v)) : X.sign(v));
  const gensOf = (P) => X.gens({ n: P, d: X.ONE });

  // Входит ли неизвестная в образующую, многочлен, значение
  function inGen(g) {
    if (!g.free) return false;
    if (g === task.x) return true;
    switch (g.kind) {
      case 's': return false;
      case 'f': return g.args.some(inside);
      case 'w': return inside(g.base) || inside(g.exp);
      default: return inPoly(g.base);
    }
  }
  const inPoly = (P) => gensOf(P).some(inGen);
  const inside = (v) => inPoly(v.n) || inPoly(v.d);

  const none = () => ({ items: [], all: false, complete: true });
  const set = (...items) => ({ items, all: false, complete: true });
  function union(...sets) {
    return { items: sets.flatMap((s) => s.items), all: sets.some((s) => s.all), complete: sets.every((s) => s.complete) };
  }
  const each = (list, f) => union(none(), ...list.map(f));
  const attempt = (f) => { try { return f(); } catch (e) { if (soft(e)) return { items: [], all: false, complete: false }; throw e; } };

  // Для разбора случаев: при каких значениях букв меняется вид уравнения. |x| = a·x: множитель a − 1 сокращается
  const note = (v) => { if (task.options.record && X.isFree(v)) task.options.record.push(forms.toAst(v)); };

  // Условие на параметры: v ≠ 0 или v ≥ 0
  function require(op, v) {
    if (X.isFree(v) && !(op === '>=' && X.valueNonneg(v))) task.conditions.push({ op, v });
  }
  // Условие, при котором корень вообще есть (√x = a только при a ≥ 0). Два корня с разными условиями одним списком не описать.
  function exists(...list) {
    const id = list.map(X.key).join(' ');
    if (list.every((v) => !X.isFree(v) || X.valueNonneg(v))) return;
    if (task.options.apart) return; // условие каждого корня потом найдёт inequality.split
    if (task.exists && task.exists !== id) throw new Hard('у корней разные условия');
    task.exists = id;
    list.forEach((v) => require('>=', v));
  }

  // ---- Уравнение F = 0 ----

  function zeros(F, approx = false) {
    return attempt(() => {
      tick();
      if (task.depth > MAX_DEPTH) throw new Hard('глубина');
      task.depth++;
      try {
        if (X.isZero(F)) return { items: [], all: true, complete: true };
        return inside(F) ? polynomial(F.n, approx) : none();
      } finally { task.depth--; }
    });
  }

  function polynomial(P, approx) {
    const { c, m } = X.content(P);
    const own = m.filter(({ g }) => inGen(g)).map(({ g }) => attempt(() => zeroOf(g)));
    const rest = X.pscale(P, X.qdiv(Q1, c), X.minv(m));
    m.filter(({ g }) => g.free && !inGen(g)).forEach(({ g }) => note(X.genPow(g)));
    if (!inPoly(rest)) { note(X.fromPoly(rest)); return union(none(), ...own); }
    const G = gensOf(rest).filter(inGen);
    let parts = [rest];
    if (!approx && gensOf(rest).length > 1) {
      const f = forms.factorPoly(rest);
      if (f.sums.length) {
        parts = f.sums.map(([S]) => S).filter(inPoly);
        f.sums.forEach(([S]) => { if (!inPoly(S)) note(X.fromPoly(S)); });
      }
    }
    if (parts.length > 1) return union(...own, ...parts.map((S) => attempt(() => polynomial(S, approx))));
    const found = attempt(() => (G.length === 1 && G[0].name !== 'sign' ? single(parts[0], G[0], approx) : several(parts[0], G, approx)));
    // sin(x³) = 4: синус столько не бывает, искать корни перебором незачем
    if (!own.length && task.depth === 1 && G.length === 1 && ['sin', 'cos'].includes(G[0].name) && found.complete && !found.items.length && !found.all) task.empty = true;
    return union(...own, found);
  }

  const zeroOf = (g) => {
    if (g.kind === 'w') return inside(g.base) ? zeros(g.base) : none();
    return invert(g, X.ZERO, false);
  };

  // Показатели g в многочлене и коэффициенты: P = Σ c[i]·t^i, t = g^step
  function collect(P, g) {
    const terms = [...P.values()].map((t) => {
      const f = t.m.find((x) => x.g === g);
      return { e: f ? f.e : X.Q0, v: X.fromPoly(X.poly(t.c, t.m.filter((x) => x !== f))) };
    });
    const step = terms.reduce((s, { e }) => (e.p === 0n ? s : s ? Q(X.gcd(s.p * e.q, e.p * s.q), s.q * e.q) : Q(e.p < 0n ? -e.p : e.p, e.q)), null);
    const c = [];
    for (const { e, v } of terms) {
      const i = Number(X.qdiv(e, step).p);
      if (i > 60) throw new Hard('степень');
      while (c.length <= i) c.push(X.ZERO);
      c[i] = X.add(c[i], v);
    }
    return { step, c };
  }

  function single(P, g, approx) {
    const { step, c } = collect(P, g);
    return each(solvePolynomial(c, approx), (t) => (step.p === 1n && step.q === 1n && ['sin', 'cos'].includes(g.name) ? circular(g.name, g.args[0], t) : fromPower(g, step, t)));
  }
  // sin u = t или cos u = t, где t — корень многочлена: 8c³ − 6c + 1 = 0 даёт u = 2π/9
  function circular(name, u, t) {
    const a = t.approx && t.poly ? turnOfRoot(t.poly, number(t.v)) : null;
    if (!a) return trigonometric(name, u, t.v, t.approx);
    const H = evaluate.halfTurn(), angle = X.scale(H, a), full = pi2(), start = name === 'cos' ? angle : X.sub(half(H), angle);
    return union(series(u, start, full), series(u, name === 'cos' ? X.neg(angle) : X.sub(H, start), full));
  }

  // g^(p/q) = t
  function fromPower(g, { p, q }, t) {
    const free = X.isFree(t.v), s = free ? 1 : sign(t.v, t.approx);
    if (s < 0 && (q % 2n === 0n || p % 2n === 0n)) return none();
    if (free && q % 2n === 0n) exists(t.v);
    const e = Q(q, p);
    let v = t.v;
    if (p !== q) v = t.approx ? near(Math.sign(number(v)) ** Number(q) * Math.abs(number(v)) ** (Number(q) / Number(p))) : plainRoot(X.powRat(v, e));
    const plus = invert(g, v, t.approx);
    return p % 2n === 0n && s && !X.genNonneg(g) ? union(invert(g, X.neg(v), t.approx), plus) : plus;
  }
  // перед корнем стоит ±, поэтому модуль можно снять
  const plainRoot = (v) => (X.isFree(v) && X.gens(v).some((g) => g.kind === 'a') ? X.mapGens(v, (g) => (g.kind === 'a' ? X.fromPoly(g.base) : undefined)) : v);

  // ---- Обращение образующей: g(x) = v ----

  const apply = (name, v, approx) => (approx ? near(numeric.value(A.fn(name, forms.decimal(X.ratOf(v)).approx ? A.num(number(v)) : forms.toAst(v)), {}, task.options) ?? NaN) : evaluate.call(name, v));
  const logarithm = (v, approx) => (approx ? near(Math.log(number(v)) / (X.context.unit === 'e' ? 1 : Math.log(Number(X.context.unit)))) : evaluate.log(v));
  const unitValue = () => (X.context.unit === 'e' ? X.genPow(X.constGen('e')) : X.int(X.context.unit));
  const exponent = (v, approx) => (approx ? near(number(unitValue()) ** number(v)) : evaluate.power(unitValue(), v));

  function invert(g, v, approx) {
    const free = X.isFree(v);
    const to = (u, w) => zeros(X.sub(u, w), approx);
    switch (g.kind) {
      case 's': return set({ v, approx });
      case 'r': case 'u': return to(X.fromPoly(g.base), v);
      case 'a': {
        const u = X.fromPoly(g.base);
        if (X.isZero(v)) return zeros(u);
        if (free) exists(v); else if (sign(v, approx) < 0) return none();
        return union(to(u, X.neg(v)), to(u, v));
      }
      case 'w': {
        if (!free && sign(v, approx) <= 0) return none();
        const up = inside(g.exp), down = inside(g.base);
        if (up && down) throw new Hard('x^x');
        if (up) return to(g.exp, approx ? near(number(logarithm(v, true)) / number(evaluate.log(g.base))) : X.div(evaluate.log(v), evaluate.log(g.base)));
        return to(g.base, approx ? near(number(v) ** (1 / number(g.exp))) : evaluate.power(v, X.inverse(g.exp)));
      }
      default:
    }
    const [u] = g.args, name = g.name;
    if (name === 'log') return to(u, exponent(v, approx));
    if (A.TRIG.includes(name)) return trigonometric(name, u, v, approx);
    if (A.ARC.includes(name)) {
      if (!free) { // множество значений
        const r = number(X.div(v, evaluate.halfTurn())), eps = approx ? 0 : 1e-12;
        const [lo, hi] = ['arccos', 'arccot', 'arcsec'].includes(name) ? [0, 1] : [-0.5, 0.5];
        if (r < lo - eps || r > hi + eps) return none();
      } else {
        const low = ['arccos', 'arccot', 'arcsec'].includes(name) ? X.ZERO : X.neg(half(evaluate.halfTurn()));
        exists(X.sub(v, low), X.sub(X.add(low, evaluate.halfTurn()), v));
      }
      return to(u, apply(name.slice(3), v, approx));
    }
    if (A.HYP.includes(name)) {
      const pair = name === 'cosh' || name === 'sech';
      if (X.isZero(v)) return name === 'sinh' || name === 'tanh' ? zeros(u) : none();
      if (!free) {
        const x = number(v);
        if ((name === 'cosh' && x < 1 - 1e-12) || (name === 'sech' && (x <= 0 || x > 1 + 1e-12)) || (name === 'tanh' && Math.abs(x) >= 1) || (name === 'coth' && Math.abs(x) <= 1)) return none();
      }
      const w = apply('ar' + name, v, approx);
      return pair ? union(to(u, w), to(u, X.neg(w))) : to(u, w);
    }
    if (A.ARH.includes(name)) {
      if (!free && ['arcosh', 'arsech'].includes(name) && sign(v, approx) < 0) return none();
      return to(u, apply(name.slice(2), v, approx));
    }
    throw new Hard(name);
  }

  function trigonometric(name, u, v, approx) {
    const H = evaluate.halfTurn(), full = pi2();
    if (name === 'sec' || name === 'csc') {
      if (X.isZero(v)) return none();
      return trigonometric(name === 'sec' ? 'cos' : 'sin', u, approx ? near(1 / number(v)) : X.inverse(v), approx);
    }
    if (name === 'cot') {
      if (X.isZero(v)) return series(u, half(H), H);
      return trigonometric('tan', u, approx ? near(1 / number(v)) : X.inverse(v), approx);
    }
    if (name === 'tan') return series(u, apply('arctan', v, approx), H, approx);
    if (X.isZero(v)) return series(u, name === 'sin' ? X.ZERO : half(H), H);
    const inner = X.isFree(v) ? 1 : approx ? Math.sign(1 - Math.abs(number(v))) : X.sign(X.sub(X.UNIT, X.mul(v, v)));
    if (inner < 0) return none();
    const a = apply(name === 'sin' ? 'arcsin' : 'arccos', v, approx);
    if (inner === 0) return series(u, a, full, approx);
    return union(series(u, a, full, approx), series(u, name === 'sin' ? X.sub(H, a) : X.neg(a), full, approx));
  }

  function linear(u) { // u = α·x + β или null
    if (inPoly(u.d)) return null;
    let alpha = X.ZERO, beta = X.ZERO;
    const d = X.fromPoly(u.d);
    for (const t of u.n.values()) {
      const dep = t.m.filter(({ g }) => inGen(g));
      if (!dep.length) { beta = X.add(beta, X.div(X.fromPoly(X.poly(t.c, t.m)), d)); continue; }
      if (dep.length > 1 || dep[0].g !== task.x || !X.qeq(dep[0].e, Q1)) return null;
      alpha = X.add(alpha, X.div(X.fromPoly(X.poly(t.c, t.m.filter((f) => f !== dep[0]))), d));
    }
    return X.isZero(alpha) ? null : { alpha, beta };
  }

  // u(x) = a + P·k при всех целых k
  const MANY = 12;
  function series(u, a, P, approx = false) {
    const l = linear(u);
    if (l) {
      const p = X.div(P, l.alpha);
      if (X.isFree(l.alpha)) require('≠', l.alpha);
      return set({ v: X.div(X.sub(a, l.beta), l.alpha), p: !X.isFree(p) && X.sign(p) < 0 ? X.neg(p) : p, approx });
    }
    if (X.isFree(a) || X.isFree(P)) throw new Hard('параметр');
    // sin(π·cos x) = 0: при внутренней функции с ограниченными значениями подходит конечное число k
    const found = [];
    let low, high;
    const endless = () => { // sin(x²) = 1/2: k любое, корни запишет families
      if (!task.families || approx) throw new Hard('бесконечно много k');
      const shift = X.fromPoly(new Map([...u.n].filter(([, t]) => !t.m.some(({ g }) => inGen(g))))), c = X.pconst(u.d) ? X.div(shift, X.fromPoly(u.d)) : X.ZERO;
      const own = X.isZero(c) || !(X.ratOf(X.div(c, evaluate.halfTurn())) || !X.isZero(evaluate.splitTurn(a).rest)); // sin(x² − π/4): угол переносим направо
      task.families.push(own ? { u, v: a, p: P } : { u: X.sub(u, c), v: X.sub(a, c), p: P });
      return none();
    };
    try { [low, high] = turns(u, a, P); } catch (e) { if (e instanceof Hard) return endless(); throw e; }
    const order = Array.from({ length: high - low + 1 }, (_, i) => low + i).sort((x, y) => Math.min(x - low, high - x) - Math.min(y - low, high - y)); // с краёв: так бесконечность видна сразу
    for (const k of order) {
      const s = zeros(X.sub(u, X.add(a, X.scale(P, Q(BigInt(k))))), approx);
      if (!s.complete || ((s.items.length || s.all) && (k < low + 2 || k > high - 2))) return endless();
      found.push(s);
    }
    return union(...found);
  }

  // Какие k возможны: по значениям u на сетке, с запасом. sin(x² + 100) = 0 начинается с k = 32
  function turns(u, a, P) {
    const f = numeric.compile(forms.toAst(u), task.options), start = number(a), step = number(P);
    let low = Infinity, high = -Infinity;
    for (const x of roots.grid({ step: 0.05 })) {
      const y = (f({ [task.key]: x }) - start) / step;
      if (Number.isFinite(y)) { low = Math.min(low, y); high = Math.max(high, y); }
    }
    if (low > high) return [-MANY, MANY];
    if (high - low > 2 * MANY) throw new Hard('бесконечно много k');
    return [Math.floor(low) - 3, Math.ceil(high) + 3];
  }

  // ---- Многочлен от одной величины: Σ c[i]·t^i = 0, коэффициенты без неизвестной ----

  // (x + e)⁹ = 3: сдвиг t = y − c[n−1]/(n·c[n]) убирает второй член, и от многочлена остаётся y⁹ = 3
  function recentered(c) {
    const n = c.length - 1;
    if (n > 12 || X.isZero(c[n - 1])) return null;
    const s = X.div(c[n - 1], X.scale(c[n], Q(BigInt(n)))), d = c.slice();
    for (let i = 0; i < n; i++) for (let j = n - 1; j >= i; j--) d[j] = X.sub(d[j], X.mul(s, d[j + 1])); // схема Горнера
    const k = d.reduce((g, x, i) => (X.isZero(x) ? g : Number(X.gcd(BigInt(g), BigInt(i)))), 0);
    if (k < 2 && !d.every(X.ratOf)) return null;
    if (d.slice(1, n).every(X.isZero) || !d.some(X.isFree)) return solvePolynomial(d).map((t) => ({ ...t, v: X.sub(t.v, s), poly: undefined, guess: t.approx }));
    return null;
  }
  function solvePolynomial(c, approx = false) {
    tick();
    c = c.slice();
    while (c.length && X.isZero(c[c.length - 1])) c.pop();
    if (c.length < 2) return [];
    note(c.at(-1));
    if (X.isZero(c[0])) return [{ v: X.ZERO }, ...solvePolynomial(c.slice(1), approx)].filter((t, i) => !i || !X.isZero(t.v));
    const n = c.length - 1;
    if (n === 1) { require('≠', c[1]); return [{ v: X.div(X.neg(c[0]), c[1]), approx }]; }
    const rational = c.map(X.ratOf);
    if (approx) { task.rough = true; return roots.numeric(c.map(number)).map((x) => ({ v: near(x), approx: true })); }
    if (rational.every(Boolean)) {
      const den = rational.reduce((s, q) => X.lcm(s, q.q), 1n);
      return integerRoots(rational.map((q) => q.p * (den / q.q)));
    }
    const k = c.reduce((s, x, i) => (X.isZero(x) ? s : Number(X.gcd(BigInt(s), BigInt(i)))), 0);
    if (k > 1) return solvePolynomial(c.filter((_, i) => i % k === 0)).flatMap((y) => rootsOf(y, k));
    if (n === 2) return quadratic(c[2], c[1], c[0]);
    const moved = recentered(c);
    if (moved) return moved;
    if (c.some(X.isFree)) throw new Hard('параметр в старшей степени');
    task.rough = true;
    return roots.numeric(c.map(number)).map((x) => ({ v: near(x), approx: true, guess: true }));
  }
  function quadratic(a, b, c) {
    require('≠', a);
    const D = X.sub(X.mul(b, b), X.scale(X.mul(a, c), Q(4n)));
    const twice = X.scale(a, Q(2n)), mid = X.div(X.neg(b), twice);
    if (X.isZero(D)) return [{ v: mid }];
    if (!X.isFree(D) && X.sign(D) < 0) return [];
    const shift = X.div(plainRoot(X.powRat(D, HALF)), twice);
    return [{ v: X.sub(mid, shift) }, { v: X.add(mid, shift) }];
  }
  function rootsOf(y, k) { // t^k = y
    const s = X.isFree(y.v) ? 1 : sign(y.v, y.approx);
    if (s < 0 && k % 2 === 0) return [];
    const v = y.approx ? near(Math.sign(number(y.v)) * Math.abs(number(y.v)) ** (1 / k)) : plainRoot(X.powRat(y.v, Q(1n, BigInt(k))));
    return k % 2 || !s ? [{ v, approx: y.approx }] : [{ v: X.neg(v), approx: y.approx }, { v, approx: y.approx }];
  }

  const poly = (ints) => ints.map((x) => X.rat(Q(x)));
  function integerRoots(c) {
    const out = [];
    for (const f of roots.factor(roots.squareFree(c))) {
      const n = f.length - 1;
      if (n === 1) out.push({ v: X.rat(Q(-f[0], f[1])) });
      else if (n === 2) out.push(...quadratic(...poly(f).reverse()));
      else {
        const list = special(f);
        if (list && list.every((t) => !t.approx)) { out.push(...list); continue; }
        const real = roots.real(f).map((q) => ({ v: X.rat(q), approx: true, poly: f }));
        if (n === 3 && real.length === 1) real[0].alt = cardano(f);
        out.push(...real);
      }
    }
    return out;
  }
  // Неприводимый многочлен, который решается заменой: (x+1)³ = 5, биквадратный, возвратный 4-й степени.
  function special(f) {
    const n = f.length - 1;
    const gap = (c) => c.reduce((s, x, i) => (x ? Number(X.gcd(BigInt(s), BigInt(i))) : s), 0);
    const inPower = (c, h) => {
      const k = gap(c);
      if (k < 2) return null;
      return solvePolynomial(poly(c.filter((_, i) => i % k === 0))).flatMap((y) => rootsOf(y, k)).map((t) => ({ ...t, v: X.add(t.v, X.rat(h)) }));
    };
    const h = Q(-f[n - 1], BigInt(n) * f[n]);
    const direct = inPower(shifted(f, h), h);
    if (direct) return direct;
    if (n === 4) {
      const r = Q(f[1], f[3] || 1n); // a·x⁴ + b·x³ + c·x² + b·r·x + a·r²: y = x + r/x
      if (f[3] && X.qeq(Q(f[0], f[4]), X.qmul(r, r))) {
        const c = [X.rat(X.qsub(Q(f[2]), X.qmul(Q(2n * f[4]), r))), X.rat(Q(f[3])), X.rat(Q(f[4]))];
        return solvePolynomial(c).flatMap((y) => quadratic(X.UNIT, X.neg(y.v), X.rat(r)));
      }
    }
    return null;
  }
  function shifted(f, h) { // f(y + h) с целыми коэффициентами
    let c = f.map((x) => Q(x));
    const n = c.length;
    for (let i = 0; i < n; i++) for (let j = n - 2; j >= i; j--) c[j] = X.qadd(c[j], X.qmul(c[j + 1], h));
    const den = c.reduce((s, q) => X.lcm(s, q.q), 1n);
    return c.map((q) => q.p * (den / q.q));
  }
  function cardano([d, c, b, a]) { // единственный действительный корень кубического
    try {
      const p = Q(3n * a * c - b * b, 3n * a * a), q = Q(2n * b ** 3n - 9n * a * b * c + 27n * a * a * d, 27n * a ** 3n);
      const D = X.qadd(X.qmul(X.qmul(q, q), Q(1n, 4n)), X.qmul(X.qmul(p, X.qmul(p, p)), Q(1n, 27n)));
      const s = X.powRat(X.rat(D), HALF), m = X.rat(X.qmul(q, Q(-1n, 2n))), third = Q(1n, 3n);
      return X.add(X.add(X.powRat(X.add(m, s), third), X.powRat(X.sub(m, s), third)), X.rat(Q(-b, 3n * a)));
    } catch (e) { if (soft(e)) return undefined; throw e; }
  }

  // ---- Несколько образующих с неизвестной ----

  function several(P, G, approx) {
    const v = X.fromPoly(P);
    if (approx) throw new Hard('приближённые коэффициенты');
    const module = G.find((g) => g.kind === 'a') || G.find((g) => g.kind === 'f' && g.name === 'sign');
    if (module) return module.kind === 'a' ? branches(v, module, X.fromPoly(module.base)) : signs(v, module);
    const radical = rootGen(P, G);
    if (radical) return eliminate(P, G, radical);
    const names = G.map((g) => (g.kind === 'f' ? g.name : g.kind));
    if (names.some((n) => A.HYP.includes(n))) return zeros(hyperbolicToExp(v));
    if (names.every((n) => n === 'log')) return logarithms(P);
    if (names.every((n) => A.TRIG.includes(n))) return trigonometry(P, G);
    if (names.every((n) => n === 'w' || n === 's') && names.includes('w')) return exponentials(P, G);
    throw new Hard('смешанное уравнение');
  }

  // |u| это u или −u; лишнее уберёт проверка
  function branches(v, g, u) {
    const put = (w) => zeros(X.mapGens(v, (h) => (h === g ? w : undefined)));
    return union(put(u), put(X.neg(u)));
  }
  function signs(v, g) {
    const put = (k) => zeros(X.mapGens(v, (h) => (h === g ? X.int(k) : undefined)));
    return union(put(1), put(-1), zeros(g.args[0]));
  }

  // ---- Корни ----

  function rootGen(P, G) {
    const list = G.filter((g) => g.kind !== 'w' && [...P.values()].some((t) => t.m.some((f) => f.g === g && f.e.q !== 1n)));
    // сначала внешний корень
    return list.find((g) => g.kind === 'r' && gensOf(g.base).some((h) => h.kind === 'r')) || list.find((g) => g.kind === 'r') || list[0];
  }
  const degreeOf = (P, g) => [...P.values()].reduce((s, t) => { const f = t.m.find((x) => x.g === g); return f ? X.lcm(s, f.e.q) : s; }, 1n);
  function split(P, g, L) { // P = Σ out[i]·g^(i/L)
    const out = Array.from({ length: Number(L) }, () => new Map());
    for (const t of P.values()) {
      const f = t.m.find((x) => x.g === g), e = f ? f.e : X.Q0, k = Q(X.qfloor(e)), i = Number(X.qmul(X.qsub(e, k), Q(L)).p);
      out[i] = X.padd(out[i], X.poly(t.c, t.m.flatMap((x) => (x !== f ? [x] : k.p ? [{ g, e: k }] : []))));
    }
    return out;
  }
  function eliminate(P, G, g) {
    const L = degreeOf(P, g);
    if (L > 6n) throw new Hard('корень высокой степени');
    if (g.kind === 'r') { const s = substitute(P, G, g, L); if (s) return s; }
    // Норма: определитель умножения на P в базисе 1, ρ, …, ρ^(L−1). Обращается в ноль везде, где P = 0.
    const rows = Array.from({ length: Number(L) }, (_, j) => split(j ? X.pmul(P, X.genPoly(g, Q(BigInt(j), L))) : P, g, L));
    const N = determinant(rows);
    if (!N.size) throw new Hard('норма равна нулю');
    return zeros(X.fromPoly(N));
  }
  function determinant(rows) {
    if (rows.length === 1) return rows[0][0];
    let s = new Map();
    rows[0].forEach((c, j) => {
      if (!c.size) return;
      tick();
      s = X.padd(s, X.pmul(c, determinant(rows.slice(1).map((r) => r.filter((_, i) => i !== j)))), Q(j % 2 ? -1n : 1n));
    });
    return s;
  }
  // t = √u: если u линейно, x выражается через t; если x входит только через u, получаем многочлен от t.
  function substitute(P, G, g, L) {
    if (G.length !== 2 || !G.includes(task.x)) return null;
    const base = X.fromPoly(g.base), l = linear(base);
    const parts = split(P, g, L).map(X.fromPoly);
    if (l && !X.isFree(l.alpha)) {
      const t = X.symGen(A.sym('t', 'root')), T = X.genPow(t);
      const back = (w) => X.div(X.sub(X.powInt(w, L), l.beta), l.alpha), x = back(T);
      const F = parts.reduce((s, c, i) => X.add(s, X.mul(X.mapGens(c, (h) => (h === task.x ? x : undefined)), i ? X.powInt(T, BigInt(i)) : X.UNIT)), X.ZERO);
      if (gensOf(F.n).length > 1 && gensOf(F.n).some((h) => h.kind !== 's' && h.free)) return null;
      const { step, c } = collect(F.n, t);
      const list = solvePolynomial(c).flatMap((y) => (step.p === 1n ? [y] : rootsOf(y, Number(step.p))));
      const items = [];
      for (const y of list) {
        if (L % 2n === 0n) { if (X.isFree(y.v)) exists(y.v); else if (sign(y.v, y.approx) < 0) continue; }
        items.push({ v: y.approx ? near((number(y.v) ** Number(L) - number(l.beta)) / number(l.alpha)) : back(y.v), approx: y.approx });
      }
      return set(...items);
    }
    const digits = (v) => { // по степеням u
      if (inPoly(v.d)) return null;
      let { step, c } = X.isZero(v) || !inside(v) ? { step: Q1, c: [v] } : collect(v.n, task.x);
      if (!X.qeq(step, Q1)) { if (step.q !== 1n) return null; c = spread(c, Number(step.p)); }
      const b = collect(g.base, task.x), B = spread(b.c, Number(b.step.p)), out = [];
      if (b.step.q !== 1n) return null;
      while (c.length) {
        const q = [], r = c.slice();
        for (let i = r.length - B.length; i >= 0; i--) {
          q[i] = X.div(r[i + B.length - 1], B[B.length - 1]);
          B.forEach((x, j) => { r[i + j] = X.sub(r[i + j], X.mul(x, q[i])); });
        }
        if (r.slice(1).some((x) => !X.isZero(x))) return null;
        out.push(r[0]);
        c = q;
      }
      return out;
    };
    if (gensOf(g.base).filter(inGen).some((h) => h !== task.x)) return null;
    const c = [];
    for (const [i, part] of parts.entries()) {
      const d = digits(part);
      if (!d) return null;
      d.forEach((x, j) => { const at = i + j * Number(L); while (c.length <= at) c.push(X.ZERO); c[at] = x; });
    }
    return each(solvePolynomial(c), (t) => {
      if (L % 2n === 0n) { if (X.isFree(t.v)) exists(t.v); else if (sign(t.v, t.approx) < 0) return none(); }
      return zeros(X.sub(base, t.approx ? near(number(t.v) ** Number(L)) : X.powInt(t.v, L)), t.approx);
    });
  }
  const spread = (c, k) => (k === 1 ? c : c.flatMap((x, i) => (i < c.length - 1 ? [x, ...Array(k - 1).fill(X.ZERO)] : [x])));

  // ---- Логарифмы: Σ kᵢ·ln Aᵢ = C → Π Aᵢ^kᵢ = e^C ----

  function logarithms(P) {
    const list = [];
    let C = X.ZERO;
    for (const t of P.values()) {
      const logs = t.m.filter(({ g }) => inGen(g));
      const k = X.fromPoly(X.poly(t.c, t.m.filter((f) => !logs.includes(f))));
      if (!logs.length) { C = X.add(C, k); continue; }
      if (logs.length > 1 || !X.qeq(logs[0].e, Q1)) throw new Hard('произведение логарифмов');
      list.push([k, logs[0].g.args[0]]);
    }
    const ratios = list.map(([k]) => X.ratOf(X.div(k, list[0][0])));
    if (!ratios.every(Boolean)) throw new Hard('логарифмы по разным основаниям');
    const den = ratios.reduce((s, q) => X.lcm(s, q.q), 1n);
    let left = X.UNIT, right = exponent(X.neg(X.scale(X.div(C, list[0][0]), Q(den))), false);
    list.forEach(([, a], i) => {
      const n = ratios[i].p * (den / ratios[i].q);
      if (n > 12n || n < -12n) throw new Hard('степень');
      if (n > 0n) left = X.mul(left, X.powInt(a, n)); else right = X.mul(right, X.powInt(a, -n));
    });
    return zeros(X.sub(left, right));
  }

  // ---- Показательные: каждый одночлен это e^(E(x)); если E отличаются на кратные δ, замена t = e^δ ----

  function exponentials(P, G) {
    const powerOfX = G.some((g) => g.kind === 'w' && inside(g.base));
    if (G.includes(task.x) && !powerOfX) throw new Hard('x и 2^x');
    const terms = [...P.values()].map((t) => {
      const dep = t.m.filter(({ g }) => inGen(g));
      const c = X.fromPoly(X.poly(t.c, t.m.filter((f) => !dep.includes(f))));
      const E = dep.reduce((s, { g, e }) => X.add(s, X.scale(g.kind === 'w' ? X.mul(g.exp, evaluate.log(g.base)) : evaluate.log(X.genPow(g)), e)), X.ZERO);
      return { c, E };
    });
    const moved = terms.map(({ E }) => X.sub(E, terms[0].E));
    const delta = moved.find((E) => !X.isZero(E));
    if (!delta) throw new Hard('показатели');
    const ratios = moved.map((E) => (X.isZero(E) ? X.Q0 : X.ratOf(X.div(E, delta))));
    if (!ratios.every(Boolean)) throw new Hard('разные показатели');
    const den = ratios.reduce((s, q) => X.lcm(s, q.q), 1n);
    const n = ratios.map((q) => Number(q.p * (den / q.q))), low = Math.min(...n);
    if (Math.max(...n) - low > 40) throw new Hard('степень');
    const c = Array.from({ length: Math.max(...n) - low + 1 }, () => X.ZERO);
    terms.forEach((t, i) => { c[n[i] - low] = X.add(c[n[i] - low], t.c); });
    return each(solvePolynomial(c), (t) => {
      if (!X.isFree(t.v) && sign(t.v, t.approx) <= 0) return none();
      return zeros(X.sub(X.scale(delta, Q(1n, den)), logarithm(t.v, t.approx)), t.approx);
    });
  }
  const hyperbolicToExp = (v) => X.mapGens(v, (g) => {
    if (g.kind !== 'f' || !A.HYP.includes(g.name)) return undefined;
    const t = evaluate.power(X.genPow(X.constGen('e')), g.args[0]), s = X.inverse(t);
    const sh = half(X.sub(t, s)), ch = half(X.add(t, s));
    return { sinh: () => sh, cosh: () => ch, tanh: () => X.div(sh, ch), coth: () => X.div(ch, sh), sech: () => X.inverse(ch), csch: () => X.inverse(sh) }[g.name]();
  });

  // ---- Тригонометрия ----

  function trigonometry(P, G) {
    const two = equalFunctions(P, G);
    if (two) return two;
    const args = [...new Map(G.map((g) => [X.key(g.args[0]), g.args[0]])).values()];
    const integers = (list) => { // qᵢ = nᵢ·step
      if (!list.every(Boolean)) return null;
      const step = list.reduce((s, q) => Q(X.gcd(s.p * q.q, q.p * s.q), s.q * q.q), list[0]);
      const n = list.map((q) => Number(X.qdiv(q, step).p));
      return n.every((k) => Math.abs(k) <= 12) ? { step, n } : null;
    };
    let theta, shape = integers(args.map((u) => X.ratOf(X.div(u, args[0]))));
    let shifts = args.map(() => null);
    if (shape) theta = X.scale(args[0], shape.step);
    else {
      const lines = args.map(linear);
      if (!lines.every(Boolean)) throw new Hard('разные аргументы');
      shape = integers(lines.map((l) => X.ratOf(X.div(l.alpha, lines[0].alpha))));
      if (!shape) throw new Hard('несоизмеримые периоды');
      theta = X.mul(X.scale(lines[0].alpha, shape.step), X.genPow(task.x));
      shifts = lines.map((l) => (X.isZero(l.beta) ? null : l.beta));
    }
    const s = X.symGen(A.sym('t', 'sin')), c = X.symGen(A.sym('t', 'cos')), S = X.genPow(s), C = X.genPow(c);
    const table = new Map();
    args.forEach((u, i) => {
      let co = X.UNIT, si = X.ZERO; // cos nθ и sin nθ
      for (let k = Math.abs(shape.n[i]); k > 0; k--) [co, si] = [X.sub(X.mul(co, C), X.mul(si, S)), X.add(X.mul(si, C), X.mul(co, S))].map((v) => lower(v, s, c));
      if (shape.n[i] < 0) si = X.neg(si);
      const b = shifts[i];
      if (b) { const [cb, sb] = [evaluate.call('cos', b), evaluate.call('sin', b)]; [co, si] = [X.sub(X.mul(co, cb), X.mul(si, sb)), X.add(X.mul(si, cb), X.mul(co, sb))]; }
      table.set(X.key(u), { co, si });
    });
    const E = X.mapGens(X.fromPoly(P), (g) => {
      if (!G.includes(g)) return undefined;
      const { co, si } = table.get(X.key(g.args[0]));
      return { sin: () => si, cos: () => co, tan: () => X.div(si, co), cot: () => X.div(co, si), sec: () => X.inverse(co), csc: () => X.inverse(si) }[g.name]();
    });
    return circle(X.fromPoly(E.n), s, c, theta);
  }
  // cos² → 1 − sin²
  function lower(v, s, c, by = X.sub(X.UNIT, X.powInt(X.genPow(s), 2n))) {
    let r = X.ZERO;
    for (const t of v.n.values()) {
      const f = t.m.find((x) => x.g === c), k = f ? f.e.p / 2n : 0n;
      const rest = X.fromPoly(X.poly(t.c, k ? t.m.flatMap((x) => (x !== f ? [x] : f.e.p % 2n ? [{ g: c, e: Q1 }] : [])) : t.m));
      r = X.add(r, k ? X.mul(rest, X.powInt(by, k)) : rest);
    }
    return X.div(r, X.fromPoly(v.d));
  }

  // Многочлен от s = sin θ и c = cos θ
  function circle(v, s, c, theta, level = 0) {
    tick();
    const S = X.genPow(s), C = X.genPow(c);
    const H = evaluate.halfTurn();
    const inS = X.fromPoly(lower(v, s, c).n), inC = X.fromPoly(lower(v, c, s).n);
    if (X.isZero(inS)) return { items: [], all: true, complete: true };
    const uses = (w, g) => gensOf(w.n).includes(g);
    const by = (w, g, name) => each(solvePolynomial(allCoefficients(w.n, g)), (t) => circular(name, theta, t));
    if (!uses(inS, s) && !uses(inS, c)) return none();
    if (level < 6) {
      for (const w of [v, inC, inS]) { // множители
        const f = forms.factorPoly(w.n);
        const parts = [...f.m.filter(({ g }) => g === s || g === c).map(({ g }) => X.genPow(g)), ...f.sums.map(([T]) => X.fromPoly(T)).filter((T) => uses(T, s) || uses(T, c))];
        if (parts.length > 1) return union(...parts.map((T) => attempt(() => circle(T, s, c, theta, level + 1))));
      }
    }
    if (!uses(inS, c)) return by(inS, s, 'sin');
    if (!uses(inC, s)) return by(inC, c, 'cos');
    const power = (t, g) => Number(t.m.find((f) => f.g === g)?.e.p ?? 0n);
    for (const w of [v, inS]) { // однородное: делим на cosⁿθ
      const list = [...w.n.values()].map((t) => ({ t, i: power(t, s), n: power(t, s) + power(t, c) }));
      const top = Math.max(...list.map((x) => x.n));
      if (!list.every((x) => (top - x.n) % 2 === 0)) continue;
      const T = X.genPow(s);
      const one = X.add(X.UNIT, X.powInt(T, 2n));
      const F = list.reduce((sum, { t, i, n }) => X.add(sum, X.mul(X.mul(X.fromPoly(X.poly(t.c, t.m.filter((f) => f.g !== s && f.g !== c))), i ? X.powInt(T, BigInt(i)) : X.UNIT), top > n ? X.powInt(one, BigInt((top - n) / 2)) : X.UNIT)), X.ZERO);
      const degree = Math.max(0, ...[...F.n.values()].map((t) => power(t, s)));
      const found = degree ? each(solvePolynomial(allCoefficients(F.n, s)), (t) => series(theta, apply('arctan', t.v, t.approx), H, t.approx)) : none();
      return degree < top ? union(found, series(theta, half(H), H)) : found;
    }
    const coefficient = (w, i, j) => [...w.n.values()].filter((t) => power(t, s) === i && power(t, c) === j).reduce((r, t) => X.add(r, X.fromPoly(X.poly(t.c, t.m.filter((f) => f.g !== s && f.g !== c)))), X.ZERO);
    if ([...inS.n.values()].every((t) => power(t, s) + power(t, c) <= 1)) { // a·sin θ + b·cos θ + d = 0
      let [a, b, d] = [coefficient(inS, 1, 0), coefficient(inS, 0, 1), coefficient(inS, 0, 0)];
      if (![a, b].some(X.isFree)) {
        if (X.sign(a) < 0) [a, b, d] = [a, b, d].map(X.neg);
        const phi = evaluate.call('arctan', X.div(b, a));
        if (X.ratOf(X.div(phi, H))) return trigonometric('sin', X.add(theta, phi), X.div(X.neg(d), X.powRat(X.add(X.mul(a, a), X.mul(b, b)), HALF)), false);
      }
    }
    if (level < 6 && !X.isFree(X.mapGens(v, (g) => (g === s || g === c ? X.ZERO : undefined)))) { // sin θ + cos θ и sin θ·cos θ: поворот на 45°
      const r = X.scale(X.powRat(X.int(2), HALF), HALF);
      const w = X.mapGens(v, (g) => (g === s ? X.mul(r, X.add(S, C)) : g === c ? X.mul(r, X.sub(C, S)) : undefined));
      const turn = X.sub(theta, X.scale(H, Q(1n, 4n)));
      const [a, b] = [X.fromPoly(lower(w, s, c).n), X.fromPoly(lower(w, c, s).n)];
      if (!uses(a, c)) return each(solvePolynomial(allCoefficients(a.n, s)), (t) => trigonometric('sin', turn, t.v, t.approx));
      if (!uses(b, s)) return each(solvePolynomial(allCoefficients(b.n, c)), (t) => trigonometric('cos', turn, t.v, t.approx));
    }
    // t = tan(θ/2); θ = π проверяем отдельно
    const T2 = X.powInt(S, 2n), below = X.add(X.UNIT, T2);
    const F = X.mapGens(inS, (g) => (g === s ? X.div(X.scale(S, Q(2n)), below) : g === c ? X.div(X.sub(X.UNIT, T2), below) : undefined));
    const atPi = X.mapGens(inS, (g) => (g === s ? X.ZERO : g === c ? X.int(-1) : undefined));
    const found = each(uses(F, s) ? solvePolynomial(allCoefficients(F.n, s)) : [], (t) => {
      const a = apply('arctan', t.v, t.approx);
      return series(theta, X.scale(a, Q(2n)), pi2(), t.approx);
    });
    return X.isZero(atPi) ? union(found, series(theta, H, pi2())) : found;
  }
  // f(cos θ) = 0, f неприводим. Если f делит T_q(c) − 1, то θ = 2πj/q точно; возвращает θ/π
  function turnOfRoot(f, value) {
    let [a, b] = [[1n], [0n, 1n]]; // многочлены Чебышёва
    for (let q = 2; q <= 60; q++) {
      const next = [0n, ...b.map((x) => 2n * x)];
      a.forEach((x, i) => { next[i] -= x; });
      [a, b] = [b, next];
      if (q < f.length || !roots.divide(b.map((x, i) => (i ? x : x - 1n)), f)) continue;
      const j = Math.round((Math.acos(value) * q) / (2 * Math.PI));
      return Math.abs(Math.cos((2 * Math.PI * j) / q) - value) < 1e-12 ? Q(BigInt(2 * j), BigInt(q)) : null;
    }
    return null;
  }
  function allCoefficients(P, g) {
    const { step, c } = collect(P, g);
    return spread(c, Number(step.p));
  }

  // f(u) = ±g(v): sin 3x = cos x, tan 2x = cot x
  function equalFunctions(P, G) {
    if (P.size !== 2 || G.length !== 2) return null;
    const terms = [...P.values()].map((t) => {
      const dep = t.m.filter(({ g }) => inGen(g));
      return dep.length === 1 && X.qeq(dep[0].e, Q1) ? { g: dep[0].g, c: X.fromPoly(X.poly(t.c, t.m.filter((f) => f !== dep[0]))) } : null;
    });
    if (!terms.every(Boolean)) return null;
    const k = X.ratOf(X.div(X.neg(terms[1].c), terms[0].c));
    if (!k || k.q !== 1n || (k.p !== 1n && k.p !== -1n)) return null;
    const H = evaluate.halfTurn(), kind = (n) => (n === 'sin' || n === 'cos' ? 'sin' : n === 'tan' || n === 'cot' ? 'tan' : null);
    const type = kind(terms[0].g.name);
    if (!type || kind(terms[1].g.name) !== type) return null;
    const co = (g) => { const u = g.args[0]; return g.name === 'cos' ? X.add(u, half(H)) : g.name === 'cot' ? X.sub(half(H), u) : u; };
    const u = co(terms[0].g), w = X.scale(co(terms[1].g), k), full = pi2();
    const line = (d, a, period) => {
      if (inside(d)) return linear(d) ? series(d, a, period) : null;
      const r = X.ratOf(X.div(X.sub(d, a), period)); // разность не зависит от x: sin x = sin(x + 1)
      return r && r.q === 1n ? { items: [], all: true, complete: true } : none();
    };
    const sets = type === 'tan' ? [line(X.sub(u, w), X.ZERO, H)] : [line(X.sub(u, w), X.ZERO, full), line(X.add(u, w), H, full)];
    return sets.every(Boolean) ? union(...sets) : null;
  }

  // ---- Проверка корней в исходном уравнении ----

  const put = (ast, node) => (function go(a) { return a.t === 'sym' && A.key(a) === task.key ? node : A.map(a, go); })(ast);

  // Точный корень: true, false или null, если решить не удалось
  function check(v) {
    const node = forms.toAst(v), l = put(task.ast.l, node), r = put(task.ast.r, node);
    const a = numeric.estimate(l, {}, task.options), b = numeric.estimate(r, {}, task.options);
    if (!a || !b) return false;
    if (Number.isFinite(a.v) && Number.isFinite(b.v)) {
      const e = 4 * (a.e + b.e), top = Math.max(1, Math.abs(a.v), Math.abs(b.v));
      if (Math.abs(a.v - b.v) > e + 1e-13 * top) return false;
      if (e < 1e-10 * top) return true;
    }
    try {
      X.refresh();
      const d = X.sub(evaluate.toValue(l), evaluate.toValue(r));
      return X.isZero(d) ? true : X.sign(d) ? false : null;
    } catch (e) {
      if (e instanceof X.Undefined) return false;
      if (soft(e)) return null;
      throw e;
    }
  }

  // Число double вблизи корня: выполняется ли уравнение и не попадает ли оно на край ОДЗ
  function checkNumber(x) {
    const f = task.f, at = f(x);
    if (at === undefined || !Number.isFinite(at)) return false;
    if (singular(x)) return false;
    const safe = task.safe(x);
    if (safe && safe.e < 1e-7 && Math.abs(safe.v) <= 10 * safe.e) return true;
    const h = 4e-15 * Math.max(Math.abs(x), 1e-300) * 16, a = f(x - h), b = f(x + h);
    const slope = Math.max(...[a, b].map((v) => (v === undefined ? 0 : Math.abs(v - at))));
    return Math.abs(at) <= Math.max(4 * slope, 1e-12);
  }
  // Обращается ли в ноль (с точностью double) знаменатель или аргумент логарифма
  function singular(x, width = 1e-13) {
    const node = A.num(Math.abs(x)), at = x < 0 ? A.neg(node) : node;
    const zero = (a) => {
      if (!A.freeVars(a).includes(task.key)) return false;
      const step = width * (width > 1e-9 ? Math.max(1, Math.abs(x)) : Math.abs(x));
      const near = [x - step, x + step].map((y) => numeric.value(a, { [task.key]: y }, task.options));
      const r = numeric.estimate(put(a, at), {}, task.options);
      if (!r || !Number.isFinite(r.v)) return true;
      if (Math.abs(r.v) <= 20 * r.e) return true;
      return near.every((v) => v !== undefined) && near[0] * near[1] <= 0;
    };
    return A.some(task.ast, (n) => (n.t === 'div' && zero(n.b)) || (n.t === 'log' && zero(n.x)) || (n.t === 'fn' && n.name === 'ln' && zero(n.x))
      || (n.t === 'pow' && (() => { const r = A.rational(n.n); return !r || r.p <= 0n; })() && zero(n.x))
      || (n.t === 'fn' && ['tan', 'sec'].includes(n.name) && zero(A.fn('cos', n.x))) || (n.t === 'fn' && ['cot', 'csc'].includes(n.name) && zero(A.fn('sin', n.x))));
  }
  const isRoot = (t) => { const r = t.approx ? null : check(t.v); return r === null ? checkNumber(number(t.v)) || (!t.approx && crossed(t.v)) : r; };
  // Точный корень вида A − √B при близких A и √B известен в double с потерей знаков: смотрим, меняет ли функция знак в пределах погрешности
  function crossed(v) {
    const r = numeric.estimate(forms.toAst(v), {}, task.options);
    if (!r || !Number.isFinite(r.v) || r.e > 1e-6 * Math.abs(r.v) || singular(r.v)) return false;
    const [a, at, b] = [r.v - 4 * r.e, r.v, r.v + 4 * r.e].map(task.f);
    return [a, at, b].every((y) => y !== undefined && Number.isFinite(y)) && a * b < 0 && Math.abs(at) <= Math.max(Math.abs(a), Math.abs(b));
  }

  // Серия v + p·k: при каких k она подходит. Возвращает серии и отдельные корни.
  const REACH = 24;
  function refine(t) {
    const v = number(t.v), p = number(t.p);
    const valid = [];
    for (let k = -REACH; k <= REACH; k++) {
      valid.push(!t.approx && Math.abs(k) <= 1 ? isRoot({ v: X.add(t.v, X.scale(t.p, Q(BigInt(k)))) }) : checkNumber(v + p * k));
    }
    if (!valid.includes(true)) return [];
    const at = (k) => X.add(t.v, X.scale(t.p, Q(BigInt(k))));
    for (let m = 1; m <= 12; m++) {
      if (!valid.every((x, i) => i < m || x === valid[i - m])) continue;
      const out = [];
      for (let k = 0; k < m; k++) if (valid[REACH + k]) out.push({ v: at(k), p: X.scale(t.p, Q(BigInt(m))), approx: t.approx });
      return out;
    }
    const first = valid.indexOf(true), last = valid.lastIndexOf(true);
    if (first > 2 && last < valid.length - 3) return valid.flatMap((x, i) => (x ? [{ v: at(i - REACH), approx: t.approx }] : []));
    if (valid.slice(first, last + 1).every(Boolean)) { // подходят все k от некоторого номера: √x·sin x = 0
      if (last === valid.length - 1) return [{ ...t, v: at(first - REACH), side: 1 }];
      if (first === 0) return [{ ...t, v: at(last - REACH), side: -1 }];
    }
    const except = valid.flatMap((x, i) => (x ? [] : [i - REACH]));
    if (except.length <= 2 && except.every((k) => Math.abs(k) < REACH - 2)) return [{ ...t, side: 'x', except }]; // sin(x)/x = 0: k ≠ 0
    throw new Hard('серия подходит при непериодических k');
  }

  // ---- Объединение серий ----

  function unite(list) {
    const groups = [];
    for (const t of list) {
      const g = groups.find((h) => h.side === t.side && X.ratOf(X.div(t.p, h.p)) && X.ratOf(X.div(X.sub(t.v, h.v), h.p)));
      if (g) g.list.push(t); else groups.push({ v: t.v, p: t.p, side: t.side, list: [t] });
    }
    return groups.flatMap(({ v, p, side, list: all }) => {
      if (side) return all;
      const lengths = all.map((t) => X.ratOf(X.div(t.p, p)));
      const R = lengths.reduce((s, q) => Q(X.lcm(s.p * q.q, q.p * s.q), s.q * q.q)); // общий период в долях p
      const count = lengths.map((q) => Number(X.qdiv(R, q).p));
      if (count.reduce((a, b) => a + b) > 300) return all;
      const residues = new Map();
      const mod = (c) => X.qsub(c, Q(X.qfloor(c)));
      const key = (c) => c.p + '/' + c.q;
      all.forEach((t, i) => {
        const start = X.qdiv(X.ratOf(X.div(X.sub(t.v, v), p)), R);
        for (let k = 0; k < count[i]; k++) { const c = mod(X.qadd(start, Q(BigInt(k), BigInt(count[i])))); residues.set(key(c), c); }
      });
      const period = X.scale(p, R), out = [];
      for (let m = residues.size; m >= 1; m--) {
        for (const c of [...residues.values()].sort(X.qcmp)) {
          const steps = Array.from({ length: m }, (_, j) => key(mod(X.qadd(c, Q(BigInt(j), BigInt(m))))));
          if (!steps.every((k) => residues.has(k))) continue;
          steps.forEach((k) => residues.delete(k));
          out.push({ v: X.add(v, X.scale(period, c)), p: X.scale(period, Q(1n, BigInt(m))) });
        }
      }
      return out;
    });
  }
  // Начало серии ближе к нулю: π/6, −π/3, π − arcsin(1/3)
  function normal(t) {
    if (t.side || X.isFree(t.p) || t.approx) return t;
    const H = evaluate.halfTurn(), turn = X.ratOf(X.div(t.p, H));
    let c = null;
    if (turn) c = X.qdiv(evaluate.splitTurn(t.v).c, turn); else if (!X.isFree(t.v)) c = X.ratOf(X.div(t.v, t.p));
    if (!c && X.isFree(t.v)) return t;
    // π + arcsin(1/3), но arccos(1/3) − π: у косинуса серии симметричны
    const even = !X.isFree(t.v) && X.gens(t.v).some((g) => g.kind === 'f' && g.name === 'arccos');
    const k = c && !even ? -X.qfloor(X.qsub(HALF, c)) : BigInt(Math.round(number(X.div(t.v, t.p)))); // c − k в (−1/2; 1/2]
    return k ? { ...t, v: X.sub(t.v, X.scale(t.p, Q(k))) } : t;
  }

  // ---- Численный поиск пропущенного ----

  const trigNodes = (ast) => { const out = []; A.some(ast, (n) => { if (n.t === 'fn' && A.TRIG.includes(n.name) && A.freeVars(n).includes(task.key)) out.push(n); return false; }); return out; };
  function frequencies(ast) { // наибольшая угловая скорость аргументов тригонометрии (в радианах)
    const k = task.options.angle === 'deg' ? Math.PI / 180 : 1;
    let top = 0;
    for (const n of trigNodes(ast)) for (const x of [0.3, 1.7, -2.1, 5]) {
      const a = numeric.value(n.x, { [task.key]: x }, task.options), b = numeric.value(n.x, { [task.key]: x + 1e-4 }, task.options);
      if (a !== undefined && b !== undefined) top = Math.max(top, (Math.abs(b - a) / 1e-4) * k);
    }
    return top;
  }
  // Аргумент тригонометрии уходит в бесконечность там, где перебору этого не видно: sin(1/x), sin(ln x) у нуля,
  // sin(x^(1/5)) вдалеке. Корней может быть бесконечно много, а найденные — лишь их начало.
  function unbounded(reach, wide) {
    for (const n of trigNodes(task.ast)) {
      const at = numeric.compile(n.x, task.options), g = (x) => { const v = at({ [task.key]: x }); return v === undefined ? NaN : v / wide; };
      for (const a of breakpoints(n.x)) {
        const h = numeric.compile(a, task.options), safe = (x) => numeric.estimate(a, { [task.key]: x }, task.options);
        const places = roots.scan((x) => h({ [task.key]: x }), roots.grid({ step: 0.037 }), safe).map((t) => t.x);
        for (const z of [0, ...places]) for (const s of [-1, 1]) {
          const d = s * Math.max(1, Math.abs(z)), close = Math.abs(g(z + 1e-10 * d));
          if (close > 15 && close > Math.abs(g(z + 1e-5 * d)) + 1) return true;
        }
      }
      if (reach) for (const s of [-1, 1]) {
        const end = g(s * reach);
        if (Math.abs(g(s * 1e30) - end) > 1 && Math.abs(end - g((s * reach) / 2)) < 7) return true;
      }
    }
    return false;
  }
  // Меняет ли функция знак далеко за пределами перебора: ⁴√x·sin x = −5 имеет корни только при x > 625
  function wavesFar(reach, wide) {
    for (const n of trigNodes(task.ast)) {
      const at = numeric.compile(n.x, task.options), g = (x) => at({ [task.key]: x });
      for (const s of [-1, 1]) for (const k of [1, 3, 10, 1e2, 1e4, 1e6, 1e8]) {
        const x = s * k * reach, h = 1e-6 * reach * k, a = g(x), b = g(x + h);
        if (a === undefined || b === undefined || a === b) continue;
        const turn = (2 * Math.PI * wide * h) / Math.abs(b - a);
        if (turn > 0.1 * Math.abs(x)) continue; // колебаний здесь уже нет
        let last = 0;
        for (let i = 0; i <= 60; i++) {
          const r = task.safe(x + (turn * i) / 40);
          if (!r || !Number.isFinite(r.v) || Math.abs(r.v) <= 4 * r.e) continue;
          if (last && Math.sign(r.v) !== last) return true;
          last = Math.sign(r.v);
        }
      }
    }
    return false;
  }
  function commonPeriod(ast) { // x входит только в линейные аргументы тригонометрии с соизмеримыми периодами
    const outside = (a) => (a.t === 'fn' && A.TRIG.includes(a.name) ? false : a.t === 'sym' ? A.key(a) === task.key : A.children(a).some(outside));
    if (outside(ast)) return null;
    let p = null;
    try {
      for (const n of trigNodes(ast)) {
        const l = linear(evaluate.toValue(n.x));
        if (!l || X.isFree(l.alpha)) return null;
        const own = X.scale(X.div(pi2(), l.alpha), Q(BigInt(X.sign(l.alpha))));
        if (!p) { p = own; continue; }
        const r = X.ratOf(X.div(own, p));
        if (!r) return null;
        p = X.scale(p, Q(X.lcm(r.p, r.q) / r.q)); // НОК(1, r)
      }
    } catch (e) { if (soft(e)) return null; throw e; }
    return p;
  }

  const covers = (t, x, touch) => {
    let d = x - t.x;
    if (t.period) {
      const k = Math.round(d / t.period);
      if (t.side && k * t.side < 0) return false;
      d -= k * t.period;
    }
    if (Math.abs(d) <= (touch ? 1e-5 : 1e-7) * Math.max(1e-3, Math.abs(x))) return true;
    if (Math.abs(d) > 0.05 * Math.max(1, Math.abs(x))) return false;
    return [0.2, 0.5, 0.8].every((q) => { // между двумя точками функция неотличима от нуля: это один кратный корень
      const m = task.safe(x - d * q);
      return !!m && Math.abs(m.v) <= 10 * m.e;
    });
  };

  function search(items, period, rejected, complete) {
    const places = (list) => list.map((t) => ({ x: number(t.v), period: t.p && number(t.p), side: t.side }));
    const known = places(items), wrong = places(rejected);
    const speed = frequencies(task.ast), wide = task.options.angle === 'deg' && speed ? 57.3 : 1;
    let points, limit = Infinity;
    if (period) {
      if (!complete && unbounded(0, wide)) throw new Hard('бесконечно много корней');
      const T = number(period), n = Math.min(40000, Math.max(3000, Math.ceil((speed / wide / wide) * T * 60) || 0));
      points = Array.from({ length: n + 1 }, (_, i) => -T * 0.4837 + (T * i) / n);
    } else if (speed) {
      const slow = Math.max(1, 1 / (speed * wide)), reach = 200 * wide * slow; // sin(x/100) = x/1000
      if (!complete) {
        if (unbounded(reach, wide)) throw new Hard('бесконечно много корней'); // tan x = x: корней бесконечно много, и чем дальше, тем ближе они к разрывам
        const wavy = (a) => A.some(a, (n) => n.t === 'fn' && A.TRIG.includes(n.name) && A.freeVars(n).includes(task.key));
        const pole = (n) => {
          if (n.t === 'fn') return (['tan', 'cot', 'sec', 'csc'].includes(n.name) && wavy(n)) || (n.name === 'ln' && wavy(n.x));
          if (n.t === 'pow') { const q = A.rational(n.n); return wavy(n.x) && !(q && q.p >= 0n); }
          return (n.t === 'div' && wavy(n.b)) || (n.t === 'log' && (wavy(n.x) || wavy(n.base)));
        };
        if (A.some(task.ast, pole)) throw new Hard('разрывы без периода');
        if (0.05 / speed < reach / 60000) throw new Hard('слишком частые колебания');
        if (wavesFar(reach, wide)) throw new Hard('корни за пределами перебора');
      }
      points = roots.grid({ from: -reach, to: reach, step: Math.max(reach / 60000, Math.min(0.01 * wide * slow, 0.05 / speed)), far: 0 });
      limit = reach / 2;
      const tail = (part) => roots.scan(task.f, part, task.safe, { limit: 20 }).filter(({ x, kind }) => !singular(x) && !known.some((t) => covers(t, x, kind !== 'cross'))); // cos(x²) = 0: видно сразу по краям
      if ([points.slice(0, 1500), points.slice(-1500)].some((part) => tail(part).length > 1)) throw new Hard('бесконечно много корней');
    } else {
      const constants = [];
      A.some(task.ast, (n) => { if (n.t === 'num' && Number(n.v) > 20 && Number(n.v) < 1e12) constants.push(Number(n.v)); return false; });
      const slow = A.some(task.ast, (n) => n.t === 'log' || (n.t === 'fn' && n.name === 'ln')); // ln x + 1/x = 30: корень около e³⁰
      points = roots.grid(task.options.coarse ? { step: 0.05, far: 1e9, near: 1e-6 } : slow ? { far: 1e60, near: 1e-60 } : { far: 1e30 });
      for (const c of constants) for (const s of [c, -c]) for (let q = 1; q > 1e-9; q /= 2) points.push(s * (1 + 0.31 * q), s * (1 - 0.31 * q));
      if (constants.length) points.sort((a, b) => a - b);
    }
    const apart = (t, x) => { // настоящий корень вплотную к постороннему: x/100 = ⁵√(lg x) даёт 1 + 2·10⁻¹⁰, а посторонний x = 1
      const d = x - t.x - (t.period ? Math.round((x - t.x) / t.period) * t.period : 0), [a, b] = [x - d / 4, x + d / 4].map(task.safe);
      return d !== 0 && !!a && !!b && Math.abs(a.v) > 4 * a.e && Math.abs(b.v) > 4 * b.e && a.v * b.v < 0;
    };
    if (!complete) { // sin|x| = |sin x|: корни πk известны, но подходят и целые промежутки между ними
      const level = (x) => { const r = task.safe(x); return !!r && Number.isFinite(r.v) && Math.abs(r.v) <= 4 * r.e; };
      const T = period ? number(period) / 2 : 9 * wide;
      for (let i = 0; i < 40; i++) {
        const x = -T + ((i + 0.4137) / 20) * T, h = 0.004 * T;
        if (level(x) && level(x + h) && level(x - h) && !known.some((t) => covers({ ...t, side: 0 }, x, false) && Math.abs(x - t.x) < 10 * h)) throw new Hard('корни заполняют промежуток');
      }
    }
    const found = roots.scan(task.f, points, task.safe, { tick }).filter(({ x }) => !singular(x));
    const extra = [];
    for (const { x, kind } of found) {
      if (known.some((t) => covers(t, x, kind !== 'cross'))) continue;
      if (wrong.some((t) => covers(t, x, kind !== 'cross') && !apart(t, x))) continue; // посторонний корень, рядом с которым double обманывается
      if (singular(x, 1e-6)) { // (eˣ − x − 1)/x около нуля: предел равен нулю, но сама точка вне ОДЗ
        if (Math.abs(x) < 1e-6 && check(X.ZERO) === false) continue;
        const q = Math.round(x * 1e4);
        if (Math.abs(x - q / 1e4) < 1e-6 && check(X.rat(Q(BigInt(q), 10000n))) === false) continue;
        throw new Hard('корень рядом с краем области');
      }
      if (Math.abs(x) > limit) throw new Hard('бесконечно много корней');
      if (extra.some((t) => Math.abs(t.x - x) <= 1e-6 * Math.max(1e-3, Math.abs(x)))) continue;
      const shift = 0.01 * Math.max(1, Math.abs(x)), flat = (y) => { const r = task.safe(y); return !!r && Math.abs(r.v) <= 4 * r.e; };
      if ([-1, 1].some((k) => flat(x + k * shift) && flat(x + 1.7 * k * shift))) throw new Hard('корни заполняют промежуток');
      extra.push({ x, kind });
    }
    // (x + e)·⁴√(x·cos x) = 2: далёкие корни прижаты к краям ОДЗ, и перебор видит их не все
    if (limit < Infinity && extra.length > 5 && extra.some((t) => Math.abs(t.x) > 0.4 * limit)) throw new Hard('бесконечно много корней');
    if (extra.length > MAX_ROOTS) throw new Hard('слишком много корней');
    return extra.map(({ x, kind }) => ({ ...recognize(x, kind), ...(period ? { p: period } : {}) }));
  }

  // Число похоже на 1/2, √3, 2π/3, ln 5? Принимаем, только если точная подстановка даёт ноль.
  function recognize(x, kind = 'cross') {
    const eps = (kind === 'cross' ? 1e-12 : 1e-7) * Math.max(1, Math.abs(x));
    const simple = (y, top) => { // дробь с небольшим знаменателем
      let [a, b, p0, q0, p1, q1] = [y, 0, 0, 1, 1, 0];
      for (let i = 0; i < 20; i++) {
        b = Math.floor(a);
        [p0, q0, p1, q1] = [p1, q1, b * p1 + p0, b * q1 + q0];
        if (q1 > top || Math.abs(p1) > 1e9) return null;
        if (Math.abs(y - p1 / q1) <= eps * Math.max(1, Math.abs(y))) return Q(BigInt(p1), BigInt(q1));
        a = 1 / (a - b);
      }
      return null;
    };
    const H = evaluate.halfTurn(), h = number(H), e = X.genPow(X.constGen('e'));
    const tries = [
      () => { const q = simple(x, 1000); return q && X.rat(q); },
      () => { const q = simple(x * x, 100); return q && X.scale(X.powRat(X.rat(q), HALF), Q(BigInt(Math.sign(x)))); },
      () => { const q = simple(x / h, 60); return q && X.scale(H, q); },
      () => { const q = simple(x / Math.E, 60); return q && X.scale(e, q); },
      () => { const q = x < 20 && x > -10 && simple(Math.exp(x), 100); return q && q.p > 0n && evaluate.log(X.rat(q)); },
      () => { const q = x > 0 && simple(Math.log(x), 12); return q && X.powRat(e, q); },
    ];
    for (const f of tries) {
      try {
        const v = f();
        if (v && proven(v)) return { v };
      } catch (err) { if (!soft(err)) throw err; }
    }
    return { v: near(x), approx: true };
  }
  function proven(v) { // уравнение обращается в тождество точно
    X.refresh();
    const node = forms.toAst(v);
    return X.isZero(X.sub(evaluate.toValue(put(task.ast.l, node)), evaluate.toValue(put(task.ast.r, node))));
  }

  // ---- Комплексные корни многочлена, у которого нет действительных ----

  function complexRoots(F) {
    if (!gensOf(F.n).filter(inGen).every((g) => g === task.x) || !inPoly(F.n)) return [];
    const i = () => X.genPow(X.prime(-1n), HALF);
    const pair = (re, im) => [X.sub(re, X.mul(im, i())), X.add(re, X.mul(im, i()))];
    const nodes = [];
    try {
      const { step, c: c0 } = collect(F.n, task.x);
      if (step.q !== 1n) return [];
      const c = spread(c0, Number(step.p));
      const rational = c.map(X.ratOf);
      const quad = (a, b, d) => pair(X.div(X.neg(b), X.scale(a, Q(2n))), X.div(X.powRat(X.sub(X.scale(X.mul(a, d), Q(4n)), X.mul(b, b)), HALF), X.scale(a, Q(2n))));
      const byNumbers = (list) => roots.complex(list).sort((a, b) => a.re - b.re || a.im - b.im).map(({ re, im }) => {
        const size = Math.hypot(re, im), clean = (x) => (Math.abs(x) < 1e-9 * size ? 0 : x);
        const [r, m] = [clean(re), clean(im)];
        const tail = A.mul(forms.approx(Math.abs(m)), A.constant('i'));
        return mark(r ? A.add(forms.approx(r), m < 0 ? A.neg(tail) : tail) : m < 0 ? A.neg(tail) : tail);
      });
      const exact = (list) => { X.context.complex = true; try { nodes.push(...list().map((v) => rootNode(v))); } finally { X.context.complex = false; } };
      if (!rational.every(Boolean)) {
        if (c.length !== 3) return [];
        exact(() => quad(c[2], c[1], c[0]));
      } else {
        const den = rational.reduce((s, q) => X.lcm(s, q.q), 1n);
        for (const f of roots.factor(roots.squareFree(rational.map((q) => q.p * (den / q.q))))) {
          const n = f.length - 1;
          if (n === 2) { exact(() => quad(...poly(f).reverse())); continue; }
          const h = Q(-f[n - 1], BigInt(n) * f[n]), s = shifted(f, h);
          let done = false;
          if (n === 4 && !s[1]) { // y⁴ + p·y² + q, y = x − h
            const p = Q(s[2], s[4]), q = Q(s[0], s[4]), D = X.qsub(X.qmul(p, p), X.qmul(Q(4n), q));
            if (D.p < 0n) {
              const r = X.powRat(X.rat(q), HALF);
              const [re, im] = [-1n, 1n].map((k) => X.powRat(half(X.add(r, X.scale(X.rat(p), Q(k, 2n)))), HALF));
              exact(() => [...pair(X.sub(X.rat(h), re), im), ...pair(X.add(X.rat(h), re), im)]);
            } else exact(() => quadratic(X.UNIT, X.rat(p), X.rat(q)).flatMap((y) => pair(X.rat(h), X.powRat(X.neg(y.v), HALF))));
            done = true;
          }
          if (!done) nodes.push(...byNumbers(f));
        }
      }
    } catch (e) { if (soft(e)) return []; throw e; }
    if (nodes.length > 12) return [];
    const f = numeric.compile(A.sub(task.ast.l, task.ast.r), { ...task.options, complex: true });
    const fine = nodes.filter((node) => {
      const z = numeric.value(node, {}, { complex: true }), r = z && f({ [task.key]: z }), near1 = z && f({ [task.key]: { re: z.re * 1.001 + 0.001, im: z.im * 1.001 } });
      return r && Math.hypot(r.re, r.im) <= (node.approx ? 1e-4 : 1e-9) * Math.max(1, near1 ? 1000 * Math.hypot(near1.re, near1.im) : 1);
    });
    const place = (node) => numeric.value(node, {}, { complex: true });
    return fine.map((node) => [place(node), node]).filter(([z]) => Math.abs(z.im) > 1e-9 * Math.abs(z.re)).sort(([a], [b]) => (Math.abs(a.re - b.re) > 1e-9 ? a.re - b.re : Math.abs(a.im) - Math.abs(b.im) || a.im - b.im)).map(([, node]) => equalTo(node));
  }

  // ---- Запись корней ----

  const mark = (node) => Object.assign(node, { approx: true });
  const equalTo = (node) => (node.approx ? mark(A.rel('=', task.node, node)) : A.rel('=', task.node, node));

  // (−1 − √5)/2 и (−1 + √5)/2: сначала часть без корня, потом корень из дискриминанта
  function rootNode(v) {
    const imaginary = (t) => t.m.some(({ g }) => g.kind === 'p' && g.p < 0n);
    const complex = [...v.n.values()].some(imaginary);
    const radical = (t) => (complex ? imaginary(t) : t.m.some(({ g, e }) => e.q === 2n && (g.kind === 'r' || (!X.isFree(v) && g.kind === 'p'))));
    const second = [...v.n.values()].filter(radical), first = [...v.n.values()].filter((t) => !radical(t));
    if (!first.length || second.length !== 1) return forms.toAst(v);
    const top = (list) => forms.toAst(X.fromPoly(new Map(list.map((t, i) => [i, t]).map(([, t]) => [...X.poly(t.c, t.m)][0]))));
    const node = A.add(top(first), top(second));
    const d = forms.toAst(X.fromPoly(v.d));
    return d.t === 'num' && d.v === '1' ? node : A.div(node, d);
  }

  const inverseTrig = (v) => X.gens(v).some((g) => g.kind === 'f' && A.ARC.includes(g.name));
  const angleNode = (q) => { // градусы: 30°, 22,5°, 3°20′
    const minus = q.p < 0n, m = minus ? X.qneg(q) : q, s = forms.finite(m);
    const node = s !== null && s.length < 7 ? A.deg(A.num(s)) : forms.dms(m) || A.deg(forms.toAst(X.rat(m)));
    return minus ? A.neg(node) : node;
  };
  function seriesNode(t, approx) {
    const degrees = task.options.angle === 'deg', k = X.genPow(X.symGen(task.k));
    if (!X.isFree(t.p) && X.sign(t.p) < 0) { // −π − 2πk: зеркальные промежутки (rays.js)
      const tail = seriesNode({ v: X.ZERO, p: X.neg(t.p) });
      return X.isZero(t.v) ? A.neg(tail) : ((r) => (approx ? mark(r) : r))(A.add(pointNode(t.v, approx), A.neg(tail)));
    }
    const period = degrees && X.ratOf(t.p) ? A.mul(angleNode(X.ratOf(t.p)), task.k) : forms.toAst(X.mul(t.p, k));
    if (X.isZero(t.v)) return period;
    if (approx) { const n = forms.approx(number(t.v)); return mark(A.add(degrees ? degreeOfNumber(n) : { ...n }, period)); }
    const { c, rest } = evaluate.splitTurn(t.v);
    const turn = degrees ? angleNode(X.qmul(c, Q(180n))) : forms.toAst(X.scale(evaluate.halfTurn(), c));
    if (c.p === 0n) return A.add(degrees ? forms.toAst(t.v) : rootNode(t.v), period);
    if (X.isZero(rest)) return A.add(turn, period);
    const other = forms.toAst(rest);
    return (c.p < 0n || !inverseTrig(rest)) && other.t !== 'neg' ? A.add(other, turn, period) : A.add(turn, other, period); // π − arcsin(1/3), arccos(1/3) − π, 1 + π/3, π/4 − 1/2
  }
  // Угол без серии: π/6, −30°
  function pointNode(v, approx) {
    const degrees = task.options.angle === 'deg';
    if (approx) { const n = forms.approx(number(v)); return degrees ? degreeOfNumber(n) : { ...n }; }
    if (!degrees) return rootNode(v);
    const { c, rest } = evaluate.splitTurn(v), turn = angleNode(X.qmul(c, Q(180n)));
    return X.isZero(rest) ? turn : c.p ? A.add(forms.toAst(rest), turn) : forms.toAst(rest);
  }
  const degreeOfNumber = (n) => (n.t === 'neg' ? A.neg(A.deg(n.x)) : A.deg({ t: n.t, v: n.v }));

  function unwieldy(node) { // такое в учебнике не пишут: главным ставим приближённое
    let nested = 0;
    (function walk(a, depth) { const d = a.t === 'root' ? depth + 1 : depth; nested = Math.max(nested, d); A.children(a).forEach((c) => walk(c, d)); })(node, 0);
    const size = Calc.core.print(node).length;
    return size > 60 || (nested > 1 && size > 34) || nested > 2;
  }

  // Главная строка и строки ниже для одного корня
  function lines(t, only) {
    if (t.p) {
      if (t.approx) return [[equalTo(seriesNode(t, true))], []];
      const node = seriesNode(t);
      const plain = X.ratOf(t.v) || (task.options.angle !== 'deg' && X.ratOf(X.div(t.v, evaluate.halfTurn())));
      return [[equalTo(node)], plain || X.isFree(t.v) || X.isFree(t.p) ? [] : [equalTo(seriesNode(t, true))]];
    }
    if (t.approx) {
      const exact = t.alt && forms.toAst(t.alt);
      const fits = exact && Calc.core.print(exact).length < 90 && Math.abs(numeric.value(exact, {}, task.options) - number(t.v)) < 1e-9 * Math.max(1, Math.abs(number(t.v)));
      return [[equalTo(forms.approx(number(t.v)))], fits ? [equalTo(exact)] : []];
    }
    const q = X.ratOf(t.v);
    if (q && task.angular) { // x + 30° = 90° в градусах
      const node = task.minutes ? forms.dms(q) || angleNode(q) : angleNode(q);
      return [[equalTo(node)], q.q === 1n ? [] : [equalTo(forms.decimal(q))]];
    }
    if (q) {
      const node = forms.toAst(t.v), decimal = forms.decimal(q);
      if (String(q.p).length + String(q.q).length > 40) return [[equalTo(decimal)], []];
      const others = only ? forms.numberForms(q) : q.q === 1n ? [] : [decimal];
      if (q.q !== 1n && task.decimals && !decimal.approx) return [[equalTo(decimal)], [node, ...others.filter((x) => x !== decimal && !forms.same(x, decimal))].map(equalTo)];
      return [[equalTo(node)], others.map(equalTo)];
    }
    const node = rootNode(t.v);
    if (X.isFree(t.v)) return [[equalTo(node)], []];
    const close = vague(t.v) ? null : forms.approx(number(t.v));
    if (!close) { if (unwieldy(node)) throw new Hard('число не записать'); return [[equalTo(node)], []]; } // e^90000 в double не помещается
    if (unwieldy(node)) return [[equalTo(close)], Calc.core.print(node).length < 120 ? [equalTo(node)] : []];
    return [[equalTo(node)], [equalTo(close)]];
  }

  // Условия на параметры: a ≠ 0, a ≠ b, b ≥ 0
  function conditionNodes() {
    const out = [];
    const push = (node) => { if (!out.some((x) => A.equal(x, node))) out.push(node); };
    const sides = (P, op) => { // a − b ≥ 0 → a ≥ b
      const letter = gensOf(P).filter((g) => g.free);
      if (letter.length === 1 && letter[0].kind === 's') { // 2a + π ≥ 0 → a ≥ −π/2
        const { step, c } = collect(P, letter[0]);
        if (c.length === 2 && X.qeq(step, Q1)) { push(A.rel(op === '≠' || X.sign(c[1]) > 0 ? op : '<=', letter[0].node, forms.toAst(X.div(X.neg(c[0]), c[1])))); return; }
      }
      const list = X.sorted(P), plus = list.filter((t) => t.c.p > 0n), minus = list.filter((t) => t.c.p < 0n);
      const part = (l, k) => forms.toAst(l.reduce((s, t) => X.add(s, X.fromPoly(X.poly(X.qmul(t.c, Q(k)), t.m))), X.ZERO));
      if (list.length === 2 && plus.length === 1 && minus.length === 1) push(A.rel(op, part(plus, 1n), part(minus, -1n)));
      else push(A.rel(op, forms.toAst(X.fromPoly(P)), 0));
    };
    for (const { op, v } of task.conditions) {
      if (op === '>=') { sides(X.pconst(v.d) ? v.n : X.mul(X.fromPoly(v.n), X.fromPoly(v.d)).n, op); continue; }
      const f = forms.factorPoly(v.n);
      for (const { g } of f.m) {
        if (g.free && g.kind === 'f' && g.name === 'log') push(A.rel('≠', forms.toAst(g.args[0]), 1)); else if (g.free && g.kind !== 'w') push(A.rel('≠', forms.toAst(X.genPow(g)), 0));
      }
      for (const [S] of f.sums) if (X.pfree(S)) sides(S, '≠');
    }
    return out;
  }

  // ---- Сборка ответа ----

  const result = (kind, extra) => ({ kind, main: [], alt: [], complex: [], integer: [], exact: true, ...extra });
  const failed = () => result('failed');

  function solutions(items, extra = {}) {
    if (!items.length) return result('none', extra);
    if (items.length > MAX_ROOTS) return failed();
    const rows = items.map((t) => lines(t, items.length === 1));
    const main = rows.flatMap((r) => r[0]), alt = rows.flatMap((r) => r[1]);
    return result('solutions', { main, alt, integer: items.some((t) => t.p) ? [task.k.name] : [], exact: main.every((x) => !x.approx), ...extra });
  }

  // x, y, z, дальше по алфавиту
  function rank(a, b) {
    const at = (k) => { const i = ['x', 'y', 'z'].indexOf(k); return i < 0 ? 3 : i; };
    return at(a) - at(b) || (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : a < b ? -1 : 1);
  }

  function solve(ast, options = {}) {
    options = { angle: options.angle === 'deg' ? 'deg' : 'rad' };
    const letters = A.freeVars(ast);
    if (A.some(ast, (n) => ['diff', 'int', 'lim'].includes(n.t) || (n.t === 'const' && n.name === 'i'))) return failed();
    if (!letters.length) return constant(ast, options);
    letters.sort(rank);
    const hole = A.some(ast, (n) => !['rel', 'sym'].includes(n.t) && !A.freeVars(n).length && numeric.estimate(n, {}, options) === undefined);
    if (hole) return result('undefined'); // x + 1/0 = 2
    for (const key of letters) {
      const r = begin(ast, key, letters, options);
      if (r) return { ...r, variable: task.node };
    }
    return failed();
  }

  // ---- Серии без периода: u(x) = a + P·k решаем относительно x при произвольном целом k ----
  // sin(x²) = 1/2 → x = ±√(π/6 + 2πk), k ≥ 0. Какие k подходят, проверяем подстановкой; потом ищем корни, которых в ответе нет.
  const FAR = [100, 1000, 20000];
  function families(ast, options = {}) {
    options = { angle: options.angle === 'deg' ? 'deg' : 'rad', apart: true };
    const letters = A.freeVars(ast);
    if (letters.length !== 1 || !A.some(ast, (n) => n.t === 'fn' && A.TRIG.includes(n.name))) return null;
    if (A.some(ast, (n) => ['diff', 'int', 'lim', 'fact'].includes(n.t))) return null;
    try {
      evaluate.start(ast, options);
      chooseUnit(ast);
      const F = prepare(ast, letters[0], letters, options, performance.now() + 1200);
      if (!F) return null;
      const node = task.node, collectAll = (v) => { task.families = []; const s = zeros(v), list = task.families; task.families = null; return { ...s, list }; };
      let found = collectAll(F);
      if (!found.complete) found = collectAll(evaluate.tidy(F));
      if (!found.complete || found.all || !found.list.length || found.items.some((t) => t.approx)) return null;
      const points = found.items.filter((t) => !t.p && isRoot(t)), series = unite(found.items.filter((t) => t.p).flatMap(refine)).map(normal);
      if (series.some((t) => !t.p || t.side)) return null;
      const rows = [], solved = [];
      for (const u of new Map(found.list.map((t) => [X.key(t.u), t.u])).values()) {
        for (const t of unite(found.list.filter((s) => X.same(s.u, u)))) solved.push(...branch(t.v, t.p, u, options));
      }
      if (!covered(solved, points, series)) return null;
      const items = points.filter((t) => !solved.some((s) => s.ks.some((k) => Math.abs(s.at(k) - number(t.v)) < 1e-12)));
      for (const t of items) rows.push({ row: equalTo(rootNode(t.v)), when: [], x: number(t.v) });
      for (const t of series) rows.push({ row: equalTo(seriesNode(t)), when: [], x: number(t.v) });
      for (const s of solved) rows.push({ row: s.row, when: s.when, x: s.at(s.ks[0]) });
      rows.sort((a, b) => a.x - b.x);
      const own = rows.filter((r) => A.freeVars(r.row.r).length), text = (r) => JSON.stringify(r.when);
      const joint = own.every((r) => text(r) === text(own[0]));
      const limits = joint ? (own[0].when.length ? { conditions: own[0].when } : {}) : { when: rows.map((r) => r.when) };
      return result('solutions', { main: rows.map((r) => r.row), integer: [task.k.name], ...limits, variable: node });
    } catch (e) { if (soft(e)) return null; throw e; }
  }
  // Корни x уравнения u(x) = a + P·k: [{ row, when, at(k), ks — подходящие k от меньшего |k| }]
  function branch(a, P, u, options) {
    a = X.sub(a, X.scale(P, Q(BigInt(Math.floor(number(X.div(a, P)) + 1e-9))))); // 0 ≤ a < P
    // Сначала x через w = u(x), потом вместо w пишем a + P·k: так видно, откуда ответ, ±√(π/6 + 2πk)
    const w = A.sym('w', 'k'), s = zeros(X.sub(u, X.genPow(X.symGen(w)))), name = task.k.name;
    if (!s.complete || s.all || !s.items.length || s.items.some((t) => t.p || t.approx || !X.isFree(t.v))) throw new Hard('обратная функция');
    const formulas = s.items.map((t) => rootNode(t.v)), inner = numeric.compile(forms.toAst(u), options);
    const place = (n, by) => (n.t === 'sym' ? (A.key(n) === A.key(w) ? by : n) : A.children(n).length ? A.map(n, (c) => place(c, by)) : n);
    const make = (from, step) => {
      const start = number(from), size = number(step);
      const by = options.angle === 'deg' ? forms.toAst(X.add(from, X.mul(step, X.genPow(X.symGen(task.k))))) : seriesNode({ v: from, p: step });
      return formulas.map((formula) => {
        const long = place(formula, by), short = forms.toAst(evaluate.toValue(long)), print = Calc.core.print;
        const node = print(short).length < 0.8 * print(long).length ? short : long, f = numeric.compile(node, options), at = (k) => f({ [name]: k });
        const valid = (k) => { // true, false или null: число не помещается в double
          const x = at(k), want = start + size * k;
          if (x === undefined) return false;
          if (!Number.isFinite(x) || (Math.abs(x) < 1e-300 && (x || Math.abs(k) > 60)) || Math.abs(x) > 1e300) return null;
          const y = inner({ [task.key]: x });
          if (y === undefined || Math.abs(y - want) > 1e-7 * Math.max(1, Math.abs(want))) return false;
          if (Math.abs(k) > 60 && !(Math.abs(inner({ [task.key]: x * (1 + 3e-16) }) - y) < 1e-8)) return null; // sin(1/(x − 1)) у самой единицы: цифр x не хватает
          if (!numeric.holds(task.ast, { [task.key]: x }, { ...options, tolerance: 1e-6 })) throw new Hard('корень не подошёл');
          return true;
        };
        const near = Array.from({ length: 121 }, (_, i) => i - 60), ok = near.map(valid), far = [-1, 1].map((side) => FAR.map((k) => valid(side * k)).filter((v) => v !== null));
        if (ok.includes(null)) throw new Hard('большие числа');
        const ks = near.filter((_, i) => ok[i]).sort((x, y) => Math.abs(x) - Math.abs(y));
        const has = (x) => { const k = Math.round((inner({ [task.key]: x }) - start) / size); return Math.abs(at(k) - x) <= 1e-7 * Math.max(1, Math.abs(x)) && valid(k) === true; };
        return { row: equalTo(node), at, has, turn: (x) => (inner({ [task.key]: x }) - start) / size, ks, ok, far, first: ok.indexOf(true) - 60, last: ok.lastIndexOf(true) - 60 };
      });
    };
    const out = [], k = task.k, full = (list, value) => list.every((x) => x === value);
    const read = (t, retry) => {
      const { ok, far, first, last } = t, add = (...when) => { out.push({ ...t, when }); };
      if (!t.ks.length && full(far.flat(), false)) return undefined;
      const except = ok.flatMap((x, i) => (x ? [] : [i - 60]));
      if (full(far.flat(), true) && except.length <= 2 && except.every((m) => Math.abs(m) < 50)) return add(...except.map((m) => A.rel('≠', k, m)));
      if (full(ok.slice(first + 60), true) && last === 60 && full(far[1], true) && full(far[0], false)) return add(A.rel('>=', k, first));
      if (retry && full(ok.slice(0, last + 61), true) && first === -60 && full(far[0], true) && full(far[1], false)) return 'flip'; // подходят k ≤ …: считаем в другую сторону
      throw new Hard('непонятные k');
    };
    let list = make(a, P);
    // √(−π/6 + 2πk) при k ≥ 1 → √(11π/6 + 2πk) при k ≥ 0; ln(πk) при k ≥ 1 оставляем
    const starts = list.filter((t) => t.ks.length && t.last === 60 && t.first > -60).map((t) => t.first);
    if (!X.isZero(a) && starts.length && Math.abs(starts[0]) === 1 && starts.every((x) => x === starts[0])) list = make(X.add(a, X.scale(P, Q(BigInt(starts[0])))), P);
    if (list.map((t) => read(t, true)).includes('flip')) {
      out.length = 0;
      make(a, X.neg(P)).forEach((t) => read(t, false));
    }
    return out;
  }
  // Каждый корень, найденный перебором, обязан быть в ответе
  function covered(solved, points, series) {
    const flat = points.map((t) => number(t.v)), waves = series.map((t) => [number(t.v), number(t.p)]);
    const known = [];
    for (const s of solved) for (const k of s.ks) { const x = s.at(k); if (Math.abs(x) < 1e4) known.push(x); }
    const scale = task.options.angle === 'deg' ? 8 : 1, grid = [];
    for (let x = 0.03 * scale; x < 12 * scale; x *= 1.001) grid.push(x, -x);
    grid.sort((a, b) => a - b);
    const reach = Math.min(...solved.map((s) => { const far = s.ks.map((k) => Math.abs(s.at(k))); return Math.max(...far); })), close = Math.max(...solved.map((s) => Math.min(...s.ks.map((k) => Math.abs(s.at(k))))));
    const found = roots.scan(task.f, grid, task.safe, { tick, limit: 5000 }).filter(({ x, kind }) => kind === 'cross' && Math.abs(x) < 0.9 * Math.max(reach, close) && !singular(x));
    return found.every(({ x }) => solved.some((s) => s.has(x) && s.when.every((q) => numeric.holds(q, { [task.k.name]: Math.round(s.turn(x)) }))) || [...known, ...flat].some((y) => Math.abs(x - y) <= 1e-7 * Math.max(1, Math.abs(x))) || waves.some(([v, p]) => Math.abs((x - v) / p - Math.round((x - v) / p)) * p < 1e-7));
  }

  // ---- Корни, для которых формулы нет: tan x = x, x·sin x = 1 ----
  // { kind: 'endless', main — ближайшие к нулю, infinite, spread } (вид — в ARCHITECTURE.md). Те же корни обязаны найтись
  // на двух разных сетках. infinite: они есть и сколь угодно далеко. spread: где лежат остальные.
  const NEAREST = 5, PLENTY = 10;
  function nearest(ast, options = {}) {
    options = { angle: options.angle === 'deg' ? 'deg' : 'rad' };
    const letters = A.freeVars(ast);
    if (letters.length !== 1 || A.some(ast, (n) => ['diff', 'int', 'lim', 'fact'].includes(n.t))) return null;
    try {
      evaluate.start(ast, options);
      prepare(ast, letters[0], letters, options, performance.now() + 700);
      if (!trigNodes(task.ast).length) return null;
      const wide = task.options.angle === 'deg' ? 57.3 : 1, speed = frequencies(task.ast);
      if (commonPeriod(task.ast) || !(speed * wide > 0.05 && speed * wide < 30) || unbounded(0, wide)) return null;
      const look = (reach, step, shift) => {
        const n = Math.ceil((2 * reach) / step), points = Array.from({ length: n }, (_, i) => -reach + step * (i + shift));
        return roots.scan(task.f, points, task.safe, { tick, limit: 1e5 }).filter(({ x, kind }) => !singular(x) && (kind === 'cross' || !jump(x))).sort((a, b) => Math.abs(a.x) - Math.abs(b.x));
      };
      const step = Math.min(0.01, 0.05 / (speed * wide)) * wide, reach = [40, 400].map((n) => n * wide).find((r) => look(r, 3 * step, 0.31).length >= PLENTY); // x·sin x = 100: первые корни у ±101
      if (!reach) return null;
      const all = look(reach, step, 0.31), again = look(reach, step / 1.7, 0.83);
      let count = NEAREST;
      while (count && Math.abs(all[count].x) - Math.abs(all[count - 1].x) < 1e-6 * wide) count--; // ±x показываем вместе
      const list = all.slice(0, count);
      if (!count || list.some((t, i) => !again[i] || !again.slice(0, count).some((u) => Math.abs(u.x - t.x) < 1e-6 * wide))) return null;
      const flat = (x) => { const r = task.safe(x); return !!r && Math.abs(r.v) <= 4 * r.e; };
      if (list.some((t) => [-0.03, 0.03].some((d) => flat(t.x + d * wide)))) return null; // корни заполняют промежутки
      const items = list.map(({ x, kind }) => recognize(x, kind)).sort((a, b) => number(a.v) - number(b.v));
      const main = items.flatMap((t) => lines(t)[0]), spread = intervals(), infinite = !!spread || forever(wide);
      return result('endless', { main, exact: false, variable: task.node, infinite, ...(spread?.spread ? { ...spread, integer: [task.k.name] } : {}) });
    } catch (e) { if (soft(e)) return null; throw e; }
  }
  // e^(1/x) = sin x слева от нуля: обе части стремятся к 0, но в нуле разрыв, а не корень
  const jump = (x) => [-1e-9, 1e-9, -1e-6, 1e-6].some((d) => { const v = task.f(x + d * Math.max(1, Math.abs(x))); return v !== undefined && !(Math.abs(v) < 0.01); });
  // Есть ли корни сколь угодно далеко: у cos x = x/100 их много, но конечное число. Смотрим на разных расстояниях, поэтому
  // отказываемся, если что-то растёт слишком медленно: cos x = lg x/20, cos x = x/10⁹
  const spreadOfNumbers = () => { // во сколько раз могут отличаться коэффициенты, порядок
    let scale = 0;
    A.some(task.ast, (n) => { const r = A.rational(n); if (r && r.p) scale += Math.abs(Math.log10(Math.abs(Number(r.p) / Number(r.q)))); return false; });
    return scale;
  };
  function forever(wide) {
    const slow = A.some(task.ast, (n) => {
      if (n.t === 'fn' && A.TRIG.includes(n.name)) return false;
      return A.freeVars(n).length > 0 && (n.t === 'log' || n.t === 'root' || (n.t === 'fn' && !['exp', 'sinh', 'cosh'].includes(n.name)) || (n.t === 'pow' && !A.freeVars(n.n).length && !(Math.abs(numeric.value(n.n, {}, task.options)) >= 0.5)));
    });
    if (slow || !(spreadOfNumbers() < 6)) return false;
    return [-1, 1].some((side) => [1e3, 1e5, 1e7, 1e9, 1e12].every((far) => {
      const points = Array.from({ length: 1500 }, (_, i) => side * (far + 0.0217 * (i + 0.31)) * wide);
      return roots.scan(task.f, points, task.safe, { tick, limit: 50 }).some(({ x, kind }) => kind === 'cross' && !singular(x));
    }));
  }
  // Ровно по одному корню в каждом промежутке (−π/2 + πk; π/2 + πk), кроме нескольких k. Берёмся, только если вне
  // тригонометрии x входит в многочлены и дроби: тогда вдали картина от k не меняется, и далёкие k её показывают.
  function intervals() {
    const own = (a) => A.freeVars(a).includes(task.key), wave = (a) => a.t === 'fn' && A.TRIG.includes(a.name);
    const plain = (a) => !own(a) || wave(a) || (['rel', 'add', 'mul', 'neg', 'div', 'sym', 'pct'].includes(a.t) ? A.children(a).every(plain) : a.t === 'pow' && A.rational(a.n)?.q === 1n && plain(a.x));
    if (!plain(task.ast) || !(spreadOfNumbers() < 4)) return null;
    const far = spreadOfNumbers() < 2 ? [40, 77, 333, 1000] : [40, 77, 1000, 3210, 12345]; // дальше у tan x = x² корни сливаются с полюсами
    const T = commonPeriod(A.system(trigNodes(task.ast).map((n) => A.rel('=', n, 0))));
    if (!T) return null;
    const near = [];
    for (let q = 1; q > 1e-9; q /= 2) near.push(0.4 * q, 1 - 0.4 * q);
    const share = [...near, ...Array.from({ length: 120 }, (_, i) => (i + 0.417) / 120)].sort((a, b) => a - b);
    for (const part of [HALF, Q1]) for (const shift of [X.scale(T, X.qmul(part, X.qneg(HALF))), X.ZERO]) {
      const size = X.scale(T, part), a = number(shift), s = number(size);
      const count = (k) => {
        const lo = a + s * k, edge = [lo, lo + s].map(task.safe);
        if (edge.some((r) => r && Number.isFinite(r.v) && Math.abs(r.v) <= 1e3 * r.e)) return NaN; // корень на самом краю
        const list = roots.scan(task.f, share.map((q) => lo + s * q), task.safe, { limit: 9 }).filter(({ x }) => !singular(x)).map((t) => t.x).sort((x, y) => x - y);
        return list.filter((x, i) => !i || x - list[i - 1] > 1e-7 * s).length;
      };
      const except = [];
      let good = far.every((k) => count(k) === 1 && count(-k) === 1);
      for (let k = 0; good && k <= 30; k++) for (const m of k ? [k, -k] : [0]) { tick(); if (count(m) !== 1) { except.push(m); if (except.length > 3 || Math.abs(m) > 3) good = false; } }
      if (!good) continue;
      const at = (j) => seriesNode({ v: X.add(shift, X.scale(size, Q(BigInt(j)))), p: size });
      return { spread: [A.system([A.rel('>', task.node, at(0)), A.rel('<', task.node, at(1))])], ...(except.length ? { conditions: except.sort((x, y) => x - y).map((k) => A.rel('≠', task.k, k)) } : {}) };
    }
    const a = -number(T) / 2, some = (k) => roots.scan(task.f, share.map((q) => a + number(T) * (k + q)), task.safe, { limit: 9 }).some(({ x, kind }) => kind === 'cross' && !singular(x));
    return [1, -1].some((side) => far.every((k) => some(side * k))) ? {} : null; // есть в каждом периоде, но не по одному
  }

  // Равенство без букв: верно или нет
  function constant(ast, options) {
    const a = numeric.estimate(ast.l, {}, options), b = numeric.estimate(ast.r, {}, options);
    if (!a || !b || a.v === Infinity || b.v === Infinity) return result('undefined');
    evaluate.start(ast, options);
    try {
      if (X.isZero(evaluate.tidy(X.sub(evaluate.toValue(ast.l), evaluate.toValue(ast.r))))) return result('identity');
    } catch (e) {
      if (e instanceof X.Undefined) return result('undefined');
      if (!soft(e)) throw e;
    }
    const d = Math.abs(a.v - b.v);
    if (d > 4 * (a.e + b.e)) return result('none');
    const p = precise(A.sub(ast.l, ast.r), {}, { ...options, far: true }); // e^(π√163) = 262537412640768744
    return p && p.e < Math.abs(p.v) ? result('none') : failed();
  }

  // Логарифм в ответе по основанию степеней: 2^x = 7 → x = log₂7
  function chooseUnit(ast) {
    let own = false;
    const bases = [];
    A.some(ast, (n) => {
      if (n.t === 'log' || (n.t === 'fn' && (n.name === 'ln' || n.name === 'exp' || A.HYP.includes(n.name) || A.ARH.includes(n.name)))) own = true;
      if (n.t === 'pow' && A.freeVars(n.n).length) {
        const r = A.rational(n.x);
        bases.push(r && r.p > 0n && r.p !== r.q && (r.p === 1n || r.q === 1n) && r.p * r.q < 10n ** 9n ? r.p * r.q : null);
      }
      return false;
    });
    if (own || !bases.length || bases.includes(null)) return;
    const root = (b) => { const f = X.factorInt(b), g = f.reduce((s, [, k]) => X.gcd(s, k), 0n); return f.reduce((s, [p, k]) => s * p ** (k / g), 1n); };
    if (bases.every((b) => root(b) === root(bases[0]))) X.context.unit = root(bases[0]);
  }

  function begin(ast, key, letters, options) {
    evaluate.start(ast, options);
    chooseUnit(ast);
    const F = prepare(ast, key, letters, options, performance.now() + LIMIT);
    if (F === undefined) return null;
    const parameters = letters.filter((k) => k !== key);
    if (parameters.length) return withParameters(F, parameters);
    try { return withNumbers(F); } catch (e) { if (soft(e)) return failed(); throw e; }
  }

  // Заводит task. Возвращает F = левая − правая часть, null (не вычислилось) или undefined (неизвестная сокращается)
  function prepare(ast, key, letters, options, until) {
    const decimals = A.some(ast, (n) => (n.t === 'num' && n.v.includes('.')) || n.t === 'pct');
    X.context.decimalArgs = decimals;
    let node = null;
    A.some(ast, (n) => { if (n.t === 'sym' && A.key(n) === key) node = n; return !!node; });
    task = {
      ast, key, node, options, decimals, x: X.symGen(node), conditions: [], depth: 0, until,
      exists: null,
      k: A.sym(['k', 'n', 'm', 'j'].find((n) => !letters.includes(n))),
    };
    let F = null;
    try { F = X.sub(evaluate.toValue(ast.l), evaluate.toValue(ast.r)); } catch (e) { if (!soft(e)) throw e; }
    if (F && !inside(F) && X.isFree(F)) { // x сокращается: 0·x + a = b
      F = evaluate.tidy(F);
      if (!X.isZero(F)) return undefined;
    }
    const angle = (a) => a.t === 'deg' || (!(a.t === 'fn' || a.t === 'mul' || a.t === 'pow') || (a.t === 'mul' && a.args.every((x) => x.t !== 'sym' || A.key(x) !== key)) ? A.children(a).some(angle) : false);
    const bare = (a) => (a.t === 'sym' ? A.key(a) === key : a.t !== 'fn' && A.children(a).some(bare));
    task.angular = options.angle === 'deg' && (angle(ast.l) || angle(ast.r)) && (bare(ast.l) || bare(ast.r)); // но в arccos x = 60° сама x — не угол
    task.minutes = A.some(ast, (n) => n.t === 'deg' && !!n.m);
    if (letters.length > 1) return F;
    const side = (a) => numeric.compile(a, options);
    const l = side(ast.l), r = side(ast.r), difference = A.sub(ast.l, ast.r);
    task.f = (x) => { const env = { [key]: x }, a = l(env), b = r(env); return a === undefined || b === undefined ? undefined : a - b; };
    task.safe = (x) => numeric.estimate(difference, { [key]: x }, options);
    return F;
  }

  function withNumbers(F) {
    if (A.some(task.ast, (n) => n.t === 'fact' && A.freeVars(n).length)) return factorials();
    const found = candidates(F);
    if (found.all) { const r = regions(found); if (r) return r; }
    if (!found.complete && huge(task.ast)) return failed();
    const { items, whole } = collected(found);
    return solutions(items, items.length || !F || !whole ? {} : { complex: complexRoots(F) });
  }
  // e^800 в double — бесконечность: численный поиск ничего не увидит, и «нет решений» было бы неправдой
  const huge = (ast) => A.some(ast, (n) => { if (['rel', 'system'].includes(n.t) || A.freeVars(n).length) return false; const v = numeric.value(n, {}, task.options); return Math.abs(v) > 1e300; });
  function candidates(F) {
    let found = F ? zeros(F) : { items: [], all: false, complete: false };
    if (F && !found.complete) { // sin²x + cos²x, arcsin x + arccos x
      const short = attempt(() => { const v = evaluate.tidy(F); return X.same(v, F) ? { ...none(), complete: false } : zeros(v); });
      if (short.complete) found = short;
    }
    if (!found.complete) { // область из отдельных точек, √(−x²) = 0: перебор её не увидит, поэтому пробуем края ОДЗ
      for (const a of breakpoints(task.ast)) found.items.push(...attempt(() => zeros(evaluate.toValue(a))).items);
    }
    return found;
  }

  // Приближённый корень многочлена уточняем по исходному уравнению
  function polish(t) {
    if (!t.approx) return t;
    const x = number(t.v), h = 1e-9 * Math.max(1e-3, Math.abs(x)), a = task.f(x - h), b = task.f(x + h);
    return a !== undefined && b !== undefined && a * b < 0 ? { ...t, v: near(roots.bisect((y) => task.f(y) ?? 0, x - h, x + h)) } : t;
  }

  // Проверенные, дополненные поиском и упорядоченные корни
  function collected(found) {
    const alone = [], many = [];
    const rejected = [];
    for (const t of found.items.map(polish)) {
      if (t.p) {
        const good = refine(t);
        for (const u of good) (u.p ? many : alone).push(u);
        if (!t.approx) rejected.push(t);
      } else if (t.guess) { const r = recognize(number(t.v)); if (isRoot(r)) alone.push(r); } else if (isRoot(t)) alone.push(t); else if (!t.approx) rejected.push(t);
    }
    let sets = [...unite(many.filter((t) => !t.approx)), ...many.filter((t) => t.approx)];
    let points = alone;
    // у многочленов и дробей потерять корень нельзя: они решены на целых числах
    const period = commonPeriod(task.ast);
    const algebraic = found.complete && !task.rough && !A.some(task.ast, (n) => ['fn', 'log', 'root', 'abs'].includes(n.t) || (n.t === 'pow' && !(A.rational(n.n)?.q === 1n)));
    if (!algebraic && !(task.empty && found.complete && !found.items.length)) {
      const extra = search([...sets, ...points], period, rejected, found.complete);
      for (const t of extra) if (t.p) for (const u of refine(t)) (u.p ? many : points).push(u); else points.push(t);
      if (extra.some((t) => t.p)) sets = [...unite(many.filter((t) => !t.approx)), ...many.filter((t) => t.approx)];
    }
    const sides = sets.filter((t) => t.side);
    if (sides.length) {
      if (sides.length !== sets.length || sides.some((t) => t.side !== sides[0].side) || (sides[0].except && sides.length > 1)) throw new Hard('серии с разных сторон');
      task.conditions.push({ k: sides[0].side, except: sides[0].except });
    }
    sets = sets.map(normal);
    const shown = [];
    const key = (t) => number(t.v);
    const sameRoot = (s, t, x) => { // (x − 1)² = 10⁻³⁰: корни 1 ± 10⁻¹⁵ в double почти сливаются, но это разные числа
      if (X.same(s.v, t.v)) return true;
      if (!(Math.abs(key(s) - x) <= 1e-14 * Math.abs(x))) return false;
      try { return X.sign(X.sub(s.v, t.v)) === 0; } catch (e) { if (soft(e)) return true; throw e; }
    };
    const bounds = sets.map((t) => ({ x: number(t.v), period: number(t.p), side: t.side }));
    for (const t of points.sort((a, b) => !!a.approx - !!b.approx)) { // точный вид важнее приближённого
      const x = key(t);
      if (bounds.some((s) => covers(s, x, false))) continue;
      if (shown.some((s) => (t.approx || s.approx ? Math.abs(key(s) - x) <= 1e-9 * Math.max(1e-6, Math.abs(x)) : sameRoot(s, t, x)))) continue;
      shown.push(t);
    }
    const order = (a, b) => key(a) - key(b);
    const items = [...shown.sort(order), ...dedupe(sets).sort(order)];
    return { items, whole: found.complete };
  }
  function dedupe(sets) {
    const out = [];
    for (const t of sets) {
      const same = (s) => { const p = number(s.p), d = (number(t.v) - number(s.v)) / p; return Math.abs(number(t.p) / p - 1) < 1e-9 && Math.abs(d - Math.round(d)) < 1e-9; };
      if (!out.some(same)) out.push(t);
    }
    return out;
  }

  // n! = 120: неизвестная под факториалом пробегает целые числа
  function factorials() {
    const nodes = [];
    A.some(task.ast, (n) => { if (n.t === 'fact' && A.freeVars(n).length) nodes.push(n); return false; });
    const l = linear(evaluate.toValue(nodes[0].x));
    if (!l) return failed();
    const items = [];
    let last = -1;
    for (let m = 0; m <= 160; m++) {
      const v = X.div(X.sub(X.int(m), l.beta), l.alpha), x = number(v), d = task.f(x);
      if (d === undefined) continue;
      if (Math.abs(d) > 1e-9 * Math.max(1, Math.abs(numeric.value(task.ast.l, { [task.key]: x }, task.options)))) { last = d; continue; }
      X.refresh();
      let ok = false;
      try { ok = proven(v); } catch (e) { if (!soft(e)) throw e; }
      if (!ok) return failed();
      items.push({ v });
    }
    if (items.length > 20) return failed(); // тождество (n+1)! = (n+1)·n! на целых не описываем
    return last === -1 && !items.length ? failed() : solutions(items);
  }

  // ---- Тождества: где именно выполняется уравнение ----

  function breakpoints(ast, onlyDivisors = false) { // выражения, в нулях которых меняется область определения или знак модуля
    const out = [];
    const own = (a) => A.freeVars(a).includes(task.key);
    A.some(ast, (n) => {
      if (n.t === 'div' && own(n.b)) out.push(n.b);
      if (onlyDivisors) return false;
      if (n.t === 'pow' && own(n)) { const r = A.rational(n.n); if (!r || r.q !== 1n || r.p <= 0n) out.push(n.x); }
      if ((n.t === 'root' || n.t === 'abs' || (n.t === 'fn' && (n.name === 'sign' || n.name === 'ln'))) && own(n.x)) out.push(n.x);
      if (n.t === 'log' && own(n)) out.push(...[n.x, n.base, A.sub(n.base, 1)].filter(own));
      if (n.t === 'fn' && own(n)) {
        const f = { tan: 'cos', sec: 'cos', cot: 'sin', csc: 'sin' }[n.name];
        if (f) out.push(A.fn(f, n.x));
        if (['arcsin', 'arccos', 'arcsec', 'arccsc', 'artanh', 'arcoth', 'arcosh', 'arsech'].includes(n.name)) out.push(A.sub(n.x, 1), A.add(n.x, 1));
        if (['arcsec', 'arccsc', 'coth', 'csch', 'arsech', 'arcsch'].includes(n.name)) out.push(n.x);
      }
      return false;
    });
    return out;
  }
  // Проверка в точке вне границ
  const holds = (x) => { const r = task.safe(x); return r && Number.isFinite(r.v) ? Math.abs(r.v) <= 10 * r.e + 1e-12 : false; };

  function regions(found) {
    let cuts = { items: [], all: false, complete: true };
    for (const a of breakpoints(task.ast)) {
      const s = attempt(() => zeros(evaluate.toValue(a)));
      if (!s.complete) throw new Hard('границы');
      cuts = union(cuts, s);
    }
    const sets = [...cuts.items, ...found.items].filter((t) => t.p);
    if (sets.length) { // периодические границы: только исключённые точки
      if (cuts.items.some((t) => !t.p && !isRoot(t))) throw new Hard('смешанные границы');
      const T = commonPeriod(task.ast);
      if (!T) throw new Hard('непериодическая область');
      const p = number(T), marks = sets.map((t) => [number(t.v), number(t.p)]);
      const inner = Array.from({ length: 400 }, (_, i) => -p / 2 + (p * (i + 0.5137)) / 400).filter((x) => !marks.some(([a, q]) => Math.abs((x - a) / q - Math.round((x - a) / q)) * q < p / 5000));
      const good = inner.filter(holds).length;
      if (good === 0) return null;
      if (good < inner.length) throw new Hard('часть периода');
      const missing = unite(sets.filter((t) => !t.approx).flatMap((t) => excluded(t))).map(normal);
      return result('identity', { main: missing.map((t) => A.rel('≠', task.node, seriesNode(t))), integer: missing.length ? [task.k.name] : [] });
    }
    const points = [];
    for (const t of [...cuts.items, ...found.items]) { const x = number(t.v); if (!points.some((q) => Math.abs(q.x - x) <= 1e-10 * Math.max(1, Math.abs(x)))) points.push({ ...t, x }); }
    points.sort((a, b) => a.x - b.x);
    const inner = points.length ? [points[0].x - 1, ...points.slice(1).map((t, i) => (points[i].x + t.x) / 2), points.at(-1).x + 1] : [0.7312];
    const sampled = (i) => {
      const lo = i ? points[i - 1].x : null, hi = i < points.length ? points[i].x : null;
      const list = lo === null && hi === null ? [0.7312, -3.1, 11.7] : lo === null ? [hi - 1.37, hi - 0.01, hi - 12.3] : hi === null ? [lo + 1.37, lo + 0.01, lo + 12.3] : [0.5, 0.013, 0.91].map((k) => lo + (hi - lo) * k);
      const good = list.map(holds);
      if (good.some((g) => g !== good[0])) throw new Hard('пропущена граница');
      return good[0];
    };
    const open = inner.map((_, i) => sampled(i)), at = points.map(isRoot);
    if (!open.includes(true)) return null;
    if (open.every(Boolean)) return result('identity', { main: points.filter((_, i) => !at[i]).map((t) => A.rel('≠', task.node, rootNode(t.v))) });
    if (points.some((t) => t.approx)) throw new Hard('приближённая граница');
    const main = [];
    for (let i = 0; i <= points.length; i++) {
      if (!open[i]) { // отдельная точка
        if (i < points.length && at[i] && !open[i + 1]) main.push(equalTo(rootNode(points[i].v)));
        continue;
      }
      const lo = i ? i - 1 : null;
      while (i < points.length && at[i] && open[i + 1]) i++;
      const hi = i < points.length ? i : null, rows = [];
      if (lo !== null) rows.push(A.rel(at[lo] ? '>=' : '>', task.node, rootNode(points[lo].v)));
      if (hi !== null) rows.push(A.rel(at[hi] ? '<=' : '<', task.node, rootNode(points[hi].v)));
      main.push(rows.length === 1 ? rows[0] : A.system(rows));
    }
    return result('intervals', { main });
  }
  // Точки серии, где уравнение не определено
  function excluded(t) {
    const v = number(t.v), p = number(t.p), bad = [];
    for (let k = -REACH; k <= REACH; k++) bad.push(!checkNumber(v + p * k));
    for (let m = 1; m <= 12; m++) {
      if (!bad.every((x, i) => i < m || x === bad[i - m])) continue;
      return Array.from({ length: m }, (_, k) => k).filter((k) => bad[REACH + k]).map((k) => ({ v: X.add(t.v, X.scale(t.p, Q(BigInt(k)))), p: X.scale(t.p, Q(BigInt(m))) }));
    }
    throw new Hard('исключения не периодичны');
  }

  // ---- Параметры ----

  const SAMPLES = [2, 3, 1.5, -1.3, 0.7, 5.2, -2.6, 0.35, 7.1, 1.1, -0.45, 4.4];
  const replace = (a, by) => (a.t === 'sym' ? (A.key(a) === task.key ? by : a) : A.children(a).length ? A.map(a, (c) => replace(c, by)) : a);
  function withParameters(F, parameters) {
    if (!F) return failed();
    if (X.isZero(F)) return result('identity');
    let found = zeros(F);
    if (!found.complete) {
      task.conditions = [];
      task.exists = null;
      found = attempt(() => { const v = evaluate.tidy(F); return X.same(v, F) ? { ...none(), complete: false } : zeros(v); });
    }
    if (!found.complete || found.all) return failed();
    const items = [];
    for (const t of found.items) if (!items.some((s) => X.same(s.v, t.v) && (!t.p || X.same(s.p, t.p)))) items.push(t.p ? normal(t) : t);
    if (items.some((t) => t.approx) && items.some((t) => X.isFree(t.v))) return failed();
    for (const n of breakpoints(task.ast, true)) for (const t of items.filter((s) => !s.p)) { // a/x = b: x = a/b не должен обнулить знаменатель
      const at = attempt(() => ({ v: evaluate.toValue(replace(n, forms.toAst(t.v))) })).v;
      if (at && !X.isZero(at)) require('≠', at);
    }
    const conditions = conditionNodes();
    let nodes;
    try { nodes = solutions(items); } catch (e) { if (soft(e)) return failed(); throw e; }
    const rows = nodes.main, used = rows.map(() => 0);
    let checked = 0;
    for (let i = 0; i < 40; i++) { // подставляем числа вместо параметров
      const env = {};
      parameters.forEach((k, j) => { env[k] = SAMPLES[(i * (j + 1) + j * 5 + Math.floor(i / 12) * j) % SAMPLES.length]; });
      const values = rows.map((row) => numeric.value(row.r, { ...env, [task.k.name]: i % 3 }, task.options));
      if (!conditions.every((c) => numeric.holds(c, env, task.options))) continue;
      const known = [];
      for (const [j, x] of values.entries()) {
        if (x === undefined || !Number.isFinite(x)) continue;
        const at = { ...env, [task.key]: x };
        if (!numeric.holds(task.ast, at, { ...task.options, tolerance: 1e-8 })) {
          const r = numeric.estimate(A.sub(task.ast.l, task.ast.r), at, task.options);
          if (!r || !Number.isFinite(r.v) || Math.abs(r.v) <= 100 * r.e) continue; // при этих значениях уравнение не определено
          return failed();
        }
        used[j]++;
        known.push({ x, period: items[j].p && numeric.value(forms.toAst(items[j].p), env, task.options) });
      }
      if (checked < 6) { checked++; if (missed(env, known, rows)) return failed(); }
    }
    if (used.some((n) => !n)) return failed();
    return { ...nodes, ...(conditions.length ? { conditions } : {}) };
  }
  function missed(env, known, rows) { // есть ли при этих значениях параметров корень, которого нет в ответе
    const l = numeric.compile(task.ast.l, task.options), r = numeric.compile(task.ast.r, task.options), d = A.sub(task.ast.l, task.ast.r);
    const f = (x) => { const e = { ...env, [task.key]: x }, a = l(e), b = r(e); return a === undefined || b === undefined ? undefined : a - b; };
    const safe = (x) => numeric.estimate(d, { ...env, [task.key]: x }, task.options);
    const wide = trigNodes(task.ast).length && task.options.angle === 'deg' ? 57.3 : 1;
    const all = rows.flatMap((_, j) => (known[j]?.period ? Array.from({ length: 401 }, (__, k) => known[j].x + (k - 200) * known[j].period) : known[j] ? [known[j].x] : []));
    return roots.scan(f, roots.grid({ from: -12 * wide, to: 12 * wide, step: 0.03 * wide, far: 0, near: 0 }), safe)
      .some(({ x, kind }) => kind === 'cross' && !all.some((y) => Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x))));
  }

  // Условие на номер k для серий, которые идут только в одну сторону
  function finish(r) {
    const side = task && task.conditions.find((c) => c.k);
    if (!side || r.kind !== 'solutions') return r;
    return { ...r, conditions: side.except ? side.except.map((k) => A.rel('≠', task.k, k)) : [A.rel(side.k > 0 ? '>=' : '<=', task.k, 0)] };
  }

  // ---- Для неравенств и систем ----

  function open(ast, options, letters) {
    evaluate.start(ast, options);
    chooseUnit(ast);
    const node = A.sym('x');
    const decimals = A.some(ast, (n) => (n.t === 'num' && n.v.includes('.')) || n.t === 'pct');
    X.context.decimalArgs = decimals;
    const bareAngle = (a) => a.t === 'deg' || (a.t !== 'fn' && A.children(a).some(bareAngle));
    task = {
      ast, key: 'x', node, options, decimals, x: X.symGen(node), conditions: [], depth: 0, until: performance.now() + LIMIT, exists: null,
      k: A.sym(['k', 'n', 'm', 'j'].find((n) => !letters.includes(n))),
      angular: options.angle === 'deg' && bareAngle(ast), minutes: A.some(ast, (n) => n.t === 'deg' && !!n.m),
    };
  }

  function items(ast, node, options) {
    const outer = task, key = A.key(node), letters = A.freeVars(ast);
    if (A.some(ast, (n) => n.t === 'fact' && A.freeVars(n).length)) throw new Hard('факториал');
    if (!letters.includes(key)) return { items: [], all: false, conditions: [] };
    try {
      const F = prepare(ast, key, letters, options, outer.until);
      if (F === undefined) return { items: [], all: false, conditions: [] };
      if (letters.length === 1) {
        const found = candidates(F);
        if (found.all) {
          if (!found.complete) throw new Hard('границы');
          return { items: found.items, all: true, conditions: [] };
        }
        const r = collected(found);
        if (task.conditions.some((c) => c.k)) throw new Hard('серия в одну сторону');
        return { items: r.items, all: false, conditions: [] };
      }
      if (!F) throw new Hard('не вычислилось');
      const found = zeros(F);
      if (!found.complete || (found.all && !options.record)) throw new Hard('параметры'); // |x − a| = x − a: для cases.js важны только границы
      const list = [];
      for (const t of found.items) if (!list.some((s) => X.same(s.v, t.v) && (!t.p || X.same(s.p, t.p)))) list.push(t.p ? normal(t) : t);
      return { items: list, all: false, conditions: task.conditions };
    } finally { task = outer; X.context.decimalArgs = outer.decimals; }
  }

  // Выполняет f, временно подменив поля task
  function within(change, f) {
    const outer = task;
    task = { ...task, ...change };
    try { return f(); } finally { task = outer; }
  }

  Calc.engine.equation = {
    solve(ast, options) {
      task = null;
      return finish(solve(ast, options));
    },
    families, nearest, open, items, breakpoints: (ast, node) => within({ key: A.key(node) }, () => breakpoints(ast)),
    display: (node, t, { k = task.k, only = false } = {}) => within({ node, k }, () => lines(t, only)),
    conditions: (list) => within({ conditions: list }, conditionNodes),
    series: (t, k) => within({ k }, () => seriesNode(t, t.approx)),
    point: (v, approx) => pointNode(v, approx),
    plainSeries: (t) => X.ratOf(t.v) !== null || (task.options.angle !== 'deg' && !!X.ratOf(X.div(t.v, evaluate.halfTurn()))), // десятичная запись не нужна
    period: (rows, node) => within({ key: A.key(node), node, x: X.symGen(node) }, () => commonPeriod(A.system(rows))),
    integerRoots, number, near, soft, tick, rootNode, Hard, unwieldy, chooseUnit, rank,
  };
})();
