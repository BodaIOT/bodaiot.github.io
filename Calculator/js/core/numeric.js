'use strict';
// Независимый вычислитель: AST + значения переменных → число. nerdamer не использует, им проверяются его ответы.
//
//   numeric.value(ast, env, options)    число или undefined (не определено, вне ОДЗ, нет значения переменной)
//   numeric.compile(ast, options)       → f(env): то же самое, но быстрее при многих вызовах
//   numeric.holds(ast, env, options)    верно ли уравнение, неравенство или вся система (true/false)
//   numeric.estimate(ast, env, options) { v, e }: значение и оценка его погрешности; undefined — не определено;
//                                       { v: NaN, e: Infinity } — точности double не хватает (знаменатель неотличим от 0)
//   numeric.derivative(ast, key)        AST производной без упрощения или null (для проверок)
//   numeric.integral(f, a, b)           квадратура функции JS; undefined, если расходится или не сошлась
//
// env: { x: 2, x_1: 0.5 }, ключи как в ast.key; в комплексном режиме значением может быть { re, im }.
// options.angle: 'rad' (по умолчанию) или 'deg'.
// options.complex: true — ответ всегда { re, im }, главные значения.
//
// Договорённости:
//   - действительное поле: root(-8, 3) = -2, (-8)^(1/3) = -2 (показатель — точная дробь с нечётным
//     знаменателем), sqrt(-4) не определён. В комплексном режиме root(-8, 3) тоже -2,
//     а (-8)^(1/3) — главное значение 1 + i√3, как в ответах nerdamer;
//   - 0^0, 1/0, ln 0, tan(π/2), факториал не от целого n ≥ 0 — undefined;
//   - переполнение и ∞ дают ±Infinity, ∞ − ∞ и 0·∞ — undefined;
//   - погрешность округления вокруг нуля срезается: sin(π) = 0, 0.1+0.2-0.3 = 0, поэтому 1/sin(π) не определено;
//   - arccot в (0; π), arcsec x = arccos(1/x), arccsc x = arcsin(1/x);
//   - diff считается символьно (порядок до 10), определённый int — квадратурой
//     (точность обычно 1e-10, у интегралов с особенностью до 1e-6); неопределённый int и lim — undefined.
(function () {
  const A = Calc.core.ast;
  const EPS = Number.EPSILON;
  const { PI } = Math;

  // ---- Действительные функции. NaN означает «не определено». ----

  const snap = (value, scale) => (Math.abs(value) <= 4 * EPS * scale ? 0 : value);
  const divide = (a, b) => (b === 0 ? NaN : a / b);
  const sin = (x) => snap(Math.sin(x), Math.abs(x));
  const cos = (x) => snap(Math.cos(x), Math.abs(x));
  const unit = (x) => (Math.abs(x) > 1 && Math.abs(x) <= 1 + 4 * EPS ? Math.sign(x) : x);
  const REAL = {
    sin, cos,
    tan: (x) => (cos(x) === 0 ? NaN : sin(x) === 0 ? 0 : Math.tan(x)),
    cot: (x) => divide(cos(x), sin(x)),
    sec: (x) => divide(1, cos(x)),
    csc: (x) => divide(1, sin(x)),
    arcsin: (x) => Math.asin(unit(x)),
    arccos: (x) => Math.acos(unit(x)),
    arctan: Math.atan,
    arccot: (x) => Math.atan2(1, x),
    arcsec: (x) => Math.acos(unit(divide(1, x))),
    arccsc: (x) => Math.asin(unit(divide(1, x))),
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
    coth: (x) => divide(1, Math.tanh(x)),
    sech: (x) => 1 / Math.cosh(x),
    csch: (x) => divide(1, Math.sinh(x)),
    arsinh: Math.asinh, arcosh: Math.acosh,
    artanh: (x) => (Math.abs(x) === 1 ? NaN : Math.atanh(x)),
    arcoth: (x) => (Math.abs(x) <= 1 ? NaN : Math.atanh(1 / x)),
    arsech: (x) => Math.acosh(divide(1, x)),
    arcsch: (x) => Math.asinh(divide(1, x)),
    ln: (x) => (x > 0 ? Math.log(x) : NaN),
    exp: Math.exp,
    sign: Math.sign,
  };

  function sum(values) {
    let s = 0, scale = 0;
    for (const v of values) { s += v; scale = Math.max(scale, Math.abs(v)); }
    return Number.isFinite(scale) ? snap(s, scale) : s;
  }
  function factorial(x) {
    const n = Math.round(x);
    if (!(n >= 0) || Math.abs(x - n) > 1e-12 * Math.max(1, n)) return NaN;
    if (n > 170) return Infinity;
    let r = 1;
    for (let k = 2; k <= n; k++) r *= k;
    return r;
  }
  function logarithm(b, x) {
    if (!(b > 0) || b === 1 || !(x > 0)) return NaN;
    if (b === 10) return Math.log10(x);
    if (b === 2) return Math.log2(x);
    const r = Math.log(x) / Math.log(b), n = Math.round(r);
    return n !== r && Math.abs(r - n) < 1e-9 && b ** n === x ? n : r;
  }
  // Корень степени n. Целый нечётный n определён и для отрицательных x.
  function nthRoot(x, n) {
    if (Number.isNaN(x) || Number.isNaN(n) || n === 0) return NaN;
    if (n < 0) return divide(1, nthRoot(x, -n));
    if (x < 0) return n % 2 === 1 ? -nthRoot(-x, n) : NaN;
    if (n === 2) return Math.sqrt(x);
    if (n === 3) return Math.cbrt(x);
    const r = x ** (1 / n), near = Math.round(r);
    return near !== r && near ** n === x ? near : r;
  }
  function power(x, n) {
    if (Number.isNaN(x) || Number.isNaN(n)) return NaN;
    if (x === 0 && n <= 0) return NaN;
    return x ** n; // отрицательное основание и дробный показатель → NaN
  }

  // ---- Компиляция в действительную функцию env → число ----

  // Производные высокого порядка — граф с общими узлами. Пока shared задан, такой узел компилируется один раз,
  // а его значение запоминается до смены stamp, то есть до следующего вычисления.
  let shared = null;
  let stamp = 0;
  function real(a) {
    if (!shared || A.children(a).length === 0) return realNode(a);
    const memo = shared;
    if (!memo.has(a)) {
      const f = realNode(a);
      let at = -1, v;
      memo.set(a, (env) => { if (at !== stamp) { v = f(env); at = stamp; } return v; });
    }
    return memo.get(a);
  }
  function realAlone(a, memo) {
    const outer = shared;
    shared = memo;
    try { return real(a); } finally { shared = outer; }
  }

  function realNode(a) {
    switch (a.t) {
      case 'num': { const v = Number(a.v); return () => v; }
      case 'const': { const v = { pi: PI, e: Math.E, inf: Infinity, i: NaN }[a.name]; return () => v; }
      case 'sym': { const k = A.key(a); return (env) => (typeof env[k] === 'number' ? env[k] : NaN); }
      case 'add': { const f = a.args.map(real); return (env) => sum(f.map((g) => g(env))); }
      case 'mul': { const f = a.args.map(real); return (env) => f.reduce((p, g) => p * g(env), 1); }
      case 'neg': { const f = real(a.x); return (env) => -f(env); }
      case 'abs': { const f = real(a.x); return (env) => Math.abs(f(env)); }
      case 'pct': { const f = real(a.x); return (env) => f(env) / 100; }
      case 'fact': { const f = real(a.x); return (env) => factorial(f(env)); }
      case 'div': { const f = real(a.a), g = real(a.b); return (env) => divide(f(env), g(env)); }
      case 'mixed': return real(A.add(a.n, A.div(a.a, a.b)));
      case 'deg': return real(degrees(a));
      case 'root': { const f = real(a.x), g = real(a.n); return (env) => nthRoot(f(env), g(env)); }
      case 'log': { const f = real(a.base), g = real(a.x); return (env) => logarithm(f(env), g(env)); }
      case 'fn': { const f = real(a.x), g = REAL[a.name]; return (env) => g(f(env)); }
      case 'pow': return realPower(a);
      case 'diff': {
        const d = expandDiff(a);
        if (!d) return () => NaN;
        const g = realAlone(d, new Map());
        // Производная есть только там, где есть сама функция. Значения первообразной у нас нет, её не проверяем.
        const f = A.some(a.x, (n) => n.t === 'int' && n.lo === undefined) ? () => 0 : realAlone(a.x, null);
        return (env) => { stamp++; return Number.isNaN(f(env)) ? NaN : g(env); };
      }
      case 'int': return realIntegral(a);
      case 'lim': case 'rel': case 'system': return () => NaN;
      default: throw new TypeError('Неизвестный узел ' + a.t);
    }
  }
  const degrees = (a) => A.div(A.mul(A.degrees(a), A.constant('pi')), 180); // только для режима rad, см. ast.toRadians

  function realPower(a) {
    const f = real(a.x);
    const r = A.rational(a.n);
    if (r && r.q !== 1n && r.q % 2n === 1n) {
      const n = Number(a.n.t === 'num' ? a.n.v : 0) || Number(r.p) / Number(r.q);
      const odd = r.p % 2n !== 0n, q = Number(r.q), p = Number(r.p);
      return (env) => {
        const x = f(env), m = Math.abs(x);
        const y = p === 1 ? nthRoot(m, q) : power(m, n);
        return x < 0 && odd ? -y : y;
      };
    }
    if (r) { const n = Number(r.p) / Number(r.q); return n === 0.5 ? (env) => Math.sqrt(f(env)) : (env) => power(f(env), n); }
    const g = real(a.n);
    // Постоянный показатель, целый с точностью до округления: (-2)^(log(8)/log(2))
    const fixed = A.freeVars(a.n).length === 0;
    return (env) => {
      const x = f(env);
      let n = g(env);
      if (fixed && x < 0 && Math.abs(n - Math.round(n)) <= 1e-12 * Math.abs(n)) n = Math.round(n);
      return power(x, n);
    };
  }

  function realIntegral(a) {
    if (a.lo === undefined) return () => NaN;
    const f = realAlone(a.x, null), lo = real(a.lo), hi = real(a.hi), k = A.key(a.v);
    return (env) => {
      const inner = { ...env };
      const r = integral((x) => { inner[k] = x; return f(inner); }, lo(env), hi(env));
      return r === undefined ? NaN : r;
    };
  }

  // ---- Комплексные значения { re, im }. Не определено: NaN в re. ----

  const C = (re, im = 0) => ({ re, im: im === 0 ? 0 : im }); // −0 в мнимой части сбивает ветвь корня и логарифма
  const BAD = C(NaN);
  const I = C(0, 1), ONE = C(1);
  const bad = (z) => Number.isNaN(z.re) || Number.isNaN(z.im);
  const cadd = (...z) => {
    const scale = Math.max(...z.map((v) => Math.max(Math.abs(v.re), Math.abs(v.im))));
    const re = z.reduce((s, v) => s + v.re, 0), im = z.reduce((s, v) => s + v.im, 0);
    return Number.isFinite(scale) ? C(snap(re, scale), snap(im, scale)) : C(re, im);
  };
  const cneg = (z) => C(-z.re, -z.im);
  const csub = (a, b) => cadd(a, cneg(b));
  const cmul = (a, b) => (a.im === 0 && b.im === 0 ? C(a.re * b.re) : C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re));
  function cdiv(a, b) {
    if (b.im === 0) return b.re === 0 ? BAD : C(a.re / b.re, a.im / b.re);
    const m = b.re * b.re + b.im * b.im;
    return C((a.re * b.re + a.im * b.im) / m, (a.im * b.re - a.re * b.im) / m);
  }
  const cexp = (z) => { const m = Math.exp(z.re); return z.im === 0 ? C(m) : C(m * cos(z.im), m * sin(z.im)); };
  const cln = (z) => (z.re === 0 && z.im === 0 ? BAD : C(Math.log(Math.hypot(z.re, z.im)), Math.atan2(z.im, z.re)));
  function csqrt(z) {
    if (z.im === 0) return z.re < 0 ? C(0, Math.sqrt(-z.re)) : C(Math.sqrt(z.re));
    const m = Math.hypot(z.re, z.im);
    return C(Math.sqrt((m + z.re) / 2), Math.sign(z.im) * Math.sqrt((m - z.re) / 2));
  }
  function cpow(x, n) {
    if (bad(x) || bad(n)) return BAD;
    if (x.re === 0 && x.im === 0) return n.re > 0 ? C(0) : BAD;
    if (n.im === 0 && Number.isInteger(n.re) && Math.abs(n.re) <= 1024) {
      let r = ONE, b = x;
      for (let k = Math.abs(n.re); k > 0; k = Math.floor(k / 2)) { if (k % 2) r = cmul(r, b); b = cmul(b, b); }
      return n.re < 0 ? cdiv(ONE, r) : r;
    }
    if (n.im === 0 && x.im === 0 && x.re > 0) return C(x.re ** n.re);
    if (n.im === 0 && n.re === 0.5) return csqrt(x);
    return cexp(cmul(n, cln(x)));
  }
  const half = (z) => C(z.re / 2, z.im / 2);
  const timesI = (z) => C(-z.im, z.re);
  const inverse = (f) => (z) => f(cdiv(ONE, z));
  const reciprocal = (f) => (z) => cdiv(ONE, f(z));
  const COMPLEX = {
    sin: (z) => C(sin(z.re) * Math.cosh(z.im), cos(z.re) * Math.sinh(z.im)),
    cos: (z) => C(cos(z.re) * Math.cosh(z.im), -sin(z.re) * Math.sinh(z.im)),
    tan: (z) => cdiv(COMPLEX.sin(z), COMPLEX.cos(z)),
    cot: (z) => cdiv(COMPLEX.cos(z), COMPLEX.sin(z)),
    arcsin: (z) => cneg(timesI(cln(cadd(timesI(z), csqrt(csub(ONE, cmul(z, z))))))),
    arccos: (z) => csub(C(PI / 2), COMPLEX.arcsin(z)),
    arctan: (z) => half(timesI(csub(cln(csub(ONE, timesI(z))), cln(cadd(ONE, timesI(z)))))),
    arccot: (z) => csub(C(PI / 2), COMPLEX.arctan(z)),
    sinh: (z) => C(Math.sinh(z.re) * cos(z.im), Math.cosh(z.re) * sin(z.im)),
    cosh: (z) => C(Math.cosh(z.re) * cos(z.im), Math.sinh(z.re) * sin(z.im)),
    tanh: (z) => cdiv(COMPLEX.sinh(z), COMPLEX.cosh(z)),
    coth: (z) => cdiv(COMPLEX.cosh(z), COMPLEX.sinh(z)),
    arsinh: (z) => cln(cadd(z, csqrt(cadd(cmul(z, z), ONE)))),
    arcosh: (z) => cln(cadd(z, cmul(csqrt(cadd(z, ONE)), csqrt(csub(z, ONE))))),
    artanh: (z) => half(csub(cln(cadd(ONE, z)), cln(csub(ONE, z)))),
    ln: cln,
    exp: cexp,
    sign: () => BAD, // только для действительных
  };
  Object.assign(COMPLEX, {
    sec: reciprocal(COMPLEX.cos), csc: reciprocal(COMPLEX.sin),
    arcsec: inverse(COMPLEX.arccos), arccsc: inverse(COMPLEX.arcsin),
    sech: reciprocal(COMPLEX.cosh), csch: reciprocal(COMPLEX.sinh),
    arcoth: inverse(COMPLEX.artanh), arsech: inverse(COMPLEX.arcosh), arcsch: inverse(COMPLEX.arsinh),
  });
  function capply(name, z) {
    if (bad(z)) return BAD;
    if (z.im === 0) { const r = REAL[name](z.re); if (!Number.isNaN(r)) return C(r); }
    return COMPLEX[name](z);
  }

  function complex(a, env) {
    const go = (x) => complex(x, env);
    const onlyReal = (z, f) => (z.im === 0 ? C(f(z.re)) : BAD);
    switch (a.t) {
      case 'num': return C(Number(a.v));
      case 'const': return a.name === 'i' ? I : C({ pi: PI, e: Math.E, inf: Infinity }[a.name]);
      case 'sym': {
        const v = env[A.key(a)];
        return typeof v === 'number' ? C(v) : v && typeof v === 'object' ? C(v.re, v.im) : BAD;
      }
      case 'add': return cadd(...a.args.map(go));
      case 'mul': return a.args.map(go).reduce(cmul);
      case 'neg': return cneg(go(a.x));
      case 'abs': { const z = go(a.x); return C(Math.hypot(z.re, z.im)); }
      case 'pct': return cdiv(go(a.x), C(100));
      case 'fact': return onlyReal(go(a.x), factorial);
      case 'div': return cdiv(go(a.a), go(a.b));
      case 'mixed': return go(A.add(a.n, A.div(a.a, a.b)));
      case 'deg': return go(degrees(a));
      case 'root': {
        const x = go(a.x), n = go(a.n);
        if (x.im === 0 && n.im === 0) { const r = nthRoot(x.re, n.re); if (!Number.isNaN(r)) return C(r); }
        return n.re === 2 && n.im === 0 ? csqrt(x) : cpow(x, cdiv(ONE, n));
      }
      case 'log': {
        const b = go(a.base), x = go(a.x);
        if (b.im === 0 && x.im === 0) { const r = logarithm(b.re, x.re); if (!Number.isNaN(r)) return C(r); }
        return cdiv(cln(x), cln(b));
      }
      case 'fn': return capply(a.name, go(a.x));
      case 'pow': return cpow(go(a.x), go(a.n));
      case 'diff': case 'int': return C(real(a)(env)); // только действительные
      case 'lim': case 'rel': case 'system': return BAD;
      default: throw new TypeError('Неизвестный узел ' + a.t);
    }
  }

  // ---- Производная: правила дифференцирования, упрощаются только нули и единицы ----

  const ZERO = A.num(0), UNIT = A.num(1);
  const isZero = (a) => a.t === 'num' && Number(a.v) === 0;
  const isOne = (a) => a.t === 'num' && Number(a.v) === 1;
  const plus = (...x) => A.add(...x.filter((v) => !isZero(v)));
  const times = (...x) => (x.some(isZero) ? ZERO : A.mul(...x.filter((v) => !isOne(v))));
  const minus = (x) => (isZero(x) ? ZERO : A.neg(x));
  const over = (x, y) => (isZero(x) ? ZERO : A.div(x, y));
  const f1 = (name, u) => A.fn(name, u);
  const sq = (u) => A.pow(u, 2);
  const DERIVATIVES = {
    sin: (u) => f1('cos', u),
    cos: (u) => A.neg(f1('sin', u)),
    tan: (u) => sq(f1('sec', u)),
    cot: (u) => A.neg(sq(f1('csc', u))),
    sec: (u) => A.mul(f1('sec', u), f1('tan', u)),
    csc: (u) => A.neg(A.mul(f1('csc', u), f1('cot', u))),
    arcsin: (u) => A.div(1, A.sqrt(A.sub(1, sq(u)))),
    arccos: (u) => A.neg(DERIVATIVES.arcsin(u)),
    arctan: (u) => A.div(1, A.add(1, sq(u))),
    arccot: (u) => A.neg(DERIVATIVES.arctan(u)),
    arcsec: (u) => A.div(1, A.mul(A.abs(u), A.sqrt(A.sub(sq(u), 1)))),
    arccsc: (u) => A.neg(DERIVATIVES.arcsec(u)),
    sinh: (u) => f1('cosh', u),
    cosh: (u) => f1('sinh', u),
    tanh: (u) => sq(f1('sech', u)),
    coth: (u) => A.neg(sq(f1('csch', u))),
    sech: (u) => A.neg(A.mul(f1('sech', u), f1('tanh', u))),
    csch: (u) => A.neg(A.mul(f1('csch', u), f1('coth', u))),
    arsinh: (u) => A.div(1, A.sqrt(A.add(sq(u), 1))),
    arcosh: (u) => A.div(1, A.sqrt(A.sub(sq(u), 1))),
    artanh: (u) => A.div(1, A.sub(1, sq(u))),
    arcoth: (u) => A.div(1, A.sub(1, sq(u))),
    arsech: (u) => A.neg(A.div(1, A.mul(u, A.sqrt(A.sub(1, sq(u)))))),
    arcsch: (u) => A.neg(A.div(1, A.mul(A.abs(u), A.sqrt(A.add(1, sq(u)))))),
    ln: (u) => A.div(1, u),
    exp: (u) => f1('exp', u),
    sign: (u) => A.div(0, u), // 0 всюду, кроме разрыва в нуле
  };

  class Unsupported extends Error {}
  function dependsOn(a, k, seen) {
    if (a.t === 'int' || a.t === 'lim') return A.freeVars(a).includes(k);
    if (a.t === 'sym') return A.key(a) === k;
    if (!seen.has(a)) seen.set(a, A.children(a).some((c) => dependsOn(c, k, seen)));
    return seen.get(a);
  }
  function derive(a, k, memo) {
    if (!memo.done.has(a)) memo.done.set(a, deriveNode(a, k, memo));
    return memo.done.get(a);
  }
  function deriveNode(a, k, memo) {
    const d = (x) => derive(x, k, memo);
    const constant = (x) => !dependsOn(x, k, memo.depends);
    if (a.t === 'sym') return A.key(a) === k ? UNIT : ZERO;
    if (constant(a)) return ZERO;
    switch (a.t) {
      case 'add': return plus(...a.args.map(d));
      case 'neg': return minus(d(a.x));
      case 'pct': return over(d(a.x), A.num(100));
      case 'mul': return plus(...a.args.map((x, i) => times(d(x), ...a.args.filter((_, j) => j !== i))));
      case 'div': {
        const u = d(a.a), v = d(a.b);
        return plus(over(u, a.b), minus(over(times(a.a, v), sq(a.b))));
      }
      case 'abs': return times(A.div(a.x, A.abs(a.x)), d(a.x));
      case 'fn': return times(DERIVATIVES[a.name](a.x), d(a.x));
      case 'log': return d(A.div(f1('ln', a.x), f1('ln', a.base)));
      case 'mixed': return d(A.add(a.n, A.div(a.a, a.b)));
      case 'deg': return d(degrees(a));
      case 'root':
        if (!constant(a.n)) return d(A.pow(a.x, A.div(1, a.n)));
        return over(times(a, d(a.x)), A.mul(a.n, a.x));
      case 'pow': {
        const { x, n } = a, dx = d(x);
        if (constant(n)) {
          const r = A.rational(n);
          if (r && r.p === 0n) return ZERO;
          if (r && r.p === r.q) return dx;
          return times(n, A.pow(x, r ? ratioNode(r.p - r.q, r.q) : A.sub(n, 1)), dx);
        }
        return times(a, plus(times(d(n), f1('ln', x)), over(times(n, dx), x)));
      }
      case 'diff': { const inner = expandDiff(a); if (inner) return d(inner); break; }
      case 'int': { // d/dx ∫ₐˣ f(t) dt = f(x)
        if (a.lo === undefined) { if (A.key(a.v) === k) return a.x; break; }
        const v = A.key(a.v), binds = (n) => ['int', 'lim', 'diff'].includes(n.t);
        if (A.some(a.x, binds) || (v !== k && A.freeVars(a.x).includes(k))) break;
        const at = (e) => { const de = d(e), put = (n) => (n.t === 'sym' && A.key(n) === v ? e : A.children(n).length ? A.map(n, put) : n); return de === ZERO ? ZERO : times(put(a.x), de); };
        return plus(at(a.hi), minus(at(a.lo)));
      }
      default:
    }
    throw new Unsupported(a.t);
  }
  function ratioNode(p, q) {
    const m = A.num(p < 0n ? -p : p);
    const r = q === 1n ? m : A.div(m, A.num(q));
    return p < 0n ? A.neg(r) : r;
  }
  function derivative(a, k, memo = { done: new Map(), depends: new Map() }) {
    try { return derive(a, k, memo); } catch (e) { if (e instanceof Unsupported) return null; throw e; }
  }

  const MAX_ORDER = 10;
  function expandDiff(a) {
    const r = A.rational(a.n);
    if (!r || r.q !== 1n || r.p < 0n || r.p > MAX_ORDER) return null;
    const memo = { done: new Map(), depends: new Map() };
    let f = a.x;
    for (let i = 0n; f && i < r.p; i++) f = derivative(f, A.key(a.v), memo);
    return f;
  }

  // ---- Определённый интеграл: tanh-sinh, при несходимости отрезок делится пополам ----

  const LEVELS = 6, T_MAX = 6.1, MAX_DEPTH = 50, MAX_CALLS = 300000;

  // Одна попытка на [a; b]; { value, size } либо { value, size, failed: true }. size — оценка интеграла от |f|.
  // Точки ближе closest к краю не берём; tolerance — достаточная абсолютная точность.
  function tanhSinh(f, a, b, closest, tolerance) {
    const mid = a / 2 + b / 2, h = b / 2 - a / 2;
    if (h < 1000 * EPS * Math.abs(mid)) return { value: NaN, size: Infinity, failed: true }; // точек внутри почти нет
    let total = 0, magnitude = 0, previous = NaN;
    const edges = [0, 0]; // величина последнего слагаемого у каждого конца: у расходящихся она не мала
    const term = (t) => {
      const u = (PI / 2) * Math.sinh(t);
      const d = (2 * h) / (1 + Math.exp(2 * Math.abs(u))); // расстояние до ближнего конца без потери точности
      const x = t === 0 ? mid : t < 0 ? a + d : b - d;
      if (d <= 16 * EPS * Math.abs(x) || d < closest) return; // вплотную к краю x уже округлён
      const w = (h * (PI / 2) * Math.cosh(t)) / Math.cosh(u) ** 2;
      const y = f(x) * w;
      total += y;
      magnitude += Math.abs(y);
      const side = t < 0 ? 0 : 1;
      if (!edges[side].t || Math.abs(t) > edges[side].t) edges[side] = { t: Math.abs(t), y: Math.abs(y) };
    };
    for (let level = 0; level <= LEVELS; level++) {
      const step = 2 ** -level;
      for (let n = level ? 1 : 0; n * step <= T_MAX; n += level ? 2 : 1) { term(n * step); if (n) term(-n * step); }
      const value = total * step, all = magnitude * step;
      if (!Number.isFinite(value)) return { value: NaN, size: Infinity, failed: true };
      if (level > 2 && Math.abs(value - previous) <= Math.max(1e-11 * all, tolerance)) {
        const bounded = edges.every((e) => !e.t || e.y <= Math.max(1e-6 * all, 1e3 * tolerance));
        return { value, size: all, failed: !bounded };
      }
      const before = previous;
      previous = value;
      if (level === LEVELS) { // край вида 1/√(x−1): точнее не выйдет, x рядом с 1 округляется
        const edge = Math.max(edges[0].y || 0, edges[1].y || 0);
        const settled = Math.abs(value - before) <= 1e-6 * all && edge > 1e-12 * all && edge <= 1e-5 * all;
        return { value, size: all, failed: !settled };
      }
    }
    return undefined;
  }

  function integral(f, a, b, closest = 0) {
    if (Number.isNaN(a) || Number.isNaN(b)) return undefined;
    if (a === b) return Number.isFinite(a) ? 0 : undefined;
    if (a > b) { const r = integral(f, b, a); return r === undefined ? undefined : -r; }
    if (a === -Infinity && b === Infinity) {
      const l = integral(f, a, 0), r = integral(f, 0, b);
      return l === undefined || r === undefined ? undefined : l + r;
    }
    if (a === -Infinity) return integral((x) => f(-x), -b, Infinity);
    if (b === Infinity) { // [a; a+1] и x = a + 1/t для остального
      if (Math.abs(f(1e40)) * 1e40 > 1e3 * Math.abs(f(1e20)) * 1e20) return undefined; // x² на [0; ∞): t кончается на 10⁻⁶⁰, и сумма выглядит сошедшейся
      const near = integral(f, a, a + 1), far = integral((t) => f(a + 1 / t) / (t * t), 0, 1, 1e-60);
      return near === undefined || far === undefined ? undefined : near + far;
    }
    let calls = 0, scale = 0, broken = false;
    const g = (x) => { calls++; return f(x); };
    function part(lo, hi, depth) {
      const r = tanhSinh(g, lo, hi, closest, 1e-13 * scale);
      if (depth === 0) scale = Number.isFinite(r.size) ? r.size : 1;
      if (!r.failed || r.size <= 1e-12 * scale) return r.value;
      if (depth === MAX_DEPTH && r.size <= 1e-6 * scale) return r.value; // интегрируемая особенность внутри
      if (depth >= MAX_DEPTH || calls > MAX_CALLS) { broken = true; return NaN; }
      const m = lo / 2 + hi / 2;
      const left = part(lo, m, depth + 1);
      return broken ? NaN : left + part(m, hi, depth + 1);
    }
    const r = part(a, b, 0);
    return broken || !Number.isFinite(r) ? undefined : r;
  }

  // ---- Точка входа ----

  function compile(ast, options = {}) {
    const a = options.angle === 'deg' ? A.toRadians(ast) : ast;
    if (options.complex) return (env = {}) => { const z = complex(a, env); return bad(z) ? undefined : z; };
    const f = real(a);
    return (env = {}) => { const v = f(env); return Number.isNaN(v) ? undefined : v === 0 ? 0 : v; };
  }
  const value = (ast, env, options) => compile(ast, options)(env);

  // Значение с оценкой погрешности: каждый узел пересчитывается при аргументах, сдвинутых на их погрешность.
  const UNSURE = { v: NaN, e: Infinity };
  function spread(g, args) {
    if (args.some((a) => Number.isNaN(a.v))) return UNSURE;
    const at = args.map((a) => a.v), v = g(...at);
    let e = 4 * EPS * Math.abs(v), seen = !Number.isNaN(v);
    args.forEach((a, i) => {
      if (!a.e) return;
      const d = [-a.e, a.e].map((h) => g(...at.map((x, j) => (j === i ? x + h : x)))).filter((x) => !Number.isNaN(x));
      if (d.length) seen = true;
      e += d.length ? Math.max(...d.map((x) => Math.abs(x - v))) : Infinity;
    });
    if (Number.isNaN(v)) return seen ? UNSURE : undefined;
    return Number.isNaN(e) || e === Infinity ? UNSURE : { v, e };
  }
  function estimate(ast, env = {}, options = {}) {
    const hole = Symbol('undefined');
    const go = (a) => { const r = node(a); if (!r) throw hole; return r; };
    const literal = (v) => ({ v, e: Number.isSafeInteger(v) ? 0 : EPS * Math.abs(v) });
    function node(a) {
      switch (a.t) {
        case 'num': return literal(Number(a.v));
        case 'const': { const v = { pi: PI, e: Math.E, inf: Infinity }[a.name]; return v && { v, e: v === Infinity ? 0 : EPS * v }; }
        case 'sym': { const v = env[A.key(a)]; return typeof v === 'number' ? { v, e: 0 } : undefined; }
        case 'add': {
          const x = a.args.map(go), v = sum(x.map((r) => r.v));
          if (Number.isNaN(v)) return x.some((r) => Number.isNaN(r.v)) ? UNSURE : undefined;
          return { v, e: x.reduce((s, r) => s + r.e + 4 * EPS * Math.abs(r.v), 0) };
        }
        case 'mul': return a.args.map(go).reduce((p, q) => (p.v === 0 && !p.e && !Number.isNaN(q.v) && Math.abs(q.v) !== Infinity ? p : spread((x, y) => x * y, [p, q])), { v: 1, e: 0 });
        case 'neg': { const x = go(a.x); return { v: -x.v, e: x.e }; }
        case 'abs': { const x = go(a.x); return { v: Math.abs(x.v), e: x.e }; }
        case 'pct': return spread((x) => x / 100, [go(a.x)]);
        case 'fact': return spread(factorial, [go(a.x)]);
        case 'div': {
          const x = go(a.a), y = go(a.b);
          return y.e && Math.abs(y.v) <= y.e ? UNSURE : spread(divide, [x, y]);
        }
        case 'mixed': return node(A.add(a.n, A.div(a.a, a.b)));
        case 'deg': return node(degrees(a));
        case 'root': return spread(nthRoot, [go(a.x), go(a.n)]);
        case 'log': return spread(logarithm, [go(a.base), go(a.x)]);
        case 'fn': {
          const x = go(a.x);
          return A.TRIG.includes(a.name) && !(x.e < 0.1) ? UNSURE : spread(REAL[a.name], [x]);
        }
        case 'pow': {
          const x = go(a.x);
          if (A.rational(a.n)) { const f = realPower(A.pow(A.sym('t'), a.n)); return spread((t) => f({ t }), [x]); }
          return spread((t, n) => power(t, t < 0 && Math.abs(n - Math.round(n)) <= 1e-12 * Math.abs(n) ? Math.round(n) : n), [x, go(a.n)]);
        }
        default: { const v = real(a)(env); return Number.isNaN(v) ? undefined : { v, e: 1e-6 * Math.max(1, Math.abs(v)) }; }
      }
    }
    try { return go(options.angle === 'deg' ? A.toRadians(ast) : ast); } catch (e) { if (e === hole) return undefined; throw e; }
  }

  // options.tolerance: допустимая невязка равенства относительно величины сторон, по умолчанию 1e-9.
  // Строгие и нестрогие неравенства различаются только в пределах этой невязки.
  function holds(ast, env, options = {}) {
    if (ast.t === 'system') return ast.rows.every((row) => holds(row, env, options));
    if (ast.t !== 'rel') throw new TypeError('holds: нужно уравнение, неравенство или система');
    const l = value(ast.l, env, options), r = value(ast.r, env, options);
    if (l === undefined || r === undefined) return false;
    const near = (d, m) => d <= (options.tolerance ?? 1e-9) * Math.max(1, m);
    if (options.complex) return ast.op === '=' && near(Math.hypot(l.re - r.re, l.im - r.im), Math.max(Math.hypot(l.re, l.im), Math.hypot(r.re, r.im)));
    const same = l === r || near(Math.abs(l - r), Math.max(Math.abs(l), Math.abs(r)));
    switch (ast.op) {
      case '=': return same;
      case '≠': return !same;
      case '<': return !same && l < r;
      case '>': return !same && l > r;
      case '<=': return same || l < r;
      default: return same || l > r;
    }
  }

  Calc.core.numeric = { value, compile, holds, estimate, derivative, integral };
})();
