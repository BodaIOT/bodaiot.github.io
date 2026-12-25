'use strict';
// Первообразная точного значения exact.js.
//
//   integral.find(v, key, options)   слагаемые первообразной (значения exact.js) или null, если найти не удалось
//     options.until     предел времени
//     options.sign(v)   знак выражения без x; для буквенного вправе бросить исключение Need, тогда решают по случаям
//     options.nonzero   сюда складываются буквенные выражения, на которые делили
//
// Способы идут от простых к общим, у каждого своя функция: степень, рациональная дробь (rational.js), модуль, сумма по
// слагаемым, многочлен·e^E·sin, замена, тригонометрия, гиперболические, корни, по частям. Способ, который не подошёл,
// возвращает null. Ответу не верим: integrals.js дифференцирует его численно во многих точках.
(function () {
  const A = Calc.core.ast;
  const X = Calc.engine.exact;
  const { evaluate, forms, derive, rational, limit } = Calc.engine;
  const { Q, Q1, HALF } = X;
  const { fn } = derive;

  const MAX_DEPTH = 9;
  let S = null; // { until, sign, nonzero, busy: Set, memo: Map }

  const soft = (e) => e instanceof X.TooBig || e instanceof X.Unsure || e instanceof X.Undefined || e instanceof evaluate.Unsupported || e instanceof RangeError;
  const tick = () => { X.refresh(); if (performance.now() > S.until) throw new limit.Hard('время'); };
  const over = (u, c, note = c) => { if (X.isFree(note)) S.nonzero.push(note); return X.div(u, c); };
  const ask = { sign: (v) => S.sign(v), over };
  const note = (list) => { for (const c of list || []) { const d = X.fromPoly(c.d); if (X.isFree(d)) S.nonzero.push(d); } }; // при нулевом знаменателе ответ другой
  const total = (list) => list.reduce(X.add, X.ZERO);
  const gensOf = (v, key) => X.gens(v).filter((g) => derive.hasGen(g, key));
  const letter = (key) => X.genPow(rational.xOf(key));
  const isX = (g, key) => g.kind === 's' && A.key(g.node) === key;
  const linearIn = (u, key) => { const a = derive.d(u, key); return !X.isZero(a) && !derive.has(a, key) ? a : null; };

  // Каждый способ пробуем отдельно: неудача не оставляет следов
  function attempt(f) {
    const size = S.nonzero.length;
    let r = null;
    try { r = f(); } catch (e) { if (!soft(e)) throw e; }
    if (!r) S.nonzero.length = size;
    return r;
  }

  function run(v, key, depth) {
    if (X.isZero(v)) return [];
    if (!derive.has(v, key)) return [X.mul(v, letter(key))];
    tick();
    const { factor, rest } = strip(v, key);
    const mark = key + '|' + X.key(rest);
    if (S.memo.has(mark)) { const m = S.memo.get(mark); if (!m) return null; S.nonzero.push(...m.nonzero); return m.list.map((p) => X.mul(p, factor)); }
    if (depth > MAX_DEPTH || S.busy.has(mark)) return null;
    S.busy.add(mark);
    let r = null;
    const size = S.nonzero.length;
    try {
      for (const way of WAYS) {
        r = attempt(() => way(rest, key, depth));
        if (r) break;
      }
    } finally { S.busy.delete(mark); }
    if (r || depth < 3) S.memo.set(mark, r && { list: r, nonzero: S.nonzero.slice(size) });
    return r && r.map((p) => X.mul(p, factor));
  }
  // Множитель без x
  function strip(v, key) {
    const n = X.content(v.n), d = X.content(v.d), own = (m) => m.filter(({ g }) => !derive.hasGen(g, key));
    const factor = X.div(X.fromPoly(X.poly(n.c, own(n.m))), X.fromPoly(X.poly(d.c, own(d.m))));
    return { factor, rest: X.div(v, factor) };
  }

  // ---- Степень: c·(ax + b)^E, E любое, в том числе с буквами ----

  function powerRule(v, key) {
    if (v.n.size !== 1 || v.d.size !== 1) return null;
    let base = null, E = X.ZERO;
    const k = X.rat(X.qdiv([...v.n.values()][0].c, [...v.d.values()][0].c));
    for (const [P, side] of [[v.n, 1n], [v.d, -1n]]) for (const { g, e } of [...P.values()][0].m) {
      if (!derive.hasGen(g, key)) continue;
      const own = g.kind === 'w' ? g.base : g.kind === 'r' || g.kind === 'u' ? X.fromPoly(g.base) : isX(g, key) ? X.genPow(g) : null;
      if (!own || (g.kind === 'w' && derive.has(g.exp, key)) || (base && !X.same(base, own))) return null;
      base = own;
      E = X.add(E, X.scale(g.kind === 'w' ? g.exp : X.UNIT, X.qmul(e, Q(side))));
    }
    const a = linearIn(base, key);
    if (!a) return null;
    const E1 = X.add(E, X.UNIT);
    if (X.isZero(E1)) return [over(X.mul(k, evaluate.log(X.abs(base))), a)];
    return [over(over(X.mul(k, evaluate.power(base, E1)), E1), a)];
  }

  const onlyX = (v, key) => gensOf(v, key).every((g) => isX(g, key));
  function fraction(v, key, depth) {
    if (!onlyX(v, key) || [...v.n.values(), ...v.d.values()].some((t) => t.m.some((f) => isX(f.g, key) && f.e.q !== 1n))) return null;
    if (v.d.size > 1) { const r = shrink(v, key, depth); if (r) return r; }
    return rational.integrate(v, key, ask);
  }

  // x^(n−1)·f(xⁿ) → замена s = xⁿ
  function shrink(v, key, depth) {
    const g = rational.xOf(key);
    if (!X.gens(v).includes(g)) return null;
    for (const n of [6n, 5n, 4n, 3n, 2n]) {
      const q = X.div(v, X.powInt(X.genPow(g), n - 1n));
      if (![...q.n.values(), ...q.d.values()].every((t) => t.m.every((f) => f.g !== g || (f.e.q === 1n && f.e.p % n === 0n)))) continue;
      const s = fresh(depth), w = attempt(() => derive.put(q, key, X.powRat(s.v, Q(1n, n))));
      if (!w || fractional(w, s.key)) continue;
      const r = run(X.scale(w, Q(1n, n)), s.key, depth + 1);
      if (r) return r.map((p) => derive.put(p, s.key, X.powInt(X.genPow(g), n)));
    }
    return null;
  }
  const fractional = (v, key) => [...v.n.values(), ...v.d.values()].some((t) => t.m.some((f) => (isX(f.g, key) && f.e.q !== 1n) || (f.g.kind === 'a' && derive.hasGen(f.g, key)))) || gensOf(v, key).some((g) => derive.inner(g).some((u) => fractional(u, key)));
  const fresh = (depth) => { const node = A.sym('s', `s${depth}`); return { key: A.key(node), v: X.genPow(X.symGen(node)) }; };

  // ---- Модуль и знак: |P| = σ·P, на каждой стороне от корня P своё σ ----

  function modules(v, key, depth) {
    const own = gensOf(v, key), abs = own.filter((g) => g.kind === 'a'), signs = own.filter((g) => g.kind === 'f' && g.name === 'sign');
    if (!abs.length && !signs.length) return null;
    const P = abs.length ? X.fromPoly(abs[0].base) : signs[0].args[0], a = linearIn(P, key);
    if (!a) return null;
    const at = X.neg(X.div(derive.put(P, key, X.ZERO), a)), s = fresh(depth), sq = (w) => { // σ² = 1
      const part = (R) => [...R.values()].reduce((sum, t) => { const f = t.m.find((q) => isX(q.g, s.key)); return X.add(sum, X.mul(derive.monomial(t.c, t.m.filter((q) => q !== f)), f && X.isOdd(f.e.p) ? s.v : X.UNIT)); }, X.ZERO);
      return X.div(part(w.n), part(w.d));
    };
    let ok = true;
    let w = X.mapGens(v, (g) => {
      if (!derive.hasGen(g, key) || (g.kind !== 'a' && !(g.kind === 'f' && g.name === 'sign'))) return undefined;
      const u = g.kind === 'a' ? X.fromPoly(g.base) : g.args[0], k = X.div(u, P);
      if (derive.has(k, key)) { ok = false; return undefined; }
      const flip = X.scale(s.v, Q(BigInt(X.sign(k) || 0)));
      return g.kind === 'a' ? X.mul(flip, u) : flip;
    });
    if (!ok) return null;
    w = sq(w);
    if ([...w.d.values()].every((t) => t.m.some((f) => isX(f.g, s.key)))) w = sq(X.make(X.mul(X.fromPoly(w.n), s.v).n, X.div(X.fromPoly(w.d), s.v).n)); // 1/σ = σ
    const c = rational.coefs(w.n, s.key), d = rational.coefs(w.d, s.key);
    if (!c || !d || c.length > 2 || d.length > 1) return null;
    const plain = run(X.div(c[0] || X.ZERO, d[0]), key, depth + 1), moved = run(X.div(c[1] || X.ZERO, d[0]), key, depth + 1);
    if (!plain || !moved) return null;
    let G = total(moved);
    try { G = X.sub(G, derive.put(G, key, at)); } catch (e) { if (!(e instanceof X.Undefined)) throw e; } // первообразная непрерывна в самом корне
    return [...plain, X.div(X.mul(G, X.abs(P)), P)];
  }

  function terms(v, key, depth) {
    if (v.n.size < 2 || v.n.size > 24) return null;
    const out = [], d = X.fromPoly(v.d), groups = new Map();
    // (ch x·(1 − x²) − 2√(1 − x²))/(1 − x²): сперва вместе то, что стоит при одинаковых функциях
    for (const [k, t] of v.n) { const mark = t.m.filter((f) => derive.hasGen(f.g, key) && !isX(f.g, key)).map((f) => `${f.g.id}^${f.e.p}/${f.e.q}`).join(' '); if (!groups.has(mark)) groups.set(mark, new Map()); groups.get(mark).set(k, t); }
    if (groups.size > 1 && groups.size < v.n.size) {
      const r = attempt(() => { const all = []; for (const P of groups.values()) { const own = run(X.div(X.fromPoly(P), d), key, depth); if (!own) return null; all.push(...own); } return all; });
      if (r) return r;
    }
    for (const t of v.n.values()) {
      const r = run(X.div(X.fromPoly(X.poly(t.c, t.m)), d), key, depth);
      if (!r) return null;
      out.push(...r);
    }
    return out;
  }

  // ---- P(x)·e^E, P(x)·sin(ax + b), e^(cx)·P(x)·cos(ax + b), P(x)·sinh(ax + b) ----

  function waves(v, key) {
    const own = gensOf(v, key), osc = own.filter((g) => g.kind === 'f' && ['sin', 'cos', 'sinh', 'cosh'].includes(g.name)), exps = own.filter((g) => g.kind === 'w' && derive.has(g.exp, key) && !derive.has(g.base, key));
    if (!osc.length && !exps.length) return null;
    if (own.some((g) => !osc.includes(g) && !exps.includes(g) && !isX(g, key))) return null;
    const U = osc.length ? osc[0].args[0] : null, hyp = osc.length > 0 && osc[0].name.endsWith('h');
    if (U && (!linearIn(U, key) || osc.some((g) => !X.same(g.args[0], U) || g.name.endsWith('h') !== hyp))) return null;
    if ([...v.d.values()].some((t) => t.m.some((f) => osc.includes(f.g)))) return null;
    const split = (t) => { // одночлен → показатель экспоненты, волна, остальное
      let E = X.ZERO, wave = '';
      const rest = [];
      for (const f of t.m) {
        if (exps.includes(f.g)) E = X.add(E, X.scale(X.mul(f.g.exp, evaluate.log(f.g.base)), f.e));
        else if (osc.includes(f.g)) { if (wave || !X.qeq(f.e, Q1)) return null; wave = f.g.name.slice(0, 3); } else rest.push(f);
      }
      return { E, wave, c: X.fromPoly(X.poly(t.c, rest)) };
    };
    const bottom = [...v.d.values()].map(split);
    if (bottom.some((b) => !b || !X.same(b.E, bottom[0].E))) return null;
    const den = total(bottom.map((b) => b.c)), groups = new Map();
    for (const t of v.n.values()) {
      const p = split(t);
      if (!p) return null;
      const E = X.sub(p.E, bottom[0].E), k = X.key(E);
      if (!groups.has(k)) groups.set(k, { E, sin: X.ZERO, cos: X.ZERO, '': X.ZERO });
      const g = groups.get(k);
      g[p.wave] = X.add(g[p.wave], X.div(p.c, den));
    }
    const out = [], e = (E) => evaluate.power(X.genPow(X.constGen('e')), E);
    for (const g of groups.values()) {
      const free = g[''];
      if (!X.isZero(free)) {
        if (X.isZero(g.E)) { const r = fraction(free, key, MAX_DEPTH); if (!r) return null; out.push(...r); } else { const y = risch(free, derive.d(g.E, key), key); if (!y) return null; out.push(...y.map((p) => X.mul(p, e(g.E)))); }
      }
      if (X.isZero(g.sin) && X.isZero(g.cos)) continue;
      const r = oscillation(g, U, hyp, key);
      if (!r) return null;
      out.push(...r.map((p) => X.mul(p, e(g.E))));
    }
    return out;
  }
  // (A·sin U + B·cos U)·e^E: коэффициенты A и B находим от старшей степени
  function oscillation(g, U, hyp, key) {
    const R = !X.pconst(g.sin.d) && derive.has(X.fromPoly(g.sin.d), key) ? null : rational.coefs(g.sin.n, key), T = derive.has(X.fromPoly(g.cos.d), key) ? null : rational.coefs(g.cos.n, key);
    if (!R || !T) return null;
    const a = derive.d(g.E, key), b = derive.d(U, key), dr = X.fromPoly(g.sin.d), dt = X.fromPoly(g.cos.d);
    if (derive.has(a, key) || (hyp && !X.isZero(a))) return null;
    const m = hyp ? X.mul(b, b) : X.add(X.mul(a, a), X.mul(b, b)), n = Math.max(R.length, T.length), P = [], Z = [];
    for (let k = n - 1; k >= 0; k--) {
      const up = (list) => (list[k + 1] ? X.scale(list[k + 1], Q(BigInt(k + 1))) : X.ZERO);
      const r = X.sub(X.div(R[k] || X.ZERO, dr), up(P)), t = X.sub(X.div(T[k] || X.ZERO, dt), up(Z));
      // круговые: aP − bZ = r, bP + aZ = t; гиперболические: bZ = r, bP = t
      P[k] = hyp ? over(t, b) : over(X.add(X.mul(a, r), X.mul(b, t)), m, X.isZero(a) ? b : X.valueNonneg(m) ? X.UNIT : m);
      Z[k] = hyp ? over(r, b) : over(X.sub(X.mul(a, t), X.mul(b, r)), m, X.isZero(a) ? b : X.valueNonneg(m) ? X.UNIT : m);
    }
    const h = hyp ? 'h' : '';
    return [X.mul(rational.poly(P, key), fn('sin' + h, U)), X.mul(rational.poly(Z, key), fn('cos' + h, U))].filter((p) => !X.isZero(p));
  }
  // y′ + E′·y = R, y рациональная. Решения нет — первообразной среди элементарных функций нет
  function risch(R, dE, key) {
    if (!onlyX(R, key) || !onlyX(dE, key)) return null;
    const a = rational.coefs(R.n, key), d = rational.coefs(R.d, key), p = rational.coefs(dE.n, key), q = rational.coefs(dE.d, key);
    if (!a || !d || !p || !q) return null;
    const f = forms.factorPoly(R.d), list = [...f.sums.map(([P, k]) => [rational.coefs(P, key), Number(k)]), ...f.m.filter(({ g }) => isX(g, key)).map(({ e }) => [[X.ZERO, X.UNIT], Number(e.p)])];
    let D = [X.UNIT];
    for (const [c, k] of list) { if (!c) return null; if (c.length > 1) for (let i = 0; i < k - (q.length > 1 ? 0 : 1); i++) D = rational.times(D, c); }
    const degree = a.length - d.length, e = p.length - q.length, size = Math.max(degree - e, e < 0 ? degree + 1 : 0, 0) + D.length + (e < 0 ? 1 : 0);
    if (size > 24) return null;
    const dD = D.slice(1).map((c, i) => X.scale(c, Q(BigInt(i + 1)))), qd = rational.times(q, d), pDd = rational.times(rational.times(p, D), d);
    const columns = Array.from({ length: size }, (_, i) => {
      const x = Array(i).fill(X.ZERO).concat([X.UNIT]), dx = i ? Array(i - 1).fill(X.ZERO).concat([X.int(i)]) : [];
      return rational.plus(rational.times(rational.plus(rational.times(dx, D), rational.times(x, dD).map(X.neg)), qd), rational.times(x, pDd));
    });
    const right = rational.times(rational.times(a, rational.times(D, D)), q), rows = Math.max(right.length, ...columns.map((c) => c.length));
    const y = rational.linear(Array.from({ length: rows }, (_, i) => [...columns.map((c) => c[i] || X.ZERO), right[i] || X.ZERO])); note(y);
    return y && [X.div(rational.poly(y, key), rational.poly(D, key))];
  }

  // ---- Замена s = u(x): v/u′ выражается через u ----

  function conv(w, u, du, s, key, target) { // w как функция s, иначе null
    if (!derive.has(w, key)) return w;
    const alpha = X.div(derive.d(w, key), du);
    if (!derive.has(alpha, key)) { const beta = X.sub(w, X.mul(alpha, u)); return derive.has(beta, key) ? null : X.add(X.mul(alpha, s), beta); }
    if (w.d.size > 1) { const n = conv(X.fromPoly(w.n), u, du, s, key, target), d = conv(X.fromPoly(w.d), u, du, s, key, target); if (n && d) return X.div(n, d); }
    let bad = false;
    const r = X.mapGens(w, (g) => {
      if (bad || !derive.hasGen(g, key)) return undefined;
      if (g === target) return s;
      const args = g.kind === 's' ? [null] : derive.inner(g).map((x) => conv(x, u, du, s, key, target));
      if (args.some((x) => !x)) { bad = true; return undefined; }
      switch (g.kind) {
        case 'f': return g.name === 'log' ? evaluate.log(args[0]) : g.name === 'fact' || g.name === 'pow' ? (bad = true, undefined) : evaluate.call(g.name, args[0]);
        case 'w': return evaluate.power(args[0], args[1]);
        case 'a': return X.abs(args[0]);
        default: return args[0];
      }
    });
    return bad ? null : r;
  }
  function substitution(v, key, depth) {
    const list = [], push = (u, target) => {
      if (!derive.has(u, key) || X.same(u, letter(key))) return;
      const old = list.find((q) => X.same(q.u, u));
      if (old) old.target = old.target || target; else list.push({ u, target });
    };
    const walk = (w, level) => {
      for (const g of gensOf(w, key)) {
        if (g.kind === 's') continue;
        if (g.kind !== 'r' && g.kind !== 'u' && g.kind !== 'a') push(X.genPow(g), g);
        for (const x of derive.inner(g)) { push(strip(x, key).rest, null); if (level < 3) walk(x, level + 1); }
      }
    };
    walk(v, 0);
    if (v.d.size > 1) push(X.fromPoly(v.d), null);
    const f = v.d.size > 1 ? forms.factorPoly(v.d).sums : [];
    if (f.length > 1 || f.some(([, k]) => k > 1n)) for (const [P] of f) push(X.fromPoly(P), null);
    if (list.length > 14) return null;
    const small = gensOf(v, key).some((g) => g.kind === 's') || gensOf(v, key).length > 1 || v.d.size > 1;
    for (const { u, target } of list) {
      const linear = linearIn(u, key);
      if (linear && !(small || gensOf(v, key).some((g) => derive.inner(g).some((x) => !linearIn(x, key))))) continue;
      const r = attempt(() => {
        tick();
        const s = fresh(depth), du = derive.d(u, key);
        if (X.isZero(du)) return null;
        let q = conv(X.div(v, du), u, du, s.v, key, target);
        if (!q && target && target.kind === 'f' && target.name === 'log') { // s = ln(ax + b): x = (e^s − b)/a
          const P = target.args[0], a = linearIn(P, key);
          if (a) q = conv(derive.put(X.mapGens(X.div(v, du), (g) => (g === target ? s.v : undefined)), key, X.div(X.sub(evaluate.power(X.genPow(X.constGen('e')), s.v), derive.put(P, key, X.ZERO)), a)), u, du, s.v, key, target);
          if (q && derive.has(q, key)) q = null;
        }
        if (!q || derive.has(q, key)) return null;
        if (linear && weight(q) >= weight(v)) return null;
        if (linear && X.isFree(linear)) S.nonzero.push(linear);
        const inner = run(q, s.key, depth + 1);
        return inner && inner.map((p) => derive.put(p, s.key, u));
      });
      if (r) return r;
    }
    return null;
  }
  const weight = (v) => derive.weigh(forms.toAst(v));

  // ---- Тригонометрия ----

  function trigonometry(v, key, depth) {
    const own = gensOf(v, key), osc = own.filter((g) => g.kind === 'f' && A.TRIG.includes(g.name));
    if (!osc.length) return null;
    const powers = () => { // произведения → суммы синусов и косинусов кратных углов
      if (osc.some((g) => g.name !== 'sin' && g.name !== 'cos') || [...v.d.values()].some((t) => t.m.some((f) => osc.includes(f.g)))) return null;
      const w = X.div(evaluate.harmonics(v.n), X.fromPoly(v.d));
      return X.same(w, v) ? null : run(w, key, depth + 1);
    };
    const angles = [...new Map(osc.map((g) => [X.key(g.args[0]), g.args[0]])).values()];
    if (own.some((g) => !osc.includes(g)) || !angles.every((u) => linearIn(u, key))) return powers();
    let U = angles[0], w = basic(v, key);
    if (angles.length > 1) {
      const r = powers();
      if (r) return r;
      const base = evaluate.commonAngle(angles);
      if (!base) return null;
      U = base.u; w = evaluate.multiples(w, base, 'cos');
    }
    const du = derive.d(U, key), s = X.fnGen('sin', U), c = X.fnGen('cos', U), t = fresh(depth), sin = X.genPow(s), cos = X.genPow(c);
    const uses = (q, g) => X.gens(q).includes(g);
    const back = (list, u) => list && list.map((p) => over(derive.put(p, t.key, u), du));
    const name = (q, g) => X.mapGens(q, (h) => (h === g ? t.v : undefined));
    // s = sin u, если косинус входит нечётно, и наоборот
    const bySin = X.make(...[X.div(w, cos)].flatMap((q) => [q.n, q.d])), sinOnly = evaluate.replaceSquares(rationalize(bySin, c, s), c, s, 1, -1n);
    const cosOnly = evaluate.replaceSquares(rationalize(X.neg(X.div(w, sin)), s, c), s, c, 1, -1n);
    if (!uses(cosOnly, s) && X.same(cosOnly, X.neg(X.inverse(X.sub(X.UNIT, X.mul(cos, cos)))))) return [over(evaluate.log(X.abs(fn('tan', X.scale(U, HALF)))), du)]; // ∫1/sin u = ln|tan(u/2)|
    const byTan = () => { // s = tan u: sin u = s·cos u, cos²u = 1/(1 + s²)
      const w2 = squares(X.mapGens(X.mul(w, X.mul(cos, cos)), (g) => (g === s ? X.mul(t.v, cos) : undefined)), c, X.inverse(X.add(X.UNIT, X.mul(t.v, t.v))));
      return w2 && !derive.has(w2, key) ? w2 : null;
    };
    const plain = !uses(X.fromPoly(w.d), s) && !uses(X.fromPoly(w.d), c), ways = [];
    if (!uses(sinOnly, c)) ways.push({ q: name(sinOnly, s), back: (r) => back(r, sin) });
    if (!uses(cosOnly, s)) ways.push({ q: name(cosOnly, c), back: (r) => back(r, cos) });
    if (plain && !ways.length) { const r = powers(); if (r) return r; }
    const tan = byTan();
    if (tan) ways.push({ q: tan, back: (r) => r.map((p) => over(tangent(p, t, fn('tan', U), fn('cot', U), U), du)) });
    for (const way of ways.filter((o) => !derive.has(o.q, key)).map((o, i) => ({ ...o, size: weight(o.q) + i / 10 })).sort((x, y) => x.size - y.size)) {
      const r = attempt(() => run(way.q, t.key, depth + 1));
      if (r) return way.back(r);
    }
    if (plain) { const r = powers(); if (r) return r; }
    const own1 = fresh(depth), direct = angles.length === 1 && X.mapGens(v, (g) => (g.kind !== 'f' ? undefined : g.name === 'tan' ? own1.v : g.name === 'cot' ? X.inverse(own1.v) : undefined));
    if (direct && !derive.has(direct, key)) { // R(tan u): s = tan u
      const r = run(X.div(direct, X.add(X.UNIT, X.mul(own1.v, own1.v))), own1.key, depth + 1);
      if (r) return r.map((p) => over(tangent(p, own1, fn('tan', angles[0]), fn('cot', angles[0]), angles[0]), derive.d(angles[0], key)));
    }
    // s = tan(u/2)
    const half = X.scale(U, HALF), one = X.add(X.UNIT, X.mul(t.v, t.v));
    const q = X.div(X.scale(X.mapGens(w, (g) => (g === s ? X.div(X.scale(t.v, Q(2n)), one) : g === c ? X.div(X.sub(X.UNIT, X.mul(t.v, t.v)), one) : undefined)), Q(2n)), one);
    const r = derive.has(q, key) ? null : run(q, t.key, depth + 1);
    return r && r.map((p) => over(tangent(p, t, fn('tan', half), fn('cot', half), half), du));
  }
  // Чётные степени g → by; нечётных быть не должно
  function squares(v, g, by) {
    const part = (P) => {
      const odd = new Set([...P.values()].map((t) => { const f = t.m.find((x) => x.g === g); return f ? String(((f.e.p % 2n) + 2n) % 2n) + '/' + f.e.q : '0/1'; }));
      if (odd.size > 1 || ![...odd][0].endsWith('/1')) return null;
      return { odd: [...odd][0][0] === '1', v: [...P.values()].reduce((sum, t) => { const f = t.m.find((x) => x.g === g), k = f ? f.e.p >> 1n : 0n; return X.add(sum, X.mul(derive.monomial(t.c, t.m.filter((x) => x !== f)), k ? X.powInt(by, k) : X.UNIT)); }, X.ZERO) };
    };
    const n = part(v.n), d = part(v.d);
    return n && d && n.odd === d.odd ? X.div(n.v, d.v) : null;
  }
  // Знаменатель A + B·g → A² − B²g²: после этого квадрат g заменяется
  function rationalize(v, g, h) {
    const odd = (t) => { const f = t.m.find((x) => x.g === g); return !!f && f.e.q === 1n && X.isOdd(f.e.p); };
    const list = [...v.d.values()];
    if (!list.some(odd) || list.every(odd) || !list.some((t) => odd(t))) return v;
    const flip = new Map([...v.d].map(([k, t]) => [k, odd(t) ? { c: X.qneg(t.c), m: t.m } : t]));
    const lower = (P) => evaluate.replaceSquares(X.fromPoly(P), g, h, 1, -1n);
    return X.div(lower(X.pmul(v.n, flip)), lower(X.pmul(v.d, flip)));
  }
  // arctan(tan u) → u, 1/tan u → cot u
  function tangent(p, t, tan, cot, U) {
    const g = X.gens(t.v)[0], arc = X.fnGen('arctan', t.v);
    p = X.mapGens(p, (h) => (h === arc ? U : undefined));
    const down = p.d.size === 1 && [...p.d.values()][0].m.find((f) => f.g === g);
    if (down) return X.mul(derive.put(X.mul(p, X.genPow(g, down.e)), t.key, tan), X.powRat(cot, down.e));
    return derive.put(p, t.key, tan);
  }
  // Всё через sin и cos (или sinh и cosh)
  const basic = (v, key) => X.mapGens(v, (g) => {
    if (g.kind !== 'f' || !derive.hasGen(g, key)) return undefined;
    const u = g.args[0], h = g.name.endsWith('h') && g.name !== 'arcsech' ? 'h' : '', s = () => fn('sin' + h, u), c = () => fn('cos' + h, u);
    switch (h ? g.name.slice(0, -1) : g.name) { case 'tan': return X.div(s(), c()); case 'cot': return X.div(c(), s()); case 'sec': return X.inverse(c()); case 'csc': return X.inverse(s()); default: return undefined; }
  });

  // ---- Гиперболические ----

  function hyperbolic(v, key, depth) {
    const own = gensOf(v, key), osc = own.filter((g) => g.kind === 'f' && A.HYP.includes(g.name));
    if (!osc.length) return null;
    const U = osc[0].args[0], du = linearIn(U, key);
    if (du && own.length === osc.length && osc.every((g) => X.same(g.args[0], U))) {
      const w = basic(v, key), s = X.fnGen('sinh', U), c = X.fnGen('cosh', U), t = fresh(depth), sh = X.genPow(s), ch = X.genPow(c);
      const name = (q, g) => X.mapGens(q, (h) => (h === g ? t.v : undefined)), back = (r, u) => r && r.map((p) => over(derive.put(p, t.key, u), du));
      const byCosh = evaluate.replaceSquares(X.div(w, sh), s, c, -1, 1n), bySinh = evaluate.replaceSquares(X.div(w, ch), c, s, 1, 1n);
      if (!X.gens(byCosh).includes(s)) { const r = back(run(name(byCosh, c), t.key, depth + 1), ch); if (r) return r; }
      if (!X.gens(bySinh).includes(c)) { const r = back(run(name(bySinh, s), t.key, depth + 1), sh); if (r) return r; }
      const th = squares(X.mapGens(X.mul(w, X.mul(ch, ch)), (g) => (g === s ? X.mul(t.v, ch) : undefined)), c, X.inverse(X.sub(X.UNIT, X.mul(t.v, t.v))));
      if (th && v.d !== X.ONE || th && osc.some((g) => !['sinh', 'cosh'].includes(g.name))) { // s = tanh u
        const r = run(th, t.key, depth + 1);
        if (r && !r.some((p) => X.gens(p).some((g) => g.kind === 'f' && g.name === 'log'))) return r.map((p) => over(derive.put(p, t.key, fn('tanh', U)), du));
        if (r) return r.map((p) => over(derive.put(p, t.key, fn('tanh', U)), du));
      }
    }
    // через экспоненты
    const w = X.mapGens(basic(v, key), (g) => {
      if (g.kind !== 'f' || !['sinh', 'cosh'].includes(g.name) || !derive.hasGen(g, key)) return undefined;
      const e = evaluate.power(X.genPow(X.constGen('e')), g.args[0]), back = X.inverse(e);
      return X.scale(g.name === 'sinh' ? X.sub(e, back) : X.add(e, back), HALF);
    });
    const r = run(w, key, depth + 1);
    return r && fold(r, key);
  }
  // e^(2x)/8 − e^(−2x)/8 → sinh(2x)/4
  function fold(list, key) {
    const v = total(list);
    if (v.n.size > 12) return list;
    const e = X.gens(v).filter((g) => g.kind === 'w' && derive.has(g.exp, key));
    if (e.length !== 1 || !X.pconst(v.d) && X.gens(X.fromPoly(v.d)).some((g) => derive.hasGen(g, key) && g !== e[0])) return list;
    const byPower = new Map();
    for (const t of v.n.values()) for (const b of v.d.size === 1 ? v.d.values() : []) {
      const k = X.qsub(t.m.find((f) => f.g === e[0])?.e || X.Q0, b.m.find((f) => f.g === e[0])?.e || X.Q0), rest = X.div(X.fromPoly(X.poly(t.c, t.m.filter((f) => f.g !== e[0]))), X.fromPoly(X.poly(b.c, b.m.filter((f) => f.g !== e[0])))), name = k.p + '/' + k.q;
      byPower.set(name, { k, c: X.add(byPower.get(name)?.c || X.ZERO, rest) });
    }
    if (!byPower.size) return list;
    const out = [];
    for (const { k, c } of byPower.values()) {
      if (!k.p) { out.push(c); continue; }
      const back = byPower.get(-k.p + '/' + k.q)?.c || X.ZERO;
      if (k.p < 0n && byPower.has(-k.p + '/' + k.q)) continue;
      const u = X.scale(e[0].exp, k.p < 0n ? X.qneg(k) : k), [p, m] = k.p < 0n ? [X.ZERO, c] : [c, back];
      out.push(X.mul(X.sub(p, m), evaluate.call('sinh', u)), X.mul(X.add(p, m), evaluate.call('cosh', u)));
    }
    return out.filter((p) => !X.isZero(p));
  }

  // ---- Корни ----

  function radicals(v, key, depth) {
    const own = gensOf(v, key), x = rational.xOf(key), rooted = own.filter((g) => g.kind === 'r');
    if (own.some((g) => g !== x && g.kind !== 'r')) return nested(v, key, depth);
    if (!rooted.length && !own.includes(x)) return null;
    if (rooted.length === 2) { // √A/√B = √(AB)/B
      const [A1, B1] = rooted.map((g) => X.fromPoly(g.base));
      if (linearIn(A1, key) && linearIn(B1, key)) {
        const joint = X.powRat(X.mul(A1, B1), HALF);
        const both = X.mul(X.div(v, X.div(X.genPow(rooted[0], HALF), X.genPow(rooted[1], HALF))), X.div(joint, B1));
        if (gensOf(both, key).filter((g) => g.kind === 'r').length === 1) { const r = attempt(() => run(both, key, depth + 1)); if (r) return r; }
      }
    }
    const degree = (g) => { const [e] = [...v.n.values(), ...v.d.values()].flatMap((t) => t.m.filter((f) => f.g === g).map((f) => f.e.q)).reduce((s, q) => [X.lcm(s[0], q)], [1n]); return e; };
    const base = rooted.length ? X.fromPoly(rooted[0].base) : letter(key), c = rational.coefs(base.n, key);
    if (!c || base.d !== X.ONE) return null;
    if (c.length > 3) return shrink(v, key, depth);
    if (c.length === 2 && rooted.length <= 1 && (rooted.length === 0 || degree(x) === 1n)) { // s = ⁿ√(ax + b)
      const q = degree(rooted[0] || x), s = fresh(depth);
      if (q === 1n) return null;
      const w = rational.evenRoot(X.mul(derive.put(v, key, over(X.sub(X.powInt(s.v, q), c[0]), c[1])), over(X.scale(X.powInt(s.v, q - 1n), Q(q)), c[1])));
      if (fractional(w, s.key)) return null;
      const r = run(w, s.key, depth + 1);
      return r && r.map((p) => derive.put(p, s.key, X.powRat(base, Q(1n, q))));
    }
    if (rooted.length === 2 && degree(x) === 1n) { // √(x + 1) и √(x + 2): первый корень становится буквой
      const s = fresh(depth), q = degree(rooted[0]);
      if (q !== 2n || c.length !== 2 || rational.coefs(rooted[1].base, key)?.length !== 2) return null;
      const w = rational.evenRoot(X.mul(derive.put(v, key, over(X.sub(X.mul(s.v, s.v), c[0]), c[1])), over(X.scale(s.v, Q(2n)), c[1])));
      const r = run(w, s.key, depth + 1);
      return r && r.map((p) => derive.put(p, s.key, X.powRat(base, HALF)));
    }
    if (c.length !== 3 || rooted.length !== 1 || degree(rooted[0]) !== 2n || degree(x) !== 1n) return null;
    return shrink(v, key, depth) || quadraticRoot(v, key, rooted[0], c, depth);
  }
  // |s| → s на любой глубине: s = √… ≥ 0
  const positive = (v, key) => X.mapGens(v, (g) => {
    if (!derive.hasGen(g, key)) return undefined;
    switch (g.kind) {
      case 'a': return positive(X.fromPoly(g.base), key);
      case 'f': return g.name === 'log' ? evaluate.log(positive(g.args[0], key)) : g.args.length === 1 ? evaluate.call(g.name, positive(g.args[0], key)) : undefined;
      case 'w': return evaluate.power(positive(g.base, key), positive(g.exp, key));
      default: return undefined;
    }
  });
  // sin √x, e^√(2x + 1): корень из линейного внутри функций, s = ⁿ√(ax + b)
  function nested(v, key, depth) {
    let base = null, q = 1n;
    const x = rational.xOf(key), walk = (w) => {
      for (const t of [...w.n.values(), ...w.d.values()]) for (const { g, e } of t.m) {
        if (!derive.hasGen(g, key)) continue;
        if (e.q !== 1n && (g === x || g.kind === 'r')) { const P = g === x ? X.genPow(g) : X.fromPoly(g.base); if (base && !X.same(base, P)) throw new X.Unsure(); base = P; q = X.lcm(q, e.q); }
        if (g.kind !== 's' && g.kind !== 'r') derive.inner(g).forEach(walk);
      }
    };
    walk(v);
    const a = base && linearIn(base, key);
    if (!a) return null;
    const s = fresh(depth), b = derive.put(base, key, X.ZERO);
    const w = positive(X.mul(derive.put(v, key, over(X.sub(X.powInt(s.v, q), b), a)), over(X.scale(X.powInt(s.v, q - 1n), Q(q)), a)), s.key);
    if (fractional(w, s.key)) return null;
    const r = run(w, s.key, depth + 1);
    return r && r.map((p) => derive.put(p, s.key, X.powRat(base, Q(1n, q))));
  }
  // R(x) + C(x)/√P, P = ax² + bx + c
  function quadraticRoot(v, key, g, [c, b, a], depth) {
    const P = X.fromPoly(g.base), root = X.genPow(g, HALF), part = (w, odd) => X.div([...w.n.values()].filter((t) => t.m.some((f) => f.g === g) === odd).reduce((s, t) => X.add(s, X.fromPoly(X.poly(t.c, t.m))), X.ZERO), X.fromPoly(w.d));
    v = derive.conjugate(v);
    if (X.gens(X.fromPoly(v.d)).includes(g)) return null;
    const plain = run(part(v, false), key, depth + 1);
    if (!plain) return null;
    const C = X.mul(part(v, true), root); // подынтегральное = C/√P
    if (!onlyX(C, key)) return null;
    const n = rational.coefs(C.n, key), d = rational.coefs(C.d, key);
    if (!n || !d) return null;
    const x = letter(key), line = X.add(X.scale(X.mul(a, x), Q(2n)), b), D = X.sub(X.mul(b, b), X.scale(X.mul(a, c), Q(4n)));
    const base = () => { // ∫1/√P
      if (S.sign(a) > 0) { const r = X.powRat(a, HALF); const sum = X.add(line, X.scale(X.mul(r, root), Q(2n))); return over(evaluate.log(X.valueNonneg(X.neg(D)) || (!X.isFree(D) && X.sign(D) < 0) ? sum : X.abs(sum)), r); } // √(x² + 1) > |x|
      const r = X.powRat(X.neg(a), HALF);
      return X.neg(over(evaluate.call('arcsin', over(line, X.powRat(D, HALF))), r));
    };
    const f = forms.factorPoly(C.d), poles = [...f.sums.map(([R, k]) => [rational.coefs(R, key), Number(k)]), ...f.m.filter((q) => isX(q.g, key)).map(({ e }) => [[X.ZERO, X.UNIT], Number(e.p)])].filter(([q]) => q && q.length > 1);
    if (poles.some(([q]) => q.length !== 2)) return euler(v, key, g, [c, b, a], depth, plain);
    // F = N(x)·√P/Π(x − αᵢ)^(kᵢ) + λ₀·∫1/√P + Σ λᵢ·∫1/((x − αᵢ)√P)
    const parts = [], columns = [];
    let den = [X.UNIT];
    const spots = poles.map(([q, k]) => ({ at: X.neg(over(q[0], q[1])), k }));
    for (const s of spots) { s.value = derive.put(P, key, s.at); s.on = X.isZero(s.value); for (let i = 0; i < s.k; i++) den = rational.times(den, [X.neg(s.at), X.UNIT]); }
    const size = Math.max(n.length - d.length, 0) + den.length;
    const D0 = rational.poly(den, key), dP = derive.d(P, key), add = (F, dF) => { const w = X.mul(dF, X.mul(D0, D0)), list = w.d === X.ONE || !derive.has(X.fromPoly(w.d), key) ? rational.coefs(w.n, key) : null; if (!list) return; parts.push(F); columns.push(list.map((q) => X.div(q, X.fromPoly(w.d)))); };
    for (let i = 0; i < size; i++) { const q = X.div(X.powInt(x, BigInt(i)), D0) , u = i ? q : X.inverse(D0); add(X.mul(u, root), X.add(X.mul(derive.d(u, key), P), X.scale(X.mul(u, dP), HALF))); }
    add('base', X.UNIT);
    for (const s of spots) if (!s.on) add(s, X.inverse(X.sub(x, s.at)));
    const w = X.mul(C, X.mul(D0, D0)), right = derive.has(X.fromPoly(w.d), key) ? null : rational.coefs(w.n, key);
    if (!right) return null;
    const scale = X.fromPoly(w.d), rows = Math.max(right.length, ...columns.map((q) => q.length));
    const found = rational.linear(Array.from({ length: rows }, (_, i) => [...columns.map((q) => q[i] || X.ZERO), right[i] ? X.div(right[i], scale) : X.ZERO]));
    if (!found) return null;
    note(found);
    let algebraic = X.ZERO;
    const out = [...plain];
    found.forEach((k, i) => {
      if (X.isZero(k)) return;
      if (parts[i] === 'base') out.push(X.mul(k, base()));
      else if (parts[i].at) out.push(X.mul(k, pole(parts[i], P, root, key, x)));
      else algebraic = X.add(algebraic, X.mul(k, parts[i]));
    });
    return X.isZero(algebraic) ? out : [algebraic, ...out];
  }
  // ∫1/((x − α)√P), m = P(α)
  function pole({ at, value: m }, P, root, key, x) {
    const slope = derive.put(derive.d(P, key), key, at), h = X.sub(x, at), top = X.add(X.mul(slope, h), X.scale(m, Q(2n)));
    if (S.sign(m) > 0) { const r = rational.evenRoot(X.powRat(m, HALF)); return X.neg(over(evaluate.log(X.abs(X.div(X.add(top, X.scale(X.mul(r, root), Q(2n))), h))), r)); }
    const r = X.powRat(X.neg(m), HALF);
    return over(evaluate.call('arctan', X.div(top, X.scale(X.mul(r, root), Q(2n)))), r);
  }
  // Подстановки Эйлера: последнее средство, x²+… неприводимо в знаменателе
  function euler(v, key, g, [c, b, a], depth, plain) {
    const s = fresh(depth), P = X.fromPoly(g.base), root = X.genPow(g, HALF), x = letter(key);
    if (S.sign(a) <= 0) return null;
    const r = X.powRat(a, HALF), at = X.div(X.sub(X.mul(s.v, s.v), c), X.add(X.scale(X.mul(r, s.v), Q(2n)), b)), sq = X.sub(s.v, X.mul(r, at));
    const odd = X.sub(v, total(plain.map((p) => derive.d(p, key))));
    const w = X.mul(derive.put(X.mapGens(X.div(odd, root), (q) => (q === g ? P : undefined)), key, at), X.mul(sq, derive.d(at, s.key)));
    const inner = run(w, s.key, depth + 1);
    return inner && [...plain, ...inner.map((p) => derive.put(p, s.key, X.add(X.mul(r, x), root)))];
  }

  // ---- По частям ----

  const ARCS = [...A.ARC, ...A.ARH, 'log'];
  function parts(v, key, depth) {
    if (v.n.size !== 1 && !gensOf(v, key).some((g) => g.kind === 'f' && ARCS.includes(g.name))) return null;
    const common = X.content(v.n).m.filter((f) => derive.hasGen(f.g, key) && f.e.q === 1n);
    const list = [...common.filter(({ g }) => g.kind === 'f' && ARCS.includes(g.name)), ...common.filter(({ g }) => isX(g, key) && common.length > 1 - (v.d === X.ONE ? 0 : 1))];
    for (const { g, e } of list) {
      const r = attempt(() => {
        const u = X.genPow(g, e), V = run(X.div(v, u), key, depth + 1);
        if (!V) return null;
        const own = total(V), next = X.mul(own, derive.d(u, key));
        if (isX(g, key) && X.gens(own).some((h) => h.kind === 'f' && ARCS.includes(h.name)) && weight(next) > 3 * weight(v)) return null;
        const rest = run(next, key, depth + 1);
        return rest && [X.mul(own, u), ...rest.map(X.neg)];
      });
      if (r) return r;
    }
    return null;
  }

  // ---- Общий способ: первообразная ищется в виде Σ cᵢ·(одночлен)/D + Σ kⱼ·ln|fⱼ| ----
  // (x·cos x − sin x)/x², eˣ·(1/x + ln x): по отдельности слагаемые не берутся, а вместе берутся.

  function guess(v, key, depth) {
    if (depth > 2) return null;
    let w = gensOf(v, key).some((g) => g.kind === 'f' && [...A.TRIG, ...A.HYP].includes(g.name) && !/^(sin|cos)h?$/.test(g.name)) ? basic(v, key) : v;
    const pairs = gensOf(w, key).filter((g) => g.kind === 'f' && (g.name === 'cos' || g.name === 'cosh')).map((c) => [c, X.fnGen(c.name === 'cos' ? 'sin' : 'sinh', c.args[0])]);
    const bottom = w.d; // cos² в знаменателе остаётся собой: по нему видно, что первообразная делится на cos
    const lower = (u) => pairs.reduce((r, [c, s]) => evaluate.replaceSquares(r, c, s, 1, c.name === 'cos' ? -1n : 1n), u);
    w = lower(w);
    // образующие: из самой функции и из производных
    const set = new Set([rational.xOf(key)]), base = [...gensOf(w, key)];
    for (let i = 0; i < base.length && set.size <= 7; i++) { const g = base[i]; if (g.kind === 'a' || set.has(g)) continue; set.add(g); for (const h of gensOf(basic(derive.d(X.genPow(g), key), key), key)) if (!set.has(h)) base.push(h); }
    if (set.size > 7) return null;
    const list = [...set], f = forms.factorPoly(bottom), exp = (g) => g.kind === 'w' && !derive.has(g.base, key);
    let D = X.UNIT;
    for (const { g, e } of f.m) if (derive.hasGen(g, key)) D = X.mul(D, exp(g) ? X.genPow(g, e) : X.powInt(X.genPow(g), X.qfloor(e) - 1n));
    const sums = f.sums.map(([P, k]) => [X.fromPoly(P), k]).filter(([P]) => derive.has(P, key));
    for (const [P, k] of sums) D = X.mul(D, X.powInt(P, k - 1n));
    const top = X.mul(w, D), degree = (g) => [...top.n.values()].reduce((s, t) => { const q = t.m.find((o) => o.g === g); return q ? Math.max(s, Number(q.e.p) / Number(q.e.q)) : s; }, 0);
    // показатели каждой образующей
    const steps = list.map((g) => {
      const n = degree(g);
      if (g.kind === 'r') return [0, 0.5];
      if (g.kind === 'f' && (g.name === 'cos' || g.name === 'cosh')) return [0, 1];
      return Array.from({ length: Math.min(6, Math.ceil(n)) + (exp(g) ? 1 : 2) }, (_, i) => i);
    });
    const most = Math.max(...[...top.n.values()].map((t) => t.m.reduce((s, q) => s + (derive.hasGen(q.g, key) && !exp(q.g) ? Number(q.e.p) / Number(q.e.q) : 0), 0))) + 1;
    let monomials = [{ v: X.inverse(D), size: 0 }];
    list.forEach((g, i) => { monomials = monomials.flatMap((m) => steps[i].map((e) => ({ v: e ? X.mul(m.v, X.genPow(g, e === 0.5 ? HALF : Q(BigInt(e)))) : m.v, size: m.size + (exp(g) ? 0 : e) }))).filter((m) => m.size <= Math.max(most, 1) + 1); });
    if (monomials.length > 90) monomials = monomials.filter((m) => m.size <= Math.max(most, 1));
    if (monomials.length > 90) return null;
    const pieces = [...monomials.map((m) => m.v), ...[...sums.map(([P]) => P), ...f.m.filter(({ g }) => derive.hasGen(g, key) && !exp(g)).map(({ g }) => X.genPow(g))].map((P) => evaluate.log(X.abs(P)))];
    const slopes = pieces.map((p) => { tick(); return lower(basic(derive.d(p, key), key)); });
    // общий знаменатель и сравнение коэффициентов
    let common = X.UNIT;
    for (const s of [w, ...slopes]) { const rest = X.mul(s, common); if (derive.has(X.fromPoly(rest.d), key)) common = X.mul(common, X.fromPoly(rest.d)); }
    const rows = new Map(), all = [...slopes, w];
    all.forEach((s, col) => {
      const u = lower(X.mul(s, common)), den = X.fromPoly(u.d);
      if (derive.has(den, key)) throw new X.Unsure();
      for (const t of u.n.values()) {
        const own = t.m.filter((q) => derive.hasGen(q.g, key)), mark = own.map((q) => q.g.id + '^' + q.e.p + '/' + q.e.q).join(' ');
        if (!rows.has(mark)) rows.set(mark, new Map());
        const row = rows.get(mark), c = X.div(X.fromPoly(X.poly(t.c, t.m.filter((q) => !own.includes(q)))), den);
        row.set(col, row.has(col) ? X.add(row.get(col), c) : c);
      }
    });
    const found = sparse([...rows.values()], pieces.length);
    note(found);
    return found && pieces.map((p, i) => X.mul(p, found[i])).filter((p) => !X.isZero(p) && derive.has(p, key));
  }
  // Метод Гаусса для разреженной системы; последний столбец — правая часть
  function sparse(rows, size) {
    const done = [];
    for (let row of rows) {
      tick();
      row = new Map(row);
      for (const { col, own } of done) { const k = row.get(col); if (!k) continue; for (const [c, x] of own) { const y = X.sub(row.get(c) || X.ZERO, X.mul(k, x)); if (X.isZero(y)) row.delete(c); else row.set(c, y); } }
      for (const [c, x] of row) if (X.isZero(x)) row.delete(c);
      const col = Math.min(...row.keys());
      if (col === Infinity) continue;
      if (col === size) return null;
      const lead = row.get(col);
      done.push({ col, own: new Map([...row].map(([c, x]) => [c, X.div(x, lead)])) });
    }
    const out = Array(size).fill(X.ZERO);
    for (const { col, own } of done.reverse()) out[col] = [...own].reduce((s, [c, x]) => (c === col ? s : c === size ? X.add(s, x) : X.sub(s, X.mul(x, out[c]))), X.ZERO);
    return out;
  }

  const WAYS = [powerRule, fraction, modules, waves, terms, substitution, trigonometry, hyperbolic, radicals, parts, guess];

  function find(v, key, { until, sign, nonzero = [] }) {
    S = { until, sign: (u) => { const s = X.isFree(u) && X.valueNonneg(u) ? 1 : X.sign(u); if (s !== undefined) { if (X.isFree(u)) nonzero.push(u); return s; } return sign(u); }, nonzero, busy: new Set(), memo: new Map() };
    let r = run(v, key, 0);
    if (!r) { const t = attempt(() => evaluate.tidy(v)); if (t && !X.same(t, v)) r = run(t, key, 0); }
    return r;
  }

  Calc.engine.integral = { find };
})();
