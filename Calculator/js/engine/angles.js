'use strict';
// Точные значения, которых нет в таблице углов evaluate.js. Только числа, без букв; всё доказывается точным счётом,
// double лишь подсказывает, что доказывать. Не вышло — null, и выражение остаётся как было.
//
//   angles.unwind(name, v)   arcsin(sin 3) = π − 3, arctan(tan 2) = 2 − π
//   angles.expand(name, v)   sin(2·arctan(1/2)) = 4/5, tan(arctan 2 + arctan 3) = −1: формулы сложения
//   angles.whole(v)          arctan 1 + arctan 2 + arctan 3 = π
//   angles.product(v)        cos 20°·cos 40°·cos 80° = 1/8, tan 20°·tan 40°·tan 80° = √3: счёт в поле корней из единицы
(function () {
  const { ast: A, numeric } = Calc.core;
  const X = Calc.engine.exact;
  const E = Calc.engine.evaluate;
  const { Q, Q1 } = X;

  const soft = (f) => { try { return f(); } catch (e) { if (e instanceof X.TooBig || e instanceof X.Unsure || e instanceof X.Undefined) return null; throw e; } };
  const number = (v) => { const r = numeric.estimate(Calc.engine.forms.toAst(v), {}, { angle: X.context.angle }); return r && r.e < 1e-7 ? r.v : NaN; };
  const near = (a, b) => Math.abs(a - b) < 1e-7;
  const turn = (c) => X.scale(E.halfTurn(), c);
  const whole = (x) => (near(x, Math.round(x)) ? Q(BigInt(Math.round(x))) : null);

  function unwind(name, v) {
    const [g] = X.gens(v);
    if (X.isFree(v) || !g || g.kind !== 'f' || !['sin', 'cos', 'tan', 'cot'].includes(g.name)) return null;
    const own = X.genPow(g), s = X.same(v, own) ? 1n : X.same(v, X.neg(own)) ? -1n : 0n, f = name.slice(3);
    if (!s || ['sin', 'cos'].includes(f) !== ['sin', 'cos'].includes(g.name) || ['sec', 'csc'].includes(f)) return null;
    const co = g.name.startsWith('co') !== f.startsWith('co'), w = co ? X.sub(turn(X.HALF), g.args[0]) : g.args[0]; // cos w = sin(π/2 − w)
    const theta = number(X.genPow(X.fnGen(name, v))), half = number(E.halfTurn());
    // значение −sin w это sin(−w), а −cos w это cos(π − w)
    const base = s > 0n ? w : f === 'cos' ? X.sub(E.halfTurn(), w) : X.neg(w);
    const list = f === 'sin' ? [base, X.sub(E.halfTurn(), base)] : f === 'cos' ? [base, X.neg(base)] : [base];
    const step = f === 'sin' || f === 'cos' ? 2n : 1n;
    for (const b of list) {
      const k = whole((theta - number(b)) / (half * Number(step)));
      if (k) return X.add(b, turn(X.qmul(k, Q(step))));
    }
    return null;
  }

  // v = c·π + Σ n·arcf(x) с целыми n → [cos v, sin v]
  function pair(v, limit = 8n) {
    const { c, rest } = E.splitTurn(v), den = X.pconst(rest.d);
    if (!den || X.isFree(v)) return null;
    let [cos, sin] = [E.turned('cos', c), E.turned('sin', c)], total = 0n;
    for (const t of rest.n.values()) {
      const n = X.qdiv(t.c, den);
      if (t.m.length !== 1 || !A.ARC.includes(t.m[0].g.name) || !X.qeq(t.m[0].e, Q1) || n.q !== 1n) return null;
      total += n.p < 0n ? -n.p : n.p;
      if (total > limit) return null;
      const a = X.genPow(t.m[0].g), cs = [E.call('cos', a), E.call('sin', a)];
      if (n.p < 0n) cs[1] = X.neg(cs[1]);
      for (let i = n.p < 0n ? -n.p : n.p; i > 0n; i--) [cos, sin] = [X.sub(X.mul(cos, cs[0]), X.mul(sin, cs[1])), X.add(X.mul(sin, cs[0]), X.mul(cos, cs[1]))];
    }
    return total ? [cos, sin] : null;
  }
  const arcs = (v) => !(X.gens(v).length === 1 && X.same(v, X.genPow(X.gens(v)[0]))) && X.gens(v).some((g) => g.kind === 'f' && A.ARC.includes(g.name));
  function expand(name, v) {
    if (X.isFree(v) || !arcs(v)) return null;
    const p = soft(() => pair(v));
    if (!p) return null;
    const [cos, sin] = p, d = { tan: cos, sec: cos, cot: sin, csc: sin }[name];
    if (d && X.isZero(d)) throw new X.Undefined(name);
    return soft(() => ({ sin: () => sin, cos: () => cos, tan: () => X.div(sin, cos), cot: () => X.div(cos, sin), sec: () => X.inverse(cos), csc: () => X.inverse(sin) }[name]()));
  }
  function wholeTurn(v) {
    if (X.isFree(v) || !arcs(v)) return null;
    const x = (number(v) / number(E.halfTurn())) * 60, c = whole(x);
    if (!c) return null;
    const angle = turn(X.qdiv(c, Q(60n)));
    const p = soft(() => pair(X.sub(v, angle))); // разность близка к нулю, поэтому нулевой синус значит равенство
    return p && X.isZero(p[1]) ? angle : null;
  }

  // ---- Поле корней из единицы: Σ c[j]·ζ^j, ζ = e^(2πi/M) ----

  const MAX_ORDER = 720n;
  const cyclotomic = new Map();
  function divide(a, b) { // деление многочленов с целыми коэффициентами, старший у b равен 1: [частное, остаток]
    a = a.slice();
    const q = [];
    for (let i = a.length - b.length; i >= 0; i--) {
      const k = a[i + b.length - 1];
      q[i] = k;
      if (k) for (let j = 0; j < b.length; j++) a[i + j] -= k * b[j];
    }
    return [q, a.slice(0, b.length - 1)];
  }
  function phi(n) {
    if (!cyclotomic.has(n)) {
      let p = [-1n, ...Array(n - 1).fill(0n), 1n];
      for (let d = 1; d < n; d++) if (n % d === 0) [p] = divide(p, phi(d));
      cyclotomic.set(n, p);
    }
    return cyclotomic.get(n);
  }
  function field(v) { // многочлен от sin и cos углов c·π → элементы поля; null, если есть что-то ещё
    const ROOTS = { 2: Q(1n, 4n), 3: Q(1n, 6n), 5: Q(1n, 5n) }; // √2 = 2cos 45°, √3 = 2cos 30°, √5 = 4cos 36° − 1
    const angle = (g) => { if (g.kind === 'p') return ROOTS[g.p] || null; const s = g.kind === 'f' && ['sin', 'cos'].includes(g.name) ? E.splitTurn(g.args[0]) : null; return s && X.isZero(s.rest) ? s.c : null; };
    const list = X.gens(v);
    if (!list.length || list.some((g) => !angle(g))) return null;
    const M = list.reduce((m, g) => X.lcm(m, 2n * angle(g).q), 4n);
    if (M > MAX_ORDER) return null;
    const n = Number(M), mod = (k) => ((k % n) + n) % n;
    const mul = (a, b) => { const r = Array(n).fill(0n); a.forEach((x, i) => { if (x) b.forEach((y, j) => { if (y) r[(i + j) % n] += x * y; }); }); return r; };
    const twice = (g) => { // 2·cos, 2·sin, 2·√p: целые коэффициенты
      const r = Array(n).fill(0n), c = angle(g), k = Number((c.p * M) / (2n * c.q)), shift = g.name === 'sin' ? n / 4 : 0;
      const times = g.kind === 'p' ? 2n * (g.p === 5n ? 2n : 1n) : 1n;
      r[mod(k - shift)] += times; r[mod(-k + shift)] += times;
      if (g.p === 5n) r[0] -= 2n;
      return r;
    };
    const times = ({ g, e }) => (g.kind === 'p' ? 1n : e.p);
    if ([v.n, v.d].some((P) => [...P.values()].some((t) => t.m.some(({ g, e }) => e.p < 0n || (g.kind === 'p' ? !X.qeq(e, X.HALF) : e.q !== 1n)) || t.m.reduce((s, f) => s + times(f), 0n) > 12n))) return null;
    const poly = (P) => { // P = [целые коэффициенты, общий знаменатель]
      const den = [...P.values()].reduce((s, t) => X.lcm(s, t.c.q * 2n ** t.m.reduce((d, f) => d + times(f), 0n)), 1n), sum = Array(n).fill(0n);
      for (const t of P.values()) {
        let r = Array(n).fill(0n);
        r[0] = (t.c.p * den) / (t.c.q * 2n ** t.m.reduce((d, f) => d + times(f), 0n));
        for (const { g, e } of t.m) for (let i = 0n; i < times({ g, e }); i++) r = mul(r, twice(g));
        r.forEach((x, i) => { sum[i] += x; });
      }
      return { c: sum, den };
    };
    return { n: poly(v.n), d: poly(v.d), mul, zero: (a) => divide(a, phi(n))[1].every((x) => !x) };
  }
  function simple(x) { // дробь со знаменателем до 4096
    let [a, p0, q0, p1, q1] = [x, 0, 1, 1, 0];
    for (let i = 0; i < 20; i++) {
      const b = Math.floor(a);
      [p0, q0, p1, q1] = [p1, q1, b * p1 + p0, b * q1 + q0];
      if (q1 > 4096 || Math.abs(p1) > 1e6) return null;
      if (Math.abs(x - p1 / q1) < 1e-11 * Math.max(1, Math.abs(x))) return Q(BigInt(p1), BigInt(q1));
      a = 1 / (a - b);
    }
    return null;
  }
  function product(v) {
    if (X.isFree(v) || X.gens(v).length > 6 || !X.gens(v).some((g) => g.kind === 'f' && A.TRIG.includes(g.name))) return null;
    return soft(() => {
      const f = (name, u) => X.genPow(X.fnGen(name, u));
      let w = X.mapGens(v, (g) => {
        if (g.kind !== 'f' || !A.TRIG.includes(g.name)) return undefined;
        const [u] = g.args;
        return { tan: () => X.div(f('sin', u), f('cos', u)), cot: () => X.div(f('cos', u), f('sin', u)), sec: () => X.inverse(f('cos', u)), csc: () => X.inverse(f('sin', u)) }[g.name]?.();
      });
      let out = X.UNIT; // √3 из sin 60° выносим за скобки
      for (const [P, s] of [[w.n, 1n], [w.d, -1n]]) for (const { g, e } of X.content(P).m) if (g.kind === 'p') out = X.mul(out, X.genPow(g, X.qmul(e, Q(s))));
      w = X.div(w, out);
      const F = field(w), x = number(w);
      if (!F || !Number.isFinite(x)) return null;
      const equal = (a, b, q) => F.zero(a.c.map((y, i) => y * b.den * q.q - b.c[i] * a.den * q.p)); // a/b = q
      const r = simple(x);
      if (r && equal(F.n, F.d, r)) return X.mul(out, X.rat(r));
      const square = (a) => ({ c: F.mul(a.c, a.c), den: a.den * a.den }), s = simple(x * x);
      if (s && equal(square(F.n), square(F.d), s)) return X.mul(out, X.scale(X.powRat(X.rat(s), X.HALF), Q(x < 0 ? -1n : 1n)));
      return null;
    });
  }

  Calc.engine.angles = { unwind, expand, whole: wholeTurn, product };
})();
