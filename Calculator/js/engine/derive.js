'use strict';
// Производная точного значения exact.js и общие действия для этапа 5: подстановка, запись ответа, сверка.
//
//   derive.d(v, key)              производная значения по букве; Unsupported, если под факториалом есть эта буква
//   derive.has(v, key)            зависит ли значение от буквы        derive.hasGen(g, key)   то же для образующей
//   derive.put(v, key, w)         значение, где вместо буквы стоит w (исключения exact.js проходят наружу)
//   derive.replace(ast, key, node)  то же для AST без связанных букв
//   derive.show(v)                AST: корень остаётся в знаменателе, 1/(2√x), а не √x/(2x)
//   derive.best(v)                самая короткая из равных записей значения: формулы тригонометрии, сопряжённое
//   derive.same(a, b, { envs })   равны ли два AST в точках, где определён первый: 'yes', 'no' или 'unknown'
//   derive.slope(F, f, key, { envs })  f — производная F: разностное отношение с шагом 10⁻²⁵ и повышенной точностью
//   derive.envs(letters, conditions)   наборы чисел вместо букв, для которых выполнены условия
//
// Неизвестная функция. symGen({ name: 'J' … }) можно объявить функцией через derive.d(v, key, extra): extra — Map
// «образующая → её производная». Так считается d/dx от интеграла, первообразная которого не нужна.
(function () {
  const { ast: A, numeric, precise } = Calc.core;
  const X = Calc.engine.exact;
  const { evaluate, forms } = Calc.engine;
  const { Q, Q1 } = X;

  // ---- Зависимость и подстановка ----

  const inner = (g) => (g.kind === 'f' ? g.args : g.kind === 'w' ? [g.base, g.exp] : ['r', 'a', 'u'].includes(g.kind) ? [X.fromPoly(g.base)] : []);
  const known = new WeakMap();
  function hasGen(g, key) {
    if (g.kind === 's') return A.key(g.node) === key;
    if (!g.free) return false;
    let memo = known.get(g);
    if (!memo) known.set(g, memo = new Map());
    if (!memo.has(key)) memo.set(key, inner(g).some((v) => has(v, key)));
    return memo.get(key);
  }
  const has = (v, key) => X.gens(v).some((g) => hasGen(g, key));

  function put(v, key, w) {
    const memo = new Map();
    const swap = (g) => {
      if (!hasGen(g, key)) return undefined;
      if (!memo.has(g)) memo.set(g, one(g));
      return memo.get(g);
    };
    const go = (u) => (has(u, key) ? X.mapGens(u, swap) : u);
    const one = (g) => {
      switch (g.kind) {
        case 's': return w;
        case 'f': {
          const args = g.args.map(go);
          if (g.name === 'log') return evaluate.log(args[0]);
          if (g.name === 'pow') return evaluate.power(...args);
          if (g.name === 'exp') return evaluate.power(X.genPow(X.constGen('e')), args[0]);
          return g.name === 'fact' ? evaluate.toValue(A.fact(forms.toAst(args[0]))) : evaluate.call(g.name, args[0]);
        }
        case 'w': return evaluate.power(go(g.base), go(g.exp));
        case 'a': return X.abs(go(X.fromPoly(g.base)));
        default: return go(X.fromPoly(g.base));
      }
    };
    return go(v);
  }
  const replace = (a, key, node) => (a.t === 'sym' ? (A.key(a) === key ? node : a) : A.children(a).length ? A.map(a, (c) => replace(c, key, node)) : a);

  // ---- Производная ----

  const fn = (name, u) => X.genPow(X.fnGen(name, u));
  const sq = (v) => X.mul(v, v);
  const oneMinus = (v) => X.sub(X.UNIT, v);
  const rootOf = (v) => X.powRat(v, X.HALF);
  const RULES = {
    sin: (u) => fn('cos', u), cos: (u) => X.neg(fn('sin', u)),
    tan: (u) => X.inverse(sq(fn('cos', u))), cot: (u) => X.neg(X.inverse(sq(fn('sin', u)))),
    sec: (u) => X.mul(fn('sec', u), fn('tan', u)), csc: (u) => X.neg(X.mul(fn('csc', u), fn('cot', u))),
    arcsin: (u) => X.inverse(rootOf(oneMinus(sq(u)))), arccos: (u) => X.neg(RULES.arcsin(u)),
    arctan: (u) => X.inverse(X.add(X.UNIT, sq(u))), arccot: (u) => X.neg(RULES.arctan(u)),
    arcsec: (u) => X.inverse(X.mul(X.abs(u), rootOf(X.sub(sq(u), X.UNIT)))), arccsc: (u) => X.neg(RULES.arcsec(u)),
    sinh: (u) => fn('cosh', u), cosh: (u) => fn('sinh', u),
    tanh: (u) => X.inverse(sq(fn('cosh', u))), coth: (u) => X.neg(X.inverse(sq(fn('sinh', u)))),
    sech: (u) => X.neg(X.mul(fn('sech', u), fn('tanh', u))), csch: (u) => X.neg(X.mul(fn('csch', u), fn('coth', u))),
    arsinh: (u) => X.inverse(rootOf(X.add(sq(u), X.UNIT))),
    arcosh: (u) => X.inverse(rootOf(X.sub(sq(u), X.UNIT))),
    artanh: (u) => X.inverse(oneMinus(sq(u))), arcoth: (u) => X.inverse(oneMinus(sq(u))),
    arsech: (u) => X.neg(X.inverse(X.mul(u, rootOf(oneMinus(sq(u)))))),
    arcsch: (u) => X.neg(X.inverse(X.mul(X.abs(u), rootOf(X.add(X.UNIT, sq(u)))))),
    log: (u) => X.div(X.inverse(u), Calc.engine.exact.context.unit === 'e' ? X.UNIT : evaluate.log(X.genPow(X.constGen('e')))),
    exp: (u) => fn('exp', u),
    sign: () => X.ZERO,
  };
  // c·Π gᵏ, показатели могут быть и отрицательными
  function monomial(c, m) {
    const up = m.filter(({ e }) => e.p > 0n), down = m.filter(({ e }) => e.p < 0n).map(({ g, e }) => ({ g, e: X.qneg(e) }));
    return X.make(X.poly(c, up), down.length ? X.poly(Q1, down) : X.ONE);
  }
  function d(v, key, extra) {
    const memo = new Map();
    const go = (u) => {
      if (!has(u, key) && !extra) return X.ZERO;
      const n = poly(u.n), D = poly(u.d);
      if (X.isZero(D)) return X.isZero(n) ? n : X.div(n, X.fromPoly(u.d));
      const den = X.fromPoly(u.d);
      return X.div(X.sub(X.mul(n, den), X.mul(X.fromPoly(u.n), D)), X.mul(den, den));
    };
    const poly = (P) => {
      let s = X.ZERO;
      for (const t of P.values()) for (const f of t.m) {
        const dg = gen(f.g);
        if (X.isZero(dg)) continue;
        const e = X.qsub(f.e, Q1);
        s = X.add(s, X.mul(monomial(X.qmul(t.c, f.e), t.m.flatMap((o) => (o !== f ? [o] : e.p ? [{ g: f.g, e }] : []))), dg));
      }
      return s;
    };
    const gen = (g) => { if (!memo.has(g)) memo.set(g, one(g)); return memo.get(g); };
    const one = (g) => {
      if (extra && extra.has(g)) return extra.get(g);
      if (!hasGen(g, key) && !(extra && g.free && inner(g).length)) return X.ZERO;
      switch (g.kind) {
        case 's': return A.key(g.node) === key ? X.UNIT : X.ZERO;
        case 'r': case 'u': return go(X.fromPoly(g.base));
        case 'a': { const P = X.fromPoly(g.base); return X.mul(X.div(X.genPow(g), P), go(P)); } // |u|′ = |u|·u′/u
        case 'w': return X.mul(X.genPow(g), X.add(X.mul(go(g.exp), has(g.exp, key) ? evaluate.log(g.base) : X.ZERO), X.div(X.mul(g.exp, go(g.base)), g.base)));
        case 'f': {
          if (g.name === 'pow') { const [b, E] = g.args; if (has(E, key)) throw new evaluate.Unsupported('степень'); return X.mul(X.genPow(g), X.div(X.mul(E, go(b)), b)); }
          const du = go(g.args[0]);
          if (X.isZero(du)) return du;
          if (!RULES[g.name]) throw new evaluate.Unsupported(g.name);
          return X.mul(RULES[g.name](g.args[0]), du);
        }
        default: return X.ZERO;
      }
    };
    return go(v);
  }

  // ---- Запись ----

  const times = (a, b) => (a.t === 'num' && a.v === '1' ? b : A.mul(a, b));
  // √P в числителе и P в знаменателе → 1/√P. В exact.js корень всегда в числителе, в учебнике наоборот.
  // Привычная запись вложенных выражений: e^(x·ln a) → aˣ, arctan(√3·x/3) → arctan(x/√3), arctan(−u) → −arctan u.
  // Меняет только вид; каждый, кто ею пользуется, сверяет результат с исходным выражением
  const ODD = ['arctan', 'arcsin', 'arsinh', 'artanh', 'sin', 'tan'];
  function polish(a) {
    if (!A.children(a).length) return a;
    a = A.map(a, polish);
    const minus = (x) => (x.t === 'neg' ? x.x : x.t === 'num' && x.v === '0' ? x : A.neg(x));
    if (a.t === 'neg' && a.x.t === 'neg') return a.x.x;
    if (a.t === 'mul' && a.args.some((x) => x.t === 'neg')) { const odd = a.args.filter((x) => x.t === 'neg').length % 2, m = A.mul(...a.args.map((x) => (x.t === 'neg' ? x.x : x))); return odd ? A.neg(m) : m; }
    if (a.t === 'div' && (a.a.t === 'neg' || a.b.t === 'neg')) { const d = A.div(a.a.t === 'neg' ? a.a.x : a.a, a.b.t === 'neg' ? a.b.x : a.b); return a.a.t === a.b.t ? d : A.neg(d); }
    if (a.t === 'fn' && ['arctan', 'arcsin'].includes(a.name) && a.x.t === 'div' && A.some(a.x.a, (n) => n.t === 'root')) {
      try { const x = show(evaluate.toValue(a.x), true); if (weigh(x) <= weigh(a.x)) a = A.fn(a.name, x); } catch (e) { if (!(e instanceof X.TooBig || e instanceof X.Undefined)) throw e; }
    }
    if (a.t === 'fn' && ODD.includes(a.name)) {
      if (a.x.t === 'neg') return A.neg(A.fn(a.name, a.x.x));
      if (a.x.t === 'add' && a.x.args.every((x) => x.t === 'neg')) return A.neg(A.fn(a.name, A.add(...a.x.args.map(minus))));
      if (a.x.t === 'div' && a.x.a.t === 'add' && a.x.a.args.every((x) => x.t === 'neg')) return A.neg(A.fn(a.name, A.div(A.add(...a.x.a.args.map(minus)), a.x.b)));
    }
    if (a.t === 'pow' && a.x.t === 'const' && a.x.name === 'e') return power(a);
    if (a.t === 'div') { // x³·sin x/cos x → x³·tan x
      const up = a.a.t === 'mul' ? a.a.args : [a.a], down = a.b.t === 'mul' ? a.b.args : [a.b], i = up.findIndex((n) => n.t === 'fn' && n.name === 'sin' && down.some((m) => m.t === 'fn' && m.name === 'cos' && A.equal(m.x, n.x)));
      if (i >= 0) { const { x } = up[i], left = down.filter((m) => !(m.t === 'fn' && m.name === 'cos' && A.equal(m.x, x))), top = up.length > 1 ? A.mul(...up.map((n, j) => (j === i ? A.fn('tan', x) : n))) : A.fn('tan', x); return left.length ? A.div(top, left.length > 1 ? A.mul(...left) : left[0]) : top; }
    }
    return a.t === 'mul' || a.t === 'div' ? merged(a) : a;
  }
  // x·xⁿ/x³ → x^(n − 2)
  function merged(a) {
    const list = (n) => (n.t === 'mul' ? n.args : [n]), up = list(a.t === 'div' ? a.a : a).slice(), down = a.t === 'div' ? list(a.b).slice() : [];
    const at = up.findIndex((n) => n.t === 'pow' && n.x.t === 'sym' && A.freeVars(n.n).length);
    if (at < 0) return a;
    const { x, n } = up[at], own = (q) => (A.equal(q, x) ? 1n : q.t === 'pow' && A.equal(q.x, x) && A.rational(q.n)?.q === 1n ? A.rational(q.n).p : 0n);
    let k = 0n;
    const rest = up.filter((q, i) => { const e = i === at ? 0n : own(q); k += e; return i !== at && !e; }), below = down.filter((q) => { const e = own(q); k -= e; return !e; });
    if (!k) return a;
    const E = forms.toAst(X.add(evaluate.toValue(n), X.rat(Q(k)))), top = A.mul(...rest, X.isOne(evaluate.toValue(E)) ? x : A.pow(x, E));
    return below.length ? A.div(top, A.mul(...below)) : top;
  }
  // e^(x·ln 3 + x) → 3ˣ·eˣ
  function power(a) {
    const isLn = (x) => x.t === 'fn' && x.name === 'ln', parts = a.n.t === 'add' ? a.n.args : [a.n], out = [], rest = [];
    for (const p of parts) {
      const minus = p.t === 'neg', body = minus ? p.x : p, top = body.t === 'div' ? body.a : body, list = top.t === 'mul' ? top.args : [top], at = list.findIndex(isLn);
      if (at < 0 || list.filter(isLn).length > 1) { rest.push(p); continue; }
      const others = list.filter((_, i) => i !== at), e0 = others.length ? A.mul(...others) : A.num(1), e = body.t === 'div' ? A.div(e0, body.b) : e0;
      out.push(A.pow(list[at].x, minus ? A.neg(e) : e));
    }
    if (!out.length) return a;
    return A.mul(...out, ...(rest.length ? [A.pow(a.x, A.add(...rest))] : []));
  }

  function show(v, bare = false) {
    const e = v.d.size === 1 ? [...v.d.values()][0].m.filter(({ g }) => g.kind === 'w' && X.same(g.base, X.genPow(X.constGen('e')))) : [];
    if (e.length) { // x/eˣ → x·e⁻ˣ
      const E = e.reduce((s, f) => X.add(s, X.scale(f.g.exp, f.e)), X.ZERO), power = A.pow(A.constant('e'), forms.toAst(X.neg(E)));
      const rest = show(e.reduce((u, f) => X.mul(u, X.genPow(f.g, f.e)), v)), minus = rest.t === 'neg', body = minus ? rest.x : rest;
      const node = body.t === 'div' ? A.div(times(body.a, power), body.b) : times(body, power);
      return minus ? A.neg(node) : node;
    }
    const top = X.content(v.n).m.filter(({ g, e }) => e.q > 1n && e.q <= 12n && ['s', 'r', 'f', 'c', 'p'].includes(g.kind));
    if (v.d === X.ONE || v.n.size === 0) return forms.toAst(v);
    const powers = (u) => { const f = u.n.size > 1 && forms.factored(u); return f && A.some(f, (n) => n.t === 'pow' && n.x.t === 'add') ? f : null; }; // (x² + 1)², а не x⁴ + 2x² + 1
    const under = (u) => {
      const bottom = powers(X.fromPoly(u.d));
      if (!bottom) return forms.toAst(u);
      const minus = X.leadSign(u.n) < 0n && u.n.size !== 2, top = forms.toAst(minus ? X.neg(X.fromPoly(u.n)) : X.fromPoly(u.n));
      return top.t === 'neg' ? A.neg(A.div(top.x, bottom)) : minus ? A.neg(A.div(top, bottom)) : A.div(top, bottom);
    };
    let n = X.fromPoly(v.n), den = X.fromPoly(v.d);
    const roots = [];
    for (const { g, e } of top) {
      if (g.kind === 'p' && !bare && !top.some((f) => f.g !== g)) continue; // √2/2 остаётся
      const base = g.kind === 'r' ? X.fromPoly(g.base) : X.genPow(g);
      const k = X.qfloor(e) + 1n, rest = X.div(den, X.powInt(base, k));
      if (rest.d !== X.ONE) continue;
      n = X.div(n, X.genPow(g, e)); den = rest;
      const f = X.qsub(Q(k), e);
      roots.push([f.q, X.powInt(base, f.p)]);
    }
    if (!roots.length) return under(v);
    if (X.leadSign(den.n) < 0n) { n = X.neg(n); den = X.neg(den); }
    const joined = new Map();
    for (const [q, u] of roots) joined.set(q, joined.has(q) ? X.mul(joined.get(q), u) : u);
    const whole = X.isOne(den) ? [] : [powers(den) || forms.toAst(den)];
    const minus = [...n.n.values()].every((t) => t.c.p < 0n);
    const node = A.div(forms.toAst(minus ? X.neg(n) : n), A.mul(...whole, ...[...joined].map(([q, u]) => A.root(forms.toAst(u), A.num(q)))));
    return minus ? A.neg(node) : node;
  }

  // 1/(x + √(x² + 1)) → √(x² + 1) − x: убирает квадратный корень из суммы в знаменателе
  function conjugate(v) {
    for (let i = 0; i < 3; i++) {
      const g = X.gens(X.fromPoly(v.d)).find((r) => (r.kind === 'r' || r.kind === 's') && v.d.size > 1 && v.d.size <= 8 && [...v.d.values()].some((t) => t.m.some((f) => f.g === r && f.e.q === 2n)));
      if (!g) return v;
      const flip = new Map([...v.d].map(([k, t]) => [k, t.m.some((f) => f.g === g && f.e.q === 2n && X.isOdd(f.e.p)) ? { c: X.qneg(t.c), m: t.m } : t]));
      v = X.make(X.pmul(v.n, flip), X.pmul(v.d, flip));
    }
    return v;
  }
  const weigh = (a) => (a.t === 'num' ? 1 + a.v.length / 6 : 1) + A.children(a).reduce((s, c) => s + weigh(c), 0);
  // Самая короткая из равных записей
  function best(v) {
    let out = v, size = weigh(show(v));
    for (const f of [conjugate, evaluate.tidy, (u) => evaluate.tidy(conjugate(u))]) {
      let u;
      try { u = f(v); } catch (e) { if (e instanceof X.TooBig || e instanceof X.Unsure || e instanceof X.Undefined) continue; throw e; }
      if (u === v || X.same(u, v)) continue;
      const w = weigh(show(u));
      if (w < size - 1e-9) { out = u; size = w; }
    }
    return out;
  }

  // ---- Сверка ----

  const POINTS = [0.37, 1.6, -0.62, -1.7, 2.3, 5.1, -2.4, 0.81, 3, 2, 7, 4, -3, 1, -0.33, 9.7, 0.05, -11.3, 30.5, 0.93, 1.13, 14.2, -0.08, -5.6];
  function envs(keys, conditions = [], count = 48) {
    if (!keys.length) return [{}];
    const list = [];
    for (let i = 0; i < count; i++) {
      const env = {};
      keys.forEach((k, j) => { env[k] = POINTS[(i + j * (5 + Math.floor(i / POINTS.length) * 6)) % POINTS.length]; });
      if (conditions.every((c) => numeric.holds(c, env))) list.push(env);
    }
    return list;
  }
  // Узкая ОДЗ, как у artanh(−2x − 2): среди обычных точек подходящих мало, ищем их сеткой
  function dense(points, node, key) {
    const f = numeric.compile(node), fine = points.filter((env) => Number.isFinite(f(env)));
    if (fine.length >= 10) return points;
    const more = [];
    for (let i = 0; i < 600 && more.length < 24; i++) {
      const env = { ...points[i % points.length], [key]: Number((((i * 0.618034) % 1) * (i % 3 ? 4 : 30) - (i % 3 ? 2 : 15)).toFixed(4)) };
      if (Number.isFinite(f(env))) more.push(env);
    }
    return [...points, ...more];
  }
  const close = (a, b, e = 1e-9) => Math.abs(a.v - b.v) <= 4 * (a.e + b.e) + e * Math.max(Math.abs(a.v), Math.abs(b.v), 1e-30);
  function value(node, env) { // повышенная точность, если double не хватает
    const r = numeric.estimate(node, env);
    if (!r || (Number.isFinite(r.v) && r.e <= 1e-10 * Math.abs(r.v))) return r;
    const p = precise(node, env);
    return p && Number.isNaN(p.v) && Number.isFinite(r.v) && r.e < 1e-6 ? r : p;
  }
  function same(a, b, { points, enough = 3, tolerance = 1e-9 }) {
    let good = 0;
    for (const env of points) {
      const x = value(a, env);
      if (!x || !Number.isFinite(x.v)) continue;
      const y = value(b, env);
      if (!y) return 'no';
      if (!Number.isFinite(y.v)) continue;
      if (!close(x, y, tolerance)) return 'no';
      good++;
    }
    return good >= Math.min(enough, points.length) ? 'yes' : 'unknown';
  }
  const STEP = '0.0000000000000000000000001';
  // whole: где определена f, обязана быть определена и F (первообразная); иначе наоборот (производная)
  function slope(F, f, key, { points, whole = false, enough = 4 }) {
    const x = A.key({ name: key.split('_')[0], sub: key.split('_')[1] }) === key ? A.sym(...key.split('_')) : null, h = A.num(STEP);
    const ratio = A.div(A.sub(replace(F, key, A.add(x, h)), replace(F, key, A.sub(x, h))), A.mul(2, h));
    let good = 0, jumps = 0;
    for (const env of dense(points, whole ? f : F, key)) {
      const b = value(f, env);
      if (whole && !b) continue;
      const a = precise(ratio, env);
      if (!a) { if (whole && Number.isFinite(b.v) && [A.add(x, h), A.sub(x, h)].every((at) => precise(replace(f, key, at), env))) return 'no'; continue; } // на самом краю ОДЗ разности нет
      if (!Number.isFinite(a.v)) continue;
      if (!b) { // производной нет: это правда, только если в точке излом или вертикальная касательная
        const side = (at) => precise(A.div(A.sub(replace(F, key, at), F), h), env)?.v, r = side(A.add(x, h)), l = side(A.sub(x, h));
        if (Number.isFinite(r) && Number.isFinite(l) && Math.abs(r + l) < 1e-6 * Math.max(1, Math.abs(r)) && Math.abs(r) < 1e6) return 'no';
        continue;
      }
      if (!Number.isFinite(b.v)) continue;
      if (Math.abs(a.v - b.v) > 1e-9 * Math.max(Math.abs(a.v), Math.abs(b.v)) + 4 * (a.e + b.e) + 1e-14) {
        if (!whole && Math.abs(a.v) > 1e20 && ++jumps <= 2) continue; // скачок sign x в самом нуле
        return 'no';
      }
      if (++good >= 24) break;
    }
    return good >= Math.min(enough, points.length) ? 'yes' : 'unknown';
  }

  Calc.engine.derive = { d, has, hasGen, inner, put, replace, show, polish, best, weigh, conjugate, same, slope, envs, dense, value, monomial, fn };
})();
