'use strict';
// Независимый вычислитель повышенной точности: там, где double теряет знаки (√(10¹⁴ + 1) − 10⁷, sin 10²², e^(π√163)).
//
//   precise(ast, env, { angle, far })   { v, e } — число double и граница его погрешности;
//                                       undefined — не определено; { v: NaN, e: Infinity } — установить не удалось
//
//   precise.sure(ast, env, options)     numeric.estimate, а где double не хватает — precise
//
// Точного ядра (exact.js) не знает, считает сам: число это отрезок [m − r; m + r] в долях 2^−B на BigInt, и каждое
// действие расширяет отрезок на свою погрешность. Поэтому e — граница, а не прикидка. Не хватило знаков — B растёт.
// far: не останавливаться на «почти нуле», пока число не отделено от нуля (для знака и для очень малых чисел).
//
// Договорённости те же, что у numeric.js: root(−8, 3) = −2, (−8)^(1/3) = −2, 0^0, 1/0, ln 0 не определены.
// Не умеет: производные, интегралы, пределы, i, ∞, числа больше 2^20000.
(function () {
  const A = Calc.core.ast;
  const STEPS = [192, 512, 1500, 4200]; // разрядов после запятой
  const HUGE = 20000; // наибольший показатель e^x и двоичных разрядов числа
  const UNSURE = { v: NaN, e: Infinity };
  class Undefined extends Error {}
  class Unsure extends Error {}

  const abs = (a) => (a < 0n ? -a : a);
  const bits = (a) => abs(a).toString(16).length * 4;

  function field(B0) {
    const B = BigInt(B0), ONE = 1n << B;
    const ball = (m, r = 0n) => { if (bits(m) > B0 + 2 * HUGE) throw new Unsure(); return { m, r }; };
    const sure = (x) => abs(x.m) > x.r; // отделено от нуля
    const isZero = (x) => x.m === 0n && x.r === 0n;
    const ratio = (p, q) => { const m = (p << B) / q; return ball(m, m * q === p << B ? 0n : 1n); };
    const int = (n) => ball(BigInt(n) << B);
    const add = (a, b) => ball(a.m + b.m, a.r + b.r);
    const neg = (a) => ball(-a.m, a.r);
    const sub = (a, b) => add(a, neg(b));
    const mul = (a, b) => {
      const m = a.m * b.m, r = abs(a.m) * b.r + abs(b.m) * a.r + a.r * b.r;
      return ball(m >> B, r === 0n && (m >> B) << B === m ? 0n : (r >> B) + 2n);
    };
    const div = (a, b) => {
      if (isZero(b)) throw new Undefined();
      if (!sure(b)) throw new Unsure();
      const m = (a.m << B) / b.m, low = abs(b.m) - b.r;
      return ball(m, a.r === 0n && b.r === 0n && m * b.m === a.m << B ? 0n : ((a.r << B) + (abs(m) + 1n) * b.r) / low + 2n);
    };
    const positive = (x) => { // строго больше нуля; иначе не определено или неизвестно
      if (x.m > x.r) return x;
      if (x.m + x.r <= 0n) throw new Undefined();
      throw new Unsure();
    };

    // ---- Константы ----
    const memo = new Map();
    const constant = (name, f) => { if (!memo.has(name)) memo.set(name, f()); return memo.get(name); };
    const inverseArc = (n, hyperbolic) => { // arctan(1/n) или artanh(1/n)
      let sum = 0n, t = ONE / n, count = 0n;
      for (let k = 1n, s = 1n; t; k += 2n, s = hyperbolic ? 1n : -s) { sum += (s * t) / k; t /= n * n; count++; }
      return ball(sum, 3n * count + 2n);
    };
    const times = (a, n) => ball(a.m * n, a.r * abs(n));
    const pi = () => constant('pi', () => sub(times(inverseArc(5n), 16n), times(inverseArc(239n), 4n))); // формула Мэчина
    const ln2 = () => constant('ln2', () => times(inverseArc(3n, true), 2n));

    // ---- Элементарные функции. Погрешность аргумента переносится по наибольшей производной на отрезке. ----
    function exp(x) {
      const l = ln2();
      if (abs(x.m) > BigInt(HUGE) << B) { if (x.m < 0n) return ball(0n, 1n); throw new Unsure(); }
      if (x.r > ONE >> 3n) throw new Unsure();
      const k = x.m / l.m, SHIFT = 16n; // eˣ = 2^k·(e^(y/2^16))^(2^16)
      let y = sub(x, times(l, k));
      const wide = field.of(B0 + 48), G = 48n; // запас на 16 возведений в квадрат
      y = { m: (y.m << G) >> SHIFT, r: ((y.r << G) >> SHIFT) + 1n };
      let sum = wide.ONE, t = wide.ONE, n = 1n;
      for (; t; n++) { t = (t * y.m) / (n * wide.ONE); sum += t; }
      let s = { m: sum, r: 2n * n + 2n * y.r };
      for (let i = 0n; i < SHIFT; i++) s = wide.mul(s, s);
      const shift = k - G, m = shift >= 0n ? s.m << shift : s.m >> -shift, r = shift >= 0n ? s.r << shift : s.r >> -shift;
      return ball(m, r + 2n);
    }
    function ln(x) {
      positive(x);
      const k = BigInt(x.m.toString(2).length - 1) - B; // x = 2^k·z, 1 ≤ z < 2
      const G = 16n, wide = B + G, one = 1n << wide, z = wide - (B + k) >= 0n ? x.m << (wide - (B + k)) : x.m >> (B + k - wide);
      // ln z = 2·artanh((z − 1)/(z + 1))
      const q = ((z - one) << wide) / (z + one), q2 = (q * q) >> wide;
      let sum = 0n, t = q, n = 1n;
      for (; t; n += 2n) { sum += t / n; t = (t * q2) >> wide; }
      const own = (x.r << B) / (x.m - x.r) + 1n;
      return add(ball((2n * sum) >> G, ((4n * n) >> G) + 2n + own), times(ln2(), k));
    }
    function waves(x) { // [sin x, cos x]
      if (x.r > ONE) throw new Unsure();
      const h = pi(), quarter = ball(h.m >> 1n, (h.r >> 1n) + 1n);
      const k = (x.m + (quarter.m >> 1n)) / quarter.m, y = sub(x, times(quarter, k)); // остаток около нуля
      if (y.r > ONE >> 4n) throw new Unsure();
      const y2 = (y.m * y.m) >> B;
      let s = 0n, c = 0n, t = ONE, n = 0n;
      for (let i = 0; t; i++) { // t = y^n/n!, слагаемые парами
        c += i % 2 ? -t : t;
        const u = ((t * y.m) >> B) / (n + 1n);
        s += i % 2 ? -u : u;
        t = ((t * y2) >> B) / ((n + 1n) * (n + 2n));
        n += 2n;
      }
      const r = y.r + 4n * n + 4n, S = ball(s, r), C = ball(c, r);
      switch (((k % 4n) + 4n) % 4n) {
        case 0n: return [S, C];
        case 1n: return [C, neg(S)];
        case 2n: return [neg(S), neg(C)];
        default: return [neg(C), S];
      }
    }
    function arctan(x) {
      if (x.m < 0n) return neg(arctan(neg(x)));
      let y = ball(x.m), times2 = 0n;
      const flip = abs(y.m) > ONE;
      if (flip) y = div(int(1), y);
      for (; abs(y.m) > ONE >> 4n; times2++) y = div(y, add(int(1), sqrt(add(int(1), mul(y, y))))); // половина угла
      const y2 = (y.m * y.m) >> B;
      let sum = 0n, t = y.m, n = 1n;
      for (let s = 1n; t; n += 2n, s = -s) { sum += (s * t) / n; t = (t * y2) >> B; }
      let a = times(ball(sum, y.r + 2n * n + 2n), 1n << times2);
      if (flip) { const h = pi(); a = sub(ball(h.m >> 1n, (h.r >> 1n) + 1n), a); }
      return ball(a.m, a.r + x.r);
    }
    function natural(x, n) { // ⁿ√x, x ≥ 0, целый n ≥ 1
      if (n === 1n) return x;
      if (isZero(x)) return x;
      if (x.m + x.r < 0n) throw new Undefined();
      if (!sure(x)) throw new Unsure();
      const y = x.m << (B * (n - 1n));
      let r = 1n << (BigInt(bits(y)) / n + 1n);
      for (;;) { const t = ((n - 1n) * r + y / r ** (n - 1n)) / n; if (t >= r) break; r = t; }
      const exact = r ** n === y;
      return ball(r, x.r === 0n ? (exact ? 0n : 1n) : ((r + 1n) * x.r) / (x.m - x.r) + 2n);
    }
    const sqrt = (x) => natural(x, 2n);
    function rootOf(x, n) { // целый n, нечётный берётся и от отрицательных
      if (n === 0n) throw new Undefined();
      if (n < 0n) return div(int(1), rootOf(x, -n));
      if (n > 400n) throw new Unsure();
      if (n % 2n && x.m < 0n) return neg(natural(neg(x), n));
      return natural(x, n);
    }
    function whole(x, n) { // целая степень
      if (n <= 0n && isZero(x)) throw new Undefined();
      if (n === 0n && !sure(x)) throw new Unsure();
      if (n < 0n) return div(int(1), whole(x, -n));
      if (n > 1n << 20n) throw new Unsure();
      let r = int(1), b = x;
      for (let k = n; k > 0n; k >>= 1n) { if (k & 1n) r = mul(r, b); if (k > 1n) b = mul(b, b); }
      return r;
    }
    function power(x, n) {
      if (isZero(x)) { if (n.m - n.r > 0n) return x; if (n.m + n.r <= 0n) throw new Undefined(); throw new Unsure(); }
      return exp(mul(n, ln(positive(x))));
    }
    const one = int(1), minus = int(-1);
    const compare = (a, b) => { const d = sub(a, b); if (isZero(d)) return 0; if (!sure(d)) throw new Unsure(); return d.m < 0n ? -1 : 1; };
    const within = (x) => { if (compare(x, one) > 0 || compare(x, minus) < 0) throw new Undefined(); return x; }; // −1 ≤ x ≤ 1
    const half = (x) => ball(x.m >> 1n, (x.r >> 1n) + 1n);
    const quarterTurn = () => half(pi());
    const F = {
      sin: (x) => waves(x)[0], cos: (x) => waves(x)[1],
      tan: (x) => { const [s, c] = waves(x); return div(s, c); }, cot: (x) => { const [s, c] = waves(x); return div(c, s); },
      sec: (x) => div(one, waves(x)[1]), csc: (x) => div(one, waves(x)[0]),
      arcsin: (x) => { within(x); const d = sub(one, mul(x, x)); return isZero(d) ? (x.m > 0n ? quarterTurn() : neg(quarterTurn())) : arctan(div(x, sqrt(d))); },
      arccos: (x) => sub(quarterTurn(), F.arcsin(x)),
      arctan, arccot: (x) => sub(quarterTurn(), arctan(x)),
      arcsec: (x) => F.arccos(div(one, x)), arccsc: (x) => F.arcsin(div(one, x)),
      sinh: (x) => half(sub(exp(x), exp(neg(x)))), cosh: (x) => half(add(exp(x), exp(neg(x)))),
      tanh: (x) => div(F.sinh(x), F.cosh(x)), coth: (x) => { if (isZero(x)) throw new Undefined(); return div(F.cosh(x), F.sinh(x)); },
      sech: (x) => div(one, F.cosh(x)), csch: (x) => { if (isZero(x)) throw new Undefined(); return div(one, F.sinh(x)); },
      arsinh: (x) => (x.m < 0n ? neg(F.arsinh(neg(x))) : ln(add(x, sqrt(add(mul(x, x), one))))),
      arcosh: (x) => { if (compare(x, one) < 0) throw new Undefined(); return ln(add(x, sqrt(sub(mul(x, x), one)))); },
      artanh: (x) => half(ln(div(add(one, x), positive(sub(one, x))))),
      arcoth: (x) => F.artanh(div(one, x)), arsech: (x) => F.arcosh(div(one, positive(x))), arcsch: (x) => F.arsinh(div(one, x)),
      ln, exp,
      sign: (x) => (isZero(x) ? x : sure(x) ? (x.m < 0n ? minus : one) : (() => { throw new Unsure(); })()),
    };

    function value(a, env) {
      const go = (x) => value(x, env);
      switch (a.t) {
        case 'num': { const r = A.rational(a); return ratio(r.p, r.q); }
        case 'const': if (a.name === 'pi') return pi(); if (a.name === 'e') return constant('e', () => exp(one)); throw new Unsure();
        case 'sym': { const v = env[A.key(a)]; if (typeof v !== 'number') throw new Undefined(); if (!Number.isFinite(v)) throw new Unsure(); return fromDouble(v); }
        case 'add': return a.args.map(go).reduce(add);
        case 'mul': return a.args.map(go).reduce(mul);
        case 'neg': return neg(go(a.x));
        case 'abs': { const x = go(a.x); return ball(abs(x.m), x.r); }
        case 'pct': return div(go(a.x), int(100));
        case 'div': return div(go(a.a), go(a.b));
        case 'mixed': return go(A.add(a.n, A.div(a.a, a.b)));
        case 'deg': return go(A.div(A.mul(A.degrees(a), A.constant('pi')), 180));
        case 'fact': {
          const x = go(a.x), n = x.m >> B;
          if (x.r) throw new Unsure();
          if (n << B !== x.m || n < 0n) throw new Undefined();
          if (n > 1500n) throw new Unsure();
          let r = 1n;
          for (let k = 2n; k <= n; k++) r *= k;
          return int(r);
        }
        case 'root': {
          const n = A.rational(a.n), x = go(a.x);
          if (n && n.q === 1n) return rootOf(x, n.p);
          return power(x, div(one, go(a.n)));
        }
        case 'pow': {
          const n = A.rational(a.n), x = go(a.x);
          if (!n) return power(x, go(a.n));
          if (n.q === 1n) return abs(n.p) > 1n << 20n && x.m > x.r ? power(x, ratio(n.p, 1n)) : whole(x, n.p); // (1 + 10⁻¹⁵)^(10¹⁵)
          if (n.p < 0n && isZero(x)) throw new Undefined();
          return n.q < 400n && abs(n.p) < 5000n ? whole(rootOf(x, n.q), n.p) : power(x, ratio(n.p, n.q));
        }
        case 'log': { const b = ln(go(a.base)), x = ln(go(a.x)); return div(x, b); }
        case 'fn': return F[a.name](go(a.x));
        default: throw new Unsure();
      }
    }
    function fromDouble(v) { // double это точная двоичная дробь
      let k = 0;
      while (!Number.isInteger(v)) { v *= 2; k++; }
      const m = BigInt(v) << B, r = m >> BigInt(k);
      return ball(r, r << BigInt(k) === m ? 0n : 1n);
    }
    const toDouble = (m) => { // m·2^−B
      const drop = Math.max(0, bits(m) - 64);
      return (Number(m >> BigInt(drop)) * 2 ** Math.max(-1000, drop - B0)) * 2 ** Math.min(0, drop - B0 + 1000);
    };
    return { ONE, mul, value, toDouble, sure };
  }
  const made = new Map();
  field.of = (B) => { if (!made.has(B)) made.set(B, field(B)); return made.get(B); };

  function precise(ast, env = {}, options = {}) {
    const a = options.angle === 'deg' ? A.toRadians(ast) : ast;
    for (const B of STEPS) {
      const f = field.of(B);
      try {
        const x = f.value(a, env);
        if (!x.r || (x.r << 60n) < abs(x.m) || (!options.far && x.r < f.ONE >> 160n)) {
          const v = f.toDouble(x.m);
          return { v, e: 2 * f.toDouble(x.r) + (x.r || !Number.isSafeInteger(v) ? Number.EPSILON * Math.abs(v) : 0) };
        }
      } catch (e) {
        if (e instanceof Undefined) return undefined;
        if (!(e instanceof Unsure || e instanceof RangeError)) throw e;
      }
    }
    return UNSURE;
  }

  // Обычная оценка numeric, а если она слишком груба — повышенная точность
  precise.sure = (ast, env = {}, options = {}) => {
    const r = Calc.core.numeric.estimate(ast, env, options);
    if (!r || r.e <= 1e-9 * Math.abs(r.v) || r.v === Infinity || r.v === -Infinity) return r;
    const p = precise(ast, env, options);
    return p && Number.isNaN(p.v) ? r : p;
  };

  Calc.core.precise = precise;
})();
