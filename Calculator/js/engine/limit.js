'use strict';
// Предел: алгоритм Грунтца на точных значениях exact.js.
//
//   limit.find(v, key, to, side, options)   v — значение exact.js; to: { v } — точка или { inf: ±1 }; side: '+' или '−' у точки
//     → { v }            предел — число или выражение
//       { inf: ±1 }      бесконечность
//       { wave: true }   колеблется, предела нет
//       { empty: true }  рядом с точкой функция не определена
//     Исключения: Hard — способ не справился; Need { v } — ответ зависит от знака буквенного выражения v
//     options.signs: Map ключ → ±1, что известно о знаках букв; options.nonzero: сюда складываются значения,
//     которые по ходу решения считались ненулевыми; options.until: предел времени
//
// Всё сводится к t → +∞ (x = a + 1/t). Дальше среди множителей ищется самый быстрорастущий класс, через его представителя
// ω → 0 функция раскладывается в ряд, старший член даёт ответ либо задачу проще. Поэтому 0/0, 1^∞ и ∞ − ∞ — не особые случаи.
//
// Экспоненты внутри хранятся как fnGen('exp', E) и не делятся на части: e^(t·ln(1 + 1/t)) обязан остаться целым, а exact.js
// разложил бы его в (t + 1)^t/t^t. sin u и cos u при u → ∞ — «волны»: ограниченные величины без предела.
//
// Ответу не верим: calculus.js сверяет его с самой функцией вблизи точки.
(function () {
  const A = Calc.core.ast;
  const X = Calc.engine.exact;
  const { evaluate, derive } = Calc.engine;
  const { Q, Q0, Q1 } = X;

  class Hard extends Error {}
  class Need extends Error { constructor(v) { super('знак'); this.v = v; } }
  class Empty extends Error {} // функция не определена при больших t
  class Wave extends Error {}

  const T = 't_lim', tNode = A.sym('t', 'lim');
  const t = () => X.genPow(X.symGen(tNode));
  const has = (v) => derive.has(v, T);
  const pi = () => X.genPow(X.constGen('pi'));
  const MAX_DEPTH = 14;
  let S = null; // состояние одной задачи

  const tick = () => { X.refresh(); if (performance.now() > S.until) throw new Hard('время'); };

  // ---- Экспоненты ----

  const isExp = (g) => g.kind === 'w' || (g.kind === 'f' && g.name === 'exp');
  const logBase = (b) => { // знак буквы уже известен: ln|a| → ln a
    if (X.same(b, t()) || X.same(b, evaluate.log(t()))) return evaluate.log(b);
    const m = has(b) && X.isOne(X.fromPoly(b.d)) && leader(b.n);
    if (m) return X.add(m.E, evaluate.log(X.abs(m.rest)));
    const s = has(b) ? 0 : S.given.get(X.key(b)) || -(S.given.get(X.key(X.neg(b))) || 0);
    return evaluate.log(s ? X.scale(b, Q(BigInt(s))) : X.abs(b));
  };
  const powerOf = (g) => (g.kind === 'w' ? X.mul(g.exp, X.ratOf(g.base) || !X.gens(g.base).length ? evaluate.log(g.base) : logOf(g.base)) : g.args[0]);
  function logOf(b) { // основание степени обязано быть положительным
    if (!X.valueNonneg(b) && signAt(b) <= 0) throw new Empty();
    return has(b) ? logBase(b) : evaluate.log(b);
  }
  // exp(E) одной образующей; без t — обычная степень
  function exp(E) {
    if (X.isZero(E)) return X.UNIT;
    if (!has(E)) return evaluate.power(X.genPow(X.constGen('e')), E);
    return X.genPow(X.fnGen('exp', E));
  }
  // Слагаемое многочлена → { c: без экспонент, E: показатель общей экспоненты или null }
  function split(P) {
    return [...P.values()].map((q) => {
      const e = q.m.filter(({ g }) => isExp(g) && derive.hasGen(g, T));
      if (!e.length) return { c: X.fromPoly(X.poly(q.c, q.m)), E: null };
      const E = e.reduce((s, f) => X.add(s, X.scale(powerOf(f.g), f.e)), X.ZERO);
      return { c: derive.monomial(q.c, q.m.filter((f) => !e.includes(f))), E: X.isZero(E) ? null : E };
    });
  }
  function parts(v) {
    let n = split(v.n), d = split(v.d);
    if (d.length === 1) { // (t + 1)^t/t^t — одна экспонента
      const [{ c, E }] = d;
      n = n.map((q) => { const e = E ? X.sub(q.E || X.ZERO, E) : q.E; return { c: X.div(q.c, c), E: e && X.isZero(e) ? null : e }; });
      d = [{ c: X.UNIT, E: null }];
    }
    return { n, d };
  }

  // ---- Самый быстрый класс ----

  // Класс: { x: true } — сам t, иначе { E }: экспонента с показателем E → ±∞
  const logs = (k) => (k.x ? X.genPow(X.fnGen('log', t())) : k.E);
  function faster(a, b) { // 1: a быстрее, −1: b быстрее, 0: один класс
    if (a.x && b.x) return 0;
    const r = limInf(X.div(logs(a), logs(b)));
    if (r.inf) return 1;
    if (r.v && X.isZero(r.v)) return -1;
    if (!r.v) throw new Hard('сравнение');
    return 0;
  }
  function top(a, b) { // объединение списков, остаётся только самый быстрый класс
    if (!a.length) return b;
    if (!b.length) return a;
    const s = faster(a[0], b[0]);
    return s > 0 ? a : s < 0 ? b : [...a, ...b.filter((q) => !a.some((p) => (p.x ? q.x : q.E && X.same(p.E, q.E))))];
  }
  function mrv(v) {
    if (!has(v)) return [];
    const k = X.key(v);
    if (S.mrv.has(k)) return S.mrv.get(k);
    tick();
    let out = [];
    const { n, d } = parts(v);
    for (const { c, E } of [...n, ...d]) {
      for (const g of X.gens(c)) out = top(out, mrvGen(g));
      if (!E) continue;
      const l = limInf(E);
      if (l.wave) throw new Wave();
      if (l.inf) out = top(out, [{ E }]);
      out = top(out, mrv(E));
    }
    S.mrv.set(k, out);
    return out;
  }
  function mrvGen(g) {
    if (!derive.hasGen(g, T)) return [];
    if (g.kind === 's') return [{ x: true }];
    if (isWave(g) && !S.wide) return [];
    return derive.inner(g).reduce((s, v) => top(s, mrv(v)), []);
  }
  function isWave(g) {
    if (g.kind !== 'f' || (g.name !== 'sin' && g.name !== 'cos') || !has(g.args[0])) return false;
    if (!S.waves.has(g)) {
      let wave;
      try { const l = limInf(g.args[0]); wave = !!(l.inf || l.wave); } catch (e) { // sin(bt): ограничен при любом b, знак нужен, только если предела из-за него нет
        if (!(e instanceof Need) || !['sin', 'cos'].includes(g.name)) throw e;
        S.free = S.free || e.v; wave = true;
      }
      S.waves.set(g, wave);
    }
    return S.waves.get(g);
  }

  // ---- Ряды по ω ----
  // { list: [{ e, c }] по возрастанию e, O: показатель отброшенного или null }

  const ser = (list, O = null) => ({ list, O });
  const constant = (c) => ser(X.isZero(c) ? [] : [{ e: Q0, c }]);
  const lower = (a, b) => (a === null ? b : b === null ? a : X.qcmp(a, b) <= 0 ? a : b);
  function collect(items, O) {
    const map = new Map();
    for (const { e, c } of items) {
      if (O && X.qcmp(e, O) >= 0) continue;
      const k = e.p + '/' + e.q, old = map.get(k);
      map.set(k, { e, c: old ? X.add(old.c, c) : c });
    }
    return ser([...map.values()].filter(({ c }) => !vanishes(c)).sort((a, b) => X.qcmp(a.e, b.e)), O);
  }
  // Ноль ли коэффициент. Равенство ключей не доказывает неравенства: сверяем числом
  function vanishes(c) {
    if (X.isZero(c)) return true;
    if (!X.gens(c).some((g) => g.kind === 'f' || g.kind === 'r')) return false;
    const k = X.key(c);
    if (S.zero.has(k)) return S.zero.get(k);
    const node = Calc.engine.forms.toAst(c), keys = A.freeVars(node);
    let zero = 0, other = 0;
    for (const [i, a] of [1.37, 3.61, 7.93, 19.7].entries()) {
      const env = Object.fromEntries(keys.map((q, j) => [q, a * (1 + 0.31 * j) + (i % 2 ? 0.2 * j : 0)]));
      const r = Calc.core.precise(node, env, { far: false });
      if (!r || !Number.isFinite(r.v)) continue;
      if (Math.abs(r.v) <= 1e-40) zero++; else other++;
      if (!keys.length) break;
    }
    if (zero && !other && !X.isZero(evaluate.tidy(c))) throw new Hard('ноль не доказан');
    S.zero.set(k, zero > 0 && !other);
    return zero > 0 && !other;
  }
  const addS = (a, b) => collect([...a.list, ...b.list], lower(a.O, b.O));
  const scaleS = (a, k) => ser(a.list.map(({ e, c }) => ({ e, c: X.mul(c, k) })).filter(({ c }) => !X.isZero(c)), a.O);
  const first = (a) => (a.list.length ? a.list[0].e : a.O);
  function mulS(a, b) {
    if (!a.list.length && !a.O) return a;
    if (!b.list.length && !b.O) return b;
    const O = lower(a.O && X.qadd(a.O, first(b)), b.O && X.qadd(b.O, first(a)));
    if (a.list.length * b.list.length > 1500) throw new Hard('ряд');
    const items = [];
    for (const p of a.list) for (const q of b.list) {
      const e = X.qadd(p.e, q.e);
      if (O && X.qcmp(e, O) >= 0) break;
      items.push({ e, c: whole(X.mul(p.c, q.c)) });
    }
    return collect(items, O);
  }
  // exp(a)·exp(b) → exp(a + b)
  function whole(c) {
    if (![...c.n.values(), ...c.d.values()].some((q) => q.m.filter(({ g }) => isExp(g) && derive.hasGen(g, T)).length > 1)) return c;
    const sum = (list) => list.reduce((s, { c: k, E }) => X.add(s, E ? X.mul(k, exp(E)) : k), X.ZERO);
    return X.div(sum(split(c.n)), sum(split(c.d)));
  }
  const cut = (a) => { // старший член отдельно; ноль с остатком — мало членов
    if (a.list.length) return a.list[0];
    if (a.O) throw new RangeError('мало членов');
    return null;
  };
  // Σ aₖ·δᵏ, δ → 0
  function compose(coef, delta, start = 0) {
    const low = first(delta);
    if (low === null) return constant(coef(0));
    if (X.qcmp(low, Q0) <= 0) throw new Hard('ряд не сходится');
    let out = start ? ser([]) : constant(coef(0)), power = null;
    for (let k = 1; k < S.terms; k++) {
      power = power ? mulS(power, delta) : delta;
      const a = coef(k);
      if (!X.isZero(a)) out = addS(out, scaleS(power, a));
      if (!power.list.length) break;
    }
    return collect(out.list, lower(out.O, X.qmul(low, Q(BigInt(S.terms)))));
  }
  const tail = (a, { e, c }) => ser(a.list.slice(1).map((q) => ({ e: X.qsub(q.e, e), c: X.div(q.c, c) })), a.O && X.qsub(a.O, e)); // a = c·ω^e·(1 + δ)
  const nonzero = (c) => { if (!has(c) && X.isFree(c)) S.nonzero.push(c); };
  function powS(a, p) {
    if (p.p === 0n) return constant(X.UNIT);
    if (p.q === 1n && p.p > 0n && p.p <= 12n) { let r = a; for (let i = 1n; i < p.p; i++) r = mulS(r, a); return r; }
    const lead = cut(a);
    if (!lead) { if (p.p < 0n) throw new Empty(); return a; }
    nonzero(lead.c);
    let c;
    if (p.q === 1n) c = X.powInt(lead.c, p.p);
    else {
      const s = signAt(lead.c);
      if (s < 0 && p.q % 2n === 0n) throw new Empty();
      c = X.powRat(s < 0 ? X.neg(lead.c) : lead.c, p);
      if (s < 0 && X.isOdd(p.p)) c = X.neg(c);
    }
    let binomial = Q1;
    const list = [Q1];
    const coef = (k) => { while (list.length <= k) { const i = BigInt(list.length); binomial = X.qmul(binomial, X.qdiv(X.qsub(p, Q(i - 1n)), Q(i))); list.push(binomial); } return X.rat(list[k]); };
    const r = compose(coef, tail(a, lead)), e = X.qmul(lead.e, p);
    return ser(r.list.map((q) => ({ e: X.qadd(q.e, e), c: whole(X.mul(q.c, c)) })), r.O && X.qadd(r.O, e));
  }
  function logS(a, h) {
    const lead = cut(a);
    if (!lead) throw new Empty();
    nonzero(lead.c);
    if (signAt(lead.c) < 0) throw new Empty();
    const r = compose((k) => (k ? X.rat(Q(k % 2 ? 1n : -1n, BigInt(k))) : X.ZERO), tail(a, lead));
    return addS(constant(X.add(logBase(lead.c), X.scale(h, lead.e))), r);
  }
  const factorials = [1n];
  const fact = (k) => { while (factorials.length <= k) factorials.push(factorials.at(-1) * BigInt(factorials.length)); return factorials[k]; };
  function parted(a) { // [всё, что не стремится к нулю по ω, остаток]
    const zero = a.list.filter(({ e }) => e.p <= 0n);
    if (a.O && a.O.p <= 0n) throw new RangeError('мало членов');
    return [zero, ser(a.list.filter(({ e }) => e.p > 0n), a.O)];
  }
  function expS(a) {
    const [zero, delta] = parted(a);
    if (zero.some(({ e }) => e.p < 0n)) throw new Hard('показатель');
    const r = compose((k) => X.rat(Q(1n, fact(k))), delta);
    return zero.length ? scaleS(r, exp(zero[0].c)) : r;
  }
  function waveS(name, a, back) {
    const [zero, delta] = parted(a);
    const sin = compose((k) => (k % 2 ? X.rat(Q(k % 4 === 1 ? 1n : -1n, fact(k))) : X.ZERO), delta), cos = compose((k) => (k % 2 ? X.ZERO : X.rat(Q(k % 4 ? -1n : 1n, fact(k)))), delta);
    if (!zero.length) return name === 'sin' ? sin : cos;
    const U = zero.reduce((s, { e, c }) => X.add(s, X.mul(c, back(e))), X.ZERO), su = evaluate.call('sin', U), cu = evaluate.call('cos', U);
    return name === 'sin' ? addS(scaleS(cos, su), scaleS(sin, cu)) : addS(scaleS(cos, cu), scaleS(sin, X.neg(su)));
  }
  function arctanS(a) {
    const lead = cut(a);
    if (lead && lead.e.p < 0n) return addS(constant(X.scale(pi(), Q(BigInt(signAt(lead.c)), 2n))), scaleS(arctanS(powS(a, Q(-1n))), X.int(-1)));
    const [zero, delta] = parted(a), z = zero.length ? zero[0].c : X.ZERO;
    if (X.isZero(z)) return compose((k) => (k % 2 ? X.rat(Q(k % 4 === 1 ? 1n : -1n, BigInt(k))) : X.ZERO), delta);
    // коэффициенты ряда в точке z: k·aₖ — коэффициент 1/(1 + (z + δ)²)
    const s = X.add(X.UNIT, X.mul(z, z)), b = [X.inverse(s)];
    const coef = (k) => {
      if (!k) return evaluate.call('arctan', z);
      while (b.length < k) { const n = b.length; b.push(X.neg(X.div(X.add(X.mul(X.scale(z, Q(2n)), b[n - 1]), n > 1 ? b[n - 2] : X.ZERO), s))); }
      return X.scale(b[k - 1], Q(1n, BigInt(k)));
    };
    return compose(coef, delta);
  }

  // Разложение v по ω = e^h
  function expand(v, omega) {
    const { h, back } = omega;
    const memo = new Map(), touches = new Map();
    const inClass = (E) => omega.x ? null : ratio(E);
    const ratio = (E) => { // E/h → c ≠ 0, если экспонента из этого класса
      const k = X.key(E);
      if (!S.ratio.has(k)) S.ratio.set(k, new Map());
      const own = S.ratio.get(k), hk = X.key(h);
      if (!own.has(hk)) {
        const l = limInf(E);
        let c = null;
        if (l.inf) { const r = limInf(X.div(E, h)); if (r.inf || !r.v) throw new Hard('порядок'); if (!X.isZero(r.v)) c = X.ratOf(r.v); if (!X.isZero(r.v) && !c) throw new Hard('иррациональный порядок'); }
        own.set(hk, c);
      }
      return own.get(hk);
    };
    const touched = (u) => {
      if (!has(u)) return false;
      const k = X.key(u);
      if (!touches.has(k)) {
        const { n, d } = parts(u);
        touches.set(k, [...n, ...d].some(({ c, E }) => (E && (inClass(E) || touched(E))) || X.gens(c).some(touchedGen)));
      }
      return touches.get(k);
    };
    const touchedGen = (g) => {
      if (!derive.hasGen(g, T)) return false;
      if (g.kind === 's') return !!omega.x;
      return (S.wide || !isWave(g)) && derive.inner(g).some(touched);
    };
    const go = (u) => {
      if (!touched(u)) return constant(u);
      const { n, d } = parts(u);
      const top = n.map(one).reduce(addS), bottom = d.map(one).reduce(addS);
      return d.length === 1 && X.isOne(d[0].c) && !d[0].E ? top : mulS(top, powS(bottom, Q(-1n)));
    };
    const one = ({ c, E }) => {
      let r = constant(X.UNIT);
      const plain = [];
      for (const [P, side] of [[c.n, 1n], [c.d, -1n]]) {
        if (side < 0n && P.size > 1) { r = mulS(r, powS([...P.values()].map((q) => one({ c: X.fromPoly(X.poly(q.c, q.m)), E: null })).reduce(addS), Q(-1n))); continue; }
        if (P.size > 1) { r = mulS(r, [...P.values()].map((q) => one({ c: X.fromPoly(X.poly(q.c, q.m)), E: null })).reduce(addS)); continue; }
        for (const q of P.values()) {
          plain.push(derive.monomial(side > 0n ? q.c : X.qdiv(Q1, q.c), q.m.filter((f) => !touchedGen(f.g)).map((f) => ({ g: f.g, e: X.qmul(f.e, Q(side)) }))));
          for (const f of q.m) if (touchedGen(f.g)) r = mulS(r, gen(f.g, X.qmul(f.e, Q(side))));
        }
      }
      r = scaleS(r, plain.reduce(X.mul, X.UNIT));
      if (!E) return r;
      const k = inClass(E);
      if (k) { // exp(E) = ω^k·exp(E − k·h); в остатке ω может остаться: e^(t + e^(−t))
        const left = X.sub(E, X.scale(h, k)), own = touched(left) ? expS(go(left)) : constant(exp(left)), all = mulS(r, own);
        return ser(all.list.map((q) => ({ e: X.qadd(q.e, k), c: whole(q.c) })), all.O && X.qadd(all.O, k));
      }
      return touched(E) ? mulS(r, expS(go(E))) : ser(r.list.map((q) => ({ e: q.e, c: whole(X.mul(q.c, exp(E))) })), r.O);
    };
    const gen = (g, e) => {
      if (g.kind === 's') return ser([{ e: X.qneg(e), c: X.UNIT }]); // t = ω^(−1)
      if (!memo.has(g)) memo.set(g, base(g));
      return X.qeq(e, Q1) ? memo.get(g) : powS(memo.get(g), e);
    };
    const base = (g) => {
      tick();
      switch (g.kind) {
        case 'r': case 'u': return go(X.fromPoly(g.base));
        case 'a': { const a = go(X.fromPoly(g.base)), lead = cut(a); return !lead || signAt(lead.c) > 0 ? a : scaleS(a, X.int(-1)); }
        case 'f': {
          const a = go(g.args[0]);
          switch (g.name) {
            case 'log': return logS(a, h);
            case 'sin': case 'cos': return waveS(g.name, a, back);
            case 'arctan': return arctanS(a);
            case 'sign': { const lead = cut(a); return lead ? constant(X.int(signAt(lead.c))) : ser([]); }
            default: throw new Hard(g.name);
          }
        }
        default: throw new Hard(g.kind);
      }
    };
    return go(v);
  }

  // ---- Старший член и предел ----

  function lead(v) {
    const k = X.key(v);
    if (S.lead.has(k)) return S.lead.get(k);
    tick();
    if (++S.depth > MAX_DEPTH) throw new Hard('глубина');
    try {
      const set = mrv(v);
      let r;
      if (!set.length) r = { e: Q0, c: v }; // только волны
      else {
        let omega;
        if (set.some((q) => q.x)) omega = { x: true, h: X.neg(X.genPow(X.fnGen('log', t()))), back: (e) => X.powRat(t(), X.qneg(e)) };
        else {
          const { E } = set.reduce((a, b) => (Calc.engine.derive.weigh(Calc.engine.forms.toAst(b.E)) < Calc.engine.derive.weigh(Calc.engine.forms.toAst(a.E)) ? b : a)), s = limInf(E).inf;
          const h = s > 0 ? X.neg(E) : E;
          omega = { h, back: (e) => exp(X.scale(h, e)) };
        }
        for (const terms of [3, 5, 9, 16, 28]) {
          S.terms = terms;
          try {
            const a = expand(v, omega);
            if (!a.list.length) { if (a.O) continue; r = null; } else r = a.list[0];
            break;
          } catch (e) { if (!(e instanceof RangeError) || terms === 28) throw e; }
        }
        if (r === undefined) throw new Hard('члены сокращаются');
      }
      S.lead.set(k, r);
      return r;
    } finally { S.depth--; }
  }
  // Знак v при больших t
  function signAt(v) {
    if (X.isZero(v)) return 0;
    if (!has(v)) return signOf(v);
    const k = X.key(v);
    if (!S.signs.has(k)) {
      const l = lead(v);
      S.signs.set(k, !l ? 0 : waves(l.c).length ? waveSign(l.c) : X.same(l.c, v) ? signAt(down(v)) : signAt(l.c));
    }
    return S.signs.get(k);
  }
  function signOf(c) { // число или выражение из букв
    const s = X.sign(c);
    if (s !== undefined) { if (!s) throw new Hard('ноль'); return s; }
    let out = 1;
    const { c: k, list } = X.factors(c);
    if (k.p < 0n) out = -1;
    for (const { base, e } of list) {
      const u = X.fromPoly(base);
      if (e.q % 2n === 0n || !X.isOdd(e.p) || X.polyNonneg(base)) { S.nonzero.push(u); continue; }
      const own = X.sign(u);
      if (own) { out *= own; continue; }
      const known = S.given.get(X.key(u));
      if (known === undefined) {
        const opposite = S.given.get(X.key(X.neg(u)));
        if (opposite === undefined) throw new Need(u);
        out *= -opposite;
      } else out *= known;
    }
    return out;
  }
  const waves = (v) => X.gens(v).filter((g) => has(X.genPow(g)) && isWave(g));
  // Волна u(sin U, …), отделённая от нуля: 2 + sin t > 0
  function waveSign(v) {
    const range = (P) => {
      let lo = 0, hi = 0;
      for (const q of P.values()) {
        const rest = X.fromPoly(X.poly(q.c, q.m.filter((f) => !(derive.hasGen(f.g, T) && isWave(f.g))))), own = q.m.filter((f) => derive.hasGen(f.g, T) && isWave(f.g));
        const l = has(rest) ? limInf(rest) : { v: rest };
        if (!l.v || X.isFree(l.v)) throw new Wave();
        const k = Calc.core.numeric.value(Calc.engine.forms.toAst(l.v));
        const even = own.length > 0 && own.every((f) => f.e.q === 1n && f.e.p % 2n === 0n);
        if (own.some((f) => f.e.q !== 1n || f.e.p < 0n)) throw new Wave();
        const [a, b] = own.length ? (even ? [0, k] : [-Math.abs(k), Math.abs(k)]) : [k, k];
        lo += Math.min(a, b); hi += Math.max(a, b);
      }
      return lo > 1e-9 ? 1 : hi < -1e-9 ? -1 : 0;
    };
    const s = range(v.n) * range(v.d);
    if (!s) throw new Wave();
    return s;
  }
  // Осталось только ln t и медленнее: t → e^t понижает на ступень
  const down = (v) => X.mapGens(v, function shift(g) {
    if (!derive.hasGen(g, T)) return undefined;
    if (g.kind === 'f' && g.name === 'log' && X.same(g.args[0], t())) return t();
    if (g.kind === 's') throw new Hard('спуск');
    const go = (u) => X.mapGens(u, shift);
    switch (g.kind) {
      case 'f': return g.name === 'log' ? evaluate.log(go(g.args[0])) : g.name === 'exp' ? exp(go(g.args[0])) : evaluate.call(g.name, go(g.args[0]));
      case 'w': return exp(go(powerOf(g)));
      case 'a': return X.abs(go(X.fromPoly(g.base)));
      default: return go(X.fromPoly(g.base));
    }
  });

  function limInf(v) {
    if (!has(v)) return { v };
    const k = X.key(v);
    if (S.done.has(k)) return S.done.get(k);
    const r = compute(v);
    S.done.set(k, r);
    return r;
  }
  function compute(v) {
    tick();
    const l = lead(v);
    if (!l) return { v: X.ZERO };
    const own = waves(l.c);
    if (own.length) amplitude(l.c);
    if (l.e.p > 0n) { if (own.length) bounded(l.c); return { v: X.ZERO }; }
    if (l.e.p < 0n) return { inf: signAt(l.c) };
    if (own.length) return calm(l.c);
    return limInf(X.same(l.c, v) ? down(v) : l.c);
  }
  // (a + 2)·sin t: предела нет, только если a + 2 ≠ 0
  function amplitude(c) {
    const f = Calc.engine.forms.factorPoly(c.n);
    for (const u of [...f.m.map(({ g }) => X.genPow(g)), ...f.sums.map(([P]) => X.fromPoly(P))]) if (X.isFree(u) && !has(u)) S.size.push(u);
  }
  // Волны только в числителе: 1/sin t не ограничена
  function bounded(c) {
    const inside = (P) => [...P.values()].some((q) => q.m.some(({ g }) => derive.hasGen(g, T) && isWave(g)));
    if (inside(c.d) && !range0(c.d)) throw new Wave();
    if (deep(c)) throw new Hard('волна внутри функции');
  }
  const range0 = (P) => { try { waveSign(X.fromPoly(P)); return true; } catch (e) { if (e instanceof Wave) return false; throw e; } };
  const deep = (c) => X.gens(c).some((g) => !isWave(g) && derive.hasGen(g, T) && derive.inner(g).some((u) => waves(u).length || deep(u)));
  // c = Σ rest·волны: предел есть, только если множители при волнах стремятся к нулю
  function calm(c) {
    if (deep(c)) throw new Wave();
    const flat = X.isZero(X.sub(c, X.fromPoly(c.n))) ? c.n : null;
    if (!flat) throw new Wave();
    let still = X.ZERO, moving = false;
    const sizes = [];
    for (const q of flat.values()) {
      const own = q.m.filter((f) => derive.hasGen(f.g, T) && isWave(f.g)), rest = X.fromPoly(X.poly(q.c, q.m.filter((f) => !own.includes(f))));
      if (!own.length) { still = X.add(still, rest); continue; }
      if (own.some((f) => f.e.q !== 1n)) throw new Wave();
      const l = limInf(rest);
      if (!(l.v && X.isZero(l.v))) { moving = true; sizes.push(l.v && X.isFree(l.v) ? l.v : null); }
    }
    if (moving && !sizes.includes(null)) S.size.push(sizes[0]); // a·sin t + b
    if (moving) return spread(c) || { wave: true };
    return limInf(still);
  }

  // sin √(t + 1) − sin √t: две волны, разность фаз которых стремится к нулю. Раскладываем в ряд и сами фазы
  function spread(c) {
    if (S.wide || new Set(waves(c).map((g) => X.key(g.args[0]))).size < 2) return null;
    const kept = [S.mrv, S.lead];
    let l;
    S.wide = true; S.mrv = new Map(); S.lead = new Map();
    try { l = lead(c); } finally { S.wide = false; [S.mrv, S.lead] = kept; }
    if (!l) return { v: X.ZERO };
    if (X.same(l.c, c) || (l.e.p >= 0n && deep(l.c))) return null;
    return l.e.p > 0n ? (bounded(l.c), { v: X.ZERO }) : l.e.p < 0n ? { inf: signAt(l.c) } : limInf(l.c);
  }

  // ---- Подготовка ----

  // 2^t + 3^t: старшее слагаемое 3^t. Порядки 2^t и 3^t несоизмеримы, поэтому его выносим заранее
  function leader(P) { // { E, rest }: P = e^E·rest
    const rows = [...P.values()].map((q) => ({ q, E: q.m.filter(({ g }) => derive.hasGen(g, T) && isExp(g)).reduce((s, f) => X.add(s, X.scale(powerOf(f.g), f.e)), X.ZERO) }));
    if (rows.length < 2 || rows.length > 6 || rows.filter((r) => !X.isZero(r.E)).length < 2) return null;
    const rates = rows.map((r) => { const c = X.div(r.E, t()); return has(c) || X.isFree(c) ? NaN : Calc.core.numeric.value(Calc.engine.forms.toAst(c)); });
    if (rates.some(Number.isNaN)) return null;
    const top = Math.max(...rates), best = rows.filter((_, i) => rates[i] === top);
    if (top <= 0 || best.length !== 1) return null;
    const { E } = best[0];
    return { E, rest: rows.reduce((s, r) => X.add(s, X.mul(X.fromPoly(X.poly(r.q.c, r.q.m.filter(({ g }) => !(derive.hasGen(g, T) && isExp(g))))), exp(X.sub(r.E, E)))), X.ZERO) };
  }

  // Остаются t, ln, корни, модули, экспоненты, sin, cos, arctan, sign
  function plain(v) {
    const one = X.UNIT, sq = (u) => X.mul(u, u), root = (u) => X.powRat(u, X.HALF), e = () => X.genPow(X.constGen('e'));
    const call = (name, u) => evaluate.call(name, u), halfPi = () => X.scale(pi(), X.HALF);
    const pair = (u) => { const a = evaluate.power(e(), u); return [a, X.inverse(a)]; };
    const swap = (g) => {
      if (!derive.hasGen(g, T) || g.kind === 's') return undefined;
      const go = (u) => X.mapGens(u, swap);
      if (g.kind === 'a') return X.abs(go(X.fromPoly(g.base)));
      if (g.kind === 'r' || g.kind === 'u') return go(X.fromPoly(g.base));
      if (g.kind === 'w') return X.genPow(X.powGen(go(g.base), go(g.exp)));
      if (g.kind !== 'f') return undefined;
      if (g.name === 'pow') throw new Hard('степень отрицательного числа');
      const u = go(g.args[0]);
      switch (g.name) {
        case 'log': { const m = X.isOne(X.fromPoly(u.d)) && leader(u.n); return m ? X.add(m.E, evaluate.log(m.rest)) : evaluate.log(u); }
        case 'exp': return exp(u);
        case 'tan': return X.div(call('sin', u), call('cos', u));
        case 'cot': return X.div(call('cos', u), call('sin', u));
        case 'sec': return X.inverse(call('cos', u));
        case 'csc': return X.inverse(call('sin', u));
        case 'arcsin': return X.genPow(X.fnGen('arctan', X.div(u, root(X.sub(one, sq(u))))));
        case 'arccos': return X.sub(halfPi(), X.genPow(X.fnGen('arctan', X.div(u, root(X.sub(one, sq(u)))))));
        case 'arccot': return X.sub(halfPi(), call('arctan', u));
        case 'arcsec': { const w = X.inverse(u); return X.sub(halfPi(), X.genPow(X.fnGen('arctan', X.div(w, root(X.sub(one, sq(w))))))); }
        case 'arccsc': { const w = X.inverse(u); return X.genPow(X.fnGen('arctan', X.div(w, root(X.sub(one, sq(w)))))); }
        case 'sinh': case 'cosh': case 'tanh': case 'coth': case 'sech': case 'csch': {
          const [a, b] = pair(u), m = X.sub(a, b), p = X.add(a, b);
          return { sinh: () => X.scale(m, X.HALF), cosh: () => X.scale(p, X.HALF), tanh: () => X.div(m, p), coth: () => X.div(p, m), sech: () => X.div(X.int(2), p), csch: () => X.div(X.int(2), m) }[g.name]();
        }
        case 'arsinh': return evaluate.log(X.add(u, root(X.add(sq(u), one))));
        case 'arcosh': return evaluate.log(X.add(u, root(X.sub(sq(u), one))));
        case 'artanh': return X.scale(evaluate.log(X.div(X.add(one, u), X.sub(one, u))), X.HALF);
        case 'arcoth': return X.scale(evaluate.log(X.div(X.add(u, one), X.sub(u, one))), X.HALF);
        case 'arsech': { const w = X.inverse(u); return evaluate.log(X.add(w, root(X.sub(sq(w), one)))); }
        case 'arcsch': { const w = X.inverse(u); return evaluate.log(X.add(w, root(X.add(sq(w), one)))); }
        case 'fact': throw new Hard('факториал');
        default: return X.genPow(X.fnGen(g.name, u));
      }
    };
    return X.mapGens(v, swap);
  }

  // xⁿ − aⁿ при x → a: aⁿ пишем как e^(n·ln a), иначе ряд xⁿ с ним не сократится
  function alike(v) {
    const own = X.gens(v).filter((g) => g.kind === 'w' && g.free);
    if (!own.some((g) => derive.hasGen(g, T)) || own.every((g) => derive.hasGen(g, T))) return v;
    return X.mapGens(v, (g) => (own.includes(g) && !derive.hasGen(g, T) ? evaluate.power(X.genPow(X.constGen('e')), powerOf(g)) : undefined));
  }
  // t·e^(n·ln t) → e^((n + 1)·ln t): важен знак n + 1, а не n
  function gather(v) {
    const n = leader(v.n), d = leader(v.d);
    if (n || d) return X.mul(X.div(n ? n.rest : X.fromPoly(v.n), d ? d.rest : X.fromPoly(v.d)), exp(X.sub(n ? n.E : X.ZERO, d ? d.E : X.ZERO)));
    return [t(), evaluate.log(t())].reduce(fused, v);
  }
  function fused(v, B) { // B — t или ln t
    const L = evaluate.log(B), [B0] = X.gens(B), power = (g) => (g.kind === 'w' ? powerOf(g) : g.args[0]), slow = (g) => isExp(g) && !has(X.div(power(g), L)) && X.isFree(X.div(power(g), L));
    const joined = (list) => { // [одночлен без степеней t, общая экспонента] или null
      const p = list.filter(({ g }) => g === B0), e = list.filter(({ g }) => slow(g));
      if (!e.length || p.length + e.length < 2) return null;
      return [...p.map((f) => X.scale(L, f.e)), ...e.map((f) => X.scale(power(f.g), f.e))].reduce(X.add);
    };
    const both = (n, d) => [...n, ...d.map(({ g, e }) => ({ g, e: X.qneg(e) }))];
    const outer = both(X.content(v.n).m, X.content(v.d).m), E = joined(outer); // общие множители числителя и знаменателя
    if (E) { const own = outer.filter(({ g }) => g === B0 || slow(g)); return X.mul(fused(X.div(v, derive.monomial(Q1, own)), B), exp(E)); }
    const part = (P) => [...P.values()].reduce((sum, q) => {
      const own = joined(q.m);
      return X.add(sum, own ? X.mul(X.fromPoly(X.poly(q.c, q.m.filter(({ g }) => g !== B0 && !slow(g)))), exp(own)) : X.fromPoly(X.poly(q.c, q.m)));
    }, X.ZERO);
    return X.div(part(v.n), part(v.d));
  }

  function find(v, key, to, side, options = {}) {
    if (!derive.has(v, key)) return { v };
    S = { depth: 0, wide: false, terms: 3, until: options.until || performance.now() + 1500, given: options.signs || new Map(), nonzero: options.nonzero || [], mrv: new Map(), waves: new Map(), zero: new Map(), ratio: new Map(), lead: new Map(), signs: new Map(), done: new Map(), size: [] };
    const wave = () => { if (S.free) throw new Need(S.free); S.nonzero.push(...S.size); return { wave: true }; };
    try {
      const at = to.inf ? X.scale(t(), Q(BigInt(to.inf))) : X.add(to.v, X.scale(X.inverse(t()), Q(side === '-' ? -1n : 1n)));
      const r = limInf(gather(plain(alike(derive.put(v, key, at)))));
      return r.wave ? wave() : r;
    } catch (e) {
      if (e instanceof Empty) return { empty: true };
      if (e instanceof Wave) return wave();
      if (e instanceof X.TooBig || e instanceof X.Unsure || e instanceof X.Undefined || e instanceof RangeError) throw new Hard(e.message);
      throw e;
    }
  }

  Calc.engine.limit = { find, Hard, Need };
})();
