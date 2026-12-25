'use strict';
// AST → точное значение exact.js: вычисление и упрощение.
//
//   evaluate.toValue(ast)      значение; настройки (угол, основание логарифмов) берутся из exact.context
//   evaluate.start(ast, opts)  начинает новый расчёт: сбрасывает счётчик работы, выбирает основание логарифмов
//   evaluate.tidy(value)       ищет запись короче: sin²x + cos²x = 1, tan x·cos x = sin x, 2 sin x cos x = sin 2x, (n+1)!/n!
//   evaluate.magnitude(ast)    { s, log } знак и десятичный логарифм модуля для чисел, которые не помещаются в double
//
// Исключения exact.js (Undefined, TooBig, Unsure) и Unsupported (узел считает другой этап) проходят наружу.
//
// Логарифмы: внутри всё записано через ln простых чисел, поэтому log₂3·log₃4 = 2 получается само. Если в задаче
// встречаются логарифмы только по одному основанию (или по степеням одного числа), они записаны по этому основанию.
(function () {
  const A = Calc.core.ast;
  const X = Calc.engine.exact;
  const { Q, Q1, context, Undefined, TooBig, Unsure } = X;
  class Unsupported extends Error {}
  const MAX_FACTORIAL = 2500n;

  const text = (s) => toValue(Calc.core.parse(s));
  const pi = () => X.genPow(X.constGen('pi'));
  const halfTurn = () => (context.angle === 'deg' ? X.int(180) : pi());

  function toValue(a) {
    const go = toValue;
    switch (a.t) {
      case 'num': { const r = A.rational(a); return X.rat(r); }
      case 'const':
        if (a.name === 'inf') throw new Undefined('бесконечность');
        if (a.name === 'i') { if (context.complex) return X.genPow(X.prime(-1n), X.HALF); throw new Unsupported('i'); }
        return X.genPow(X.constGen(a.name));
      case 'sym': return X.genPow(X.symGen(a));
      case 'add': return a.args.map(go).reduce(X.add);
      case 'mul': return a.args.map(go).reduce(X.mul);
      case 'neg': return X.neg(go(a.x));
      case 'div': return X.div(go(a.a), go(a.b));
      case 'pct': return X.scale(go(a.x), Q(1n, 100n));
      case 'mixed': return X.add(go(a.n), X.div(go(a.a), go(a.b)));
      case 'deg': {
        const d = go(A.degrees(a));
        return context.angle === 'deg' ? d : X.mul(d, X.scale(pi(), Q(1n, 180n)));
      }
      case 'abs': return X.abs(go(a.x));
      case 'fact': return factorial(go(a.x));
      case 'pow': return power(go(a.x), go(a.n));
      case 'root': {
        const x = go(a.x), n = go(a.n);
        return power(x, X.inverse(n));
      }
      case 'log': return X.div(log(go(a.x)), log(go(a.base)));
      case 'fn': return call(a.name, go(a.x));
      default: throw new Unsupported(a.t);
    }
  }

  function factorial(v) {
    const q = X.ratOf(v);
    if (q) {
      if (q.q !== 1n || q.p < 0n) throw new Undefined('факториал не от целого');
      if (q.p > MAX_FACTORIAL) throw new TooBig('факториал');
      let r = 1n;
      for (let k = 2n; k <= q.p; k++) r *= k;
      return X.rat(Q(r));
    }
    if (!X.isFree(v)) throw new Undefined('факториал не от целого');
    return X.genPow(X.fnGen('fact', v));
  }

  // ---- Степень с любым показателем ----

  const isLog = (g) => g.kind === 'f' && g.name === 'log';
  function power(b, E) {
    const r = X.ratOf(E);
    if (r) return X.powRat(b, r);
    if (X.isZero(b)) {
      if (X.isFree(E)) return X.genPow(X.fnGen('pow', b, E));
      if (X.sign(E) > 0) return X.ZERO;
      throw new Undefined('0 в отрицательной степени');
    }
    if (X.isOne(b)) return X.UNIT;
    if (!X.isFree(b) && X.sign(b) < 0) {
      if (!X.isFree(E)) throw new Undefined('отрицательное число в иррациональной степени');
      return X.genPow(X.fnGen('pow', b, E));
    }
    if (X.gens(E).some(isLog) && X.valueNonneg(b)) { // 2^(log₂ 3) = 3, e^(2 ln x) = x²
      const w = unlog(X.mul(E, log(b)));
      if (w) return w;
    }
    let out = X.UNIT;
    const den = X.pconst(E.d);
    if (!den) {
      const { c } = X.content(E.n), s = X.leadSign(E.n), k = X.qdiv(Q(c.p * s, c.q), X.content(E.d).c);
      return powTerm(b, X.scale(E, X.qdiv(Q1, k)), k);
    }
    for (const t of E.n.values()) {
      const c = X.qdiv(t.c, den);
      out = X.mul(out, t.m.length ? powTerm(b, X.fromPoly(X.poly(Q1, t.m)), c) : X.powRat(b, c));
    }
    return out;
  }
  // unit^W, если W — сумма логарифмов с рациональными коэффициентами
  function unlog(W) {
    const den = X.pconst(W.d);
    if (!den || ![...W.n.values()].every(({ m }) => !m.length || (m.length === 1 && isLog(m[0].g) && X.qeq(m[0].e, Q1)))) return null;
    const unit = context.unit === 'e' ? X.genPow(X.constGen('e')) : X.int(context.unit);
    let out = X.UNIT;
    for (const { c, m } of W.n.values()) out = X.mul(out, X.powRat(m.length ? m[0].g.args[0] : unit, X.qdiv(c, den)));
    return out;
  }
  // b^(c·M), M без числового множителя
  function powTerm(b, M, c) {
    const whole = () => X.genPow(X.powGen(b, M), c);
    const { c: k, list } = X.factors(b);
    if (k.p < 0n) return whole();
    const unknown = list.filter(({ base, e }) => e.q % 2n === 1n && X.isOdd(e.p) && !X.polyNonneg(base));
    if (unknown.length > 1) return whole();
    let out = X.UNIT;
    const numeric = (n, side) => { if (n > 1n) for (const [p, i] of X.factorInt(n)) out = X.mul(out, X.genPow(X.powGen(X.rat(Q(p)), M), X.qmul(c, Q(i * side)))); };
    numeric(k.p, 1n); numeric(k.q, -1n);
    for (const { base, e } of list) {
      const g = X.onlyGen(base), ce = X.qmul(c, e);
      if (g && g.kind === 'p') out = X.mul(out, X.genPow(X.powGen(X.genPow(g), M), ce));
      else if (g && g.kind === 'w' && X.valueNonneg(g.base)) out = X.mul(out, power(g.base, X.scale(X.mul(g.exp, M), ce)));
      else {
        const even = e.q % 2n === 1n && !X.isOdd(e.p) && !X.polyNonneg(base);
        out = X.mul(out, X.genPow(X.powGen(even ? X.absPow(base, Q1) : X.basePow(base, Q1), M), ce));
      }
    }
    return out;
  }

  // ---- Логарифм по основанию context.unit ----

  const logGen = (v) => X.genPow(X.fnGen('log', v));
  function logPrime(p) {
    if (context.unit === 'e') return logGen(X.rat(Q(p)));
    const base = X.factorInt(BigInt(context.unit));
    const [last, k0] = base[base.length - 1];
    if (p !== last) return logGen(X.rat(Q(p)));
    // log₁₀5 = 1 − log₁₀2
    return base.slice(0, -1).reduce((s, [q, k]) => X.sub(s, X.scale(logGen(X.rat(Q(q))), Q(k, k0))), X.rat(Q(1n, k0)));
  }
  function logRat(c) {
    let r = X.ZERO;
    if (c.p > 1n) for (const [p, k] of X.factorInt(c.p)) r = X.add(r, X.scale(logPrime(p), Q(k)));
    if (c.q > 1n) for (const [p, k] of X.factorInt(c.q)) r = X.add(r, X.scale(logPrime(p), Q(-k)));
    return r;
  }
  function logPositive(P, e) { // e·log(P), P > 0
    const g = X.onlyGen(P);
    if (g && g.kind === 'p') return X.scale(logPrime(g.p), e);
    if (g && g.kind === 'c' && g.name === 'e' && context.unit === 'e') return X.rat(e);
    if (g && g.kind === 'w' && X.valueNonneg(g.base)) return X.scale(X.mul(g.exp, log(g.base)), e);
    return X.scale(logGen(X.fromPoly(P)), e);
  }
  function log(v) {
    if (X.isZero(v)) throw new Undefined('логарифм нуля');
    const free = X.isFree(v);
    if (!free && X.sign(v) < 0) throw new Undefined('логарифм отрицательного числа');
    const { c, list } = X.factors(v);
    if (!free && list.some(({ base }) => base.size > 1)) { // ln(3 + √3): выносим только рациональный множитель
      const k = X.qdiv(X.content(v.n).c, X.content(v.d).c);
      return X.add(logRat(k), logGen(X.scale(v, X.qdiv(Q1, k))));
    }
    let out = logRat(Q(c.p < 0n ? -c.p : c.p, c.q));
    const unknown = [];
    for (const f of list) {
      if (f.e.q % 2n === 0n || X.polyNonneg(f.base)) out = X.add(out, logPositive(f.base, f.e));
      else unknown.push(f);
    }
    const flip = c.p < 0n;
    if (!unknown.length) {
      if (flip) throw free ? new Unsure('логарифм неположительного') : new Undefined('логарифм отрицательного числа');
      return out;
    }
    if (unknown.length === 1) {
      const { base, e } = unknown[0];
      if (!X.isOdd(e.p)) { if (flip) throw new Unsure('логарифм неположительного'); return X.add(out, logPositive(X.absPow(base, Q1).n, e)); }
      return X.add(out, logPositive(flip ? X.pscale(base, Q(-1n)) : base, e));
    }
    const rest = unknown.reduce((s, f) => X.mul(s, X.basePow(f.base, f.e)), X.int(flip ? -1 : 1));
    return X.add(out, logGen(rest));
  }

  // ---- Тригонометрия: углы вида c·π считаются точно ----

  const COS = {
    '0/1': '1', '1/12': '(sqrt(6)+sqrt(2))/4', '1/10': 'sqrt(10+2sqrt(5))/4', '1/8': 'sqrt(2+sqrt(2))/2', '1/6': 'sqrt(3)/2', '1/5': '(1+sqrt(5))/4', '1/4': 'sqrt(2)/2',
    '3/10': 'sqrt(10-2sqrt(5))/4', '1/3': '1/2', '3/8': 'sqrt(2-sqrt(2))/2', '2/5': '(sqrt(5)-1)/4', '5/12': '(sqrt(6)-sqrt(2))/4', '1/2': '0',
  };
  const TAN = {
    '1/8': 'sqrt(2)-1', '3/8': 'sqrt(2)+1', '1/10': 'sqrt(25-10sqrt(5))/5', '1/5': 'sqrt(5-2sqrt(5))', '3/10': 'sqrt(25+10sqrt(5))/5', '2/5': 'sqrt(5+2sqrt(5))',
  };
  const qkey = (c) => c.p + '/' + c.q;
  const mod = (c, m) => X.qsub(c, X.qmul(Q(m), Q(X.qfloor(X.qdiv(c, Q(m))))));
  const angleOf = (c) => X.scale(halfTurn(), c);
  const trigGen = (name, v) => X.genPow(X.fnGen(name, v));

  function sinTurn(c) { // sin(cπ)
    c = mod(c, 2n);
    if (X.qcmp(c, Q1) >= 0) return X.neg(sinTurn(X.qsub(c, Q1)));
    if (X.qcmp(c, X.HALF) > 0) c = X.qsub(Q1, c);
    const known = COS[qkey(X.qsub(X.HALF, c))];
    return known ? text(known) : trigGen('sin', angleOf(c));
  }
  function cosTurn(c) {
    c = mod(c, 2n);
    if (X.qcmp(c, Q1) > 0) c = X.qsub(Q(2n), c);
    if (X.qcmp(c, X.HALF) > 0) return X.neg(cosTurn(X.qsub(Q1, c)));
    const known = COS[qkey(c)];
    return known ? text(known) : trigGen('cos', angleOf(c));
  }
  function tanTurn(c) {
    c = mod(c, 1n);
    if (X.qeq(c, X.HALF)) throw new Undefined('тангенс');
    if (X.qcmp(c, X.HALF) > 0) return X.neg(tanTurn(X.qsub(Q1, c)));
    if (TAN[qkey(c)]) return text(TAN[qkey(c)]);
    return COS[qkey(c)] ? X.div(sinTurn(c), cosTurn(c)) : trigGen('tan', angleOf(c));
  }
  const TURN = {
    sin: sinTurn, cos: cosTurn, tan: tanTurn,
    cot: (c) => { c = mod(c, 1n); return COS[qkey(c)] || COS[qkey(X.qsub(Q1, c))] ? tanTurn(X.qsub(X.HALF, c)) : tableless('cot', c); },
    sec: (c) => fraction('sec', cosTurn(c), c), csc: (c) => fraction('csc', sinTurn(c), c),
  };
  const tableless = (name, c) => (X.qcmp(c, X.HALF) > 0 ? X.neg(trigGen(name, angleOf(X.qsub(Q1, c)))) : trigGen(name, angleOf(c)));
  function fraction(name, v, c) {
    if (X.gens(v).some((g) => g.kind === 'f')) { // 1/cos 20° показываем как sec 20°
      const g = X.gens(v)[0];
      return X.scale(trigGen(name, g.args[0]), Q(X.leadSign(v.n)));
    }
    if (X.gens(v).some((g) => g.kind === 'r')) { // csc(π/5) = √(50 + 10√5)/5
      return X.scale(X.powRat(X.inverse(X.mul(v, v)), X.HALF), Q(BigInt(X.sign(v))));
    }
    return X.inverse(v);
  }

  // v = c·π + rest
  function splitTurn(v) {
    const den = X.pconst(v.d);
    if (!den) return { c: X.Q0, rest: v };
    const deg = context.angle === 'deg', g = X.constGen('pi');
    const t = [...v.n.values()].find(({ m }) => (deg ? !m.length : m.length === 1 && m[0].g === g && X.qeq(m[0].e, Q1)));
    if (!t) return { c: X.Q0, rest: v };
    const c = X.qdiv(X.qdiv(t.c, den), deg ? Q(180n) : Q1);
    return { c, rest: X.sub(v, angleOf(c)) };
  }
  // sin(r + kπ/2) для k = 0…3: [функция, знак]
  const SHIFT = {
    sin: [['sin', 1], ['cos', 1], ['sin', -1], ['cos', -1]], cos: [['cos', 1], ['sin', -1], ['cos', -1], ['sin', 1]],
    tan: [['tan', 1], ['cot', -1], ['tan', 1], ['cot', -1]], cot: [['cot', 1], ['tan', -1], ['cot', 1], ['tan', -1]],
    sec: [['sec', 1], ['csc', -1], ['sec', -1], ['csc', 1]], csc: [['csc', 1], ['sec', 1], ['csc', -1], ['sec', -1]],
  };
  const EVEN = ['cos', 'sec', 'cosh', 'sech'];
  const one = () => X.UNIT;
  const root1 = (v, s) => X.powRat(X.add(X.scale(X.mul(v, v), Q(BigInt(s))), one()), X.HALF); // √(1 ± v²)
  const COMPOSE = { // f(arcg(x))
    sin: { arcsin: (x) => x, arccos: (x) => root1(x, -1), arctan: (x) => X.div(x, root1(x, 1)) },
    cos: { arccos: (x) => x, arcsin: (x) => root1(x, -1), arctan: (x) => X.inverse(root1(x, 1)) },
    tan: { arctan: (x) => x, arcsin: (x) => X.div(x, root1(x, -1)), arccos: (x) => X.div(root1(x, -1), x) },
    cot: { arccot: (x) => x }, sec: { arcsec: (x) => x }, csc: { arccsc: (x) => x },
    sinh: { arsinh: (x) => x, arcosh: (x) => X.mul(X.powRat(X.sub(x, one()), X.HALF), X.powRat(X.add(x, one()), X.HALF)) },
    cosh: { arcosh: (x) => x, arsinh: (x) => root1(x, 1) }, tanh: { artanh: (x) => x },
    coth: { arcoth: (x) => x }, sech: { arsech: (x) => x }, csch: { arcsch: (x) => x },
  };
  function composed(name, v) {
    const [g] = X.gens(v);
    if (!g || g.kind !== 'f' || !COMPOSE[name][g.name] || !X.same(v, X.genPow(g))) return null;
    return COMPOSE[name][g.name](g.args[0]);
  }
  function oddEven(name, v, build) {
    if (X.isZero(v) || X.leadSign(v.n) > 0n) return build(v);
    const r = build(X.neg(v));
    return EVEN.includes(name) ? r : X.neg(r);
  }

  function trig(name, v) {
    let { c, rest } = splitTurn(v);
    if (X.isZero(rest)) return TURN[name](c);
    const sum = Calc.engine.angles.expand(name, v); // tan(arctan 2 + arctan 3) = −1
    if (sum) return sum;
    const k = X.qmul(c, Q(2n));
    if (k.q === 1n) {
      const [f, s] = SHIFT[name][Number(((k.p % 4n) + 4n) % 4n)];
      const r = oddEven(f, rest, (u) => composed(f, u) || trigGen(f, u));
      return s > 0 ? r : X.neg(r);
    }
    c = mod(c, 2n);
    if (X.qcmp(c, Q1) > 0) c = X.qsub(c, Q(2n));
    return oddEven(name, X.add(rest, angleOf(c)), (u) => trigGen(name, u));
  }

  function hyperbolic(name, v) {
    if (X.isZero(v)) {
      if (name === 'coth' || name === 'csch') throw new Undefined(name);
      return ['cosh', 'sech'].includes(name) ? X.UNIT : X.ZERO;
    }
    return oddEven(name, v, (u) => {
      const known = composed(name, u);
      if (known) return known;
      const t = X.gens(u).some(isLog) && context.unit === 'e' ? unlog(u) : null; // sinh(ln 2) = 3/4
      if (!t) return trigGen(name, u);
      const s = X.inverse(t), sh = X.scale(X.sub(t, s), X.HALF), ch = X.scale(X.add(t, s), X.HALF);
      return { sinh: () => sh, cosh: () => ch, tanh: () => X.div(sh, ch), coth: () => X.div(ch, sh), sech: () => X.inverse(ch), csch: () => X.inverse(sh) }[name]();
    });
  }

  // ---- Обратные функции ----

  let tables = null;
  X.onReset(() => { tables = null; });
  function arcTables() { // значение синуса или тангенса → угол в долях π
    if (!tables) {
      tables = { sin: new Map(), tan: new Map() };
      for (const k of Object.keys(COS)) {
        const [p, q] = k.split('/').map(BigInt), c = Q(p, q);
        tables.sin.set(X.key(sinTurn(c)), c);
        if (!X.qeq(c, X.HALF)) tables.tan.set(X.key(tanTurn(c)), c);
      }
    }
    return tables;
  }
  function turnOf(kind, v) { // arcsin(v)/π или arctan(v)/π, если это табличное число
    if (X.isFree(v)) return null;
    const minus = X.sign(v) < 0, u = minus ? X.neg(v) : v;
    let c = arcTables()[kind].get(X.key(u));
    const [g] = X.gens(u);
    if (!c && g && g.kind === 'f' && X.same(u, X.genPow(g))) { // arcsin(sin(π/7)), arcsin(cos(π/7))
      const s = splitTurn(g.args[0] || X.ZERO);
      if (g.args.length === 1 && X.isZero(s.rest)) {
        if (g.name === kind) c = s.c;
        if ((kind === 'sin' && g.name === 'cos') || (kind === 'tan' && g.name === 'cot')) c = X.qsub(X.HALF, s.c);
      }
    }
    return c ? (minus ? X.qneg(c) : c) : null;
  }
  function inDomain(name, v) {
    if (X.isFree(v)) return;
    const node = A.fn(name, Calc.engine.forms.toAst(v));
    const r = Calc.core.numeric.estimate(node, {}, { angle: context.angle });
    if (!r) throw new Undefined(name);
    if (Number.isNaN(r.v)) throw new Unsure(name);
  }
  function arc(name, v) {
    const f = name.slice(3);
    const minus = (c) => X.qsub(X.HALF, c);
    let c = null;
    if (f === 'sin' || f === 'cos') c = turnOf('sin', v);
    else if (f === 'tan' || f === 'cot') c = turnOf('tan', v);
    else { if (X.isZero(v)) throw new Undefined(name); c = turnOf('sin', X.inverse(v)); }
    if (c) return angleOf(['cos', 'cot', 'sec'].includes(f) ? minus(c) : c);
    inDomain(name, v);
    const back = Calc.engine.angles.unwind(name, v); // arcsin(sin 3) = π − 3
    if (back) return back;
    if (f === 'cos' || f === 'cot' || f === 'sec') { // arccos(−x) = π − arccos x
      if (X.isFree(v) || X.sign(v) > 0) return trigGen(name, v);
      return X.sub(halfTurn(), trigGen(name, X.neg(v)));
    }
    if (!X.isFree(v)) return X.sign(v) < 0 ? X.neg(trigGen(name, X.neg(v))) : trigGen(name, v); // −arcsin((√5 − 1)/2)
    return oddEven(name, v, (u) => trigGen(name, u));
  }
  function area(name, v) { // arsinh, arcosh…
    inDomain(name, v);
    const roots = X.isNumeric(v.n) && X.isNumeric(v.d);
    if (!roots || context.unit !== 'e') return name === 'arcosh' || name === 'arsech' ? trigGen(name, v) : oddEven(name, v, (u) => trigGen(name, u));
    const half = (a, b) => X.scale(log(X.div(a, b)), X.HALF);
    switch (name) {
      case 'arsinh': return X.sign(v) < 0 ? X.neg(area(name, X.neg(v))) : log(X.add(v, root1(v, 1)));
      case 'arcosh': return log(X.add(v, X.powRat(X.sub(X.mul(v, v), one()), X.HALF)));
      case 'artanh': return half(X.add(one(), v), X.sub(one(), v));
      case 'arcoth': return half(X.add(v, one()), X.sub(v, one()));
      case 'arsech': return area('arcosh', X.inverse(v));
      default: return area('arsinh', X.inverse(v));
    }
  }

  function call(name, v) {
    if (name === 'ln') return X.div(log(v), log(X.genPow(X.constGen('e'))));
    if (name === 'exp') return power(X.genPow(X.constGen('e')), v);
    if (name === 'sign') {
      const s = X.isFree(v) ? undefined : X.sign(v);
      if (s !== undefined) return X.int(s);
      const { c, m } = X.content(v.n), k = Q(X.leadSign(v.n) * c.p, c.q);
      return X.scale(trigGen('sign', m.length ? X.scale(v, Q(X.leadSign(v.n))) : X.scale(v, X.qdiv(Q1, X.qdiv(k, X.content(v.d).c)))), Q(X.leadSign(v.n)));
    }
    if (A.TRIG.includes(name)) return trig(name, v);
    if (A.ARC.includes(name)) return arc(name, v);
    if (A.HYP.includes(name)) return hyperbolic(name, v);
    return area(name, v);
  }

  // ---- Поиск более короткой записи ----

  function size(v) {
    let n = 0;
    (function walk(a) { n += a.t === 'num' ? 1 + a.v.length / 6 : 1; A.children(a).forEach(walk); })(Calc.engine.forms.toAst(v));
    return n;
  }
  // g^(2k+r) → by^k·g^r
  function squareTo(v, g, by) {
    const part = (P) => {
      let r = X.ZERO;
      for (const t of P.values()) {
        const f = t.m.find((x) => x.g === g), k = f && f.e.q === 1n ? f.e.p / 2n : 0n;
        const m = k ? t.m.flatMap((x) => (x !== f ? [x] : x.e.p % 2n ? [{ g, e: Q1 }] : [])) : t.m;
        const x = X.fromPoly(X.poly(t.c, m));
        r = X.add(r, k ? X.mul(x, X.powInt(by, k)) : x);
      }
      return r;
    };
    return X.div(part(v.n), part(v.d));
  }
  // g² → plus + s·h²
  const replaceSquares = (v, g, h, plus, s) => squareTo(v, g, X.add(X.int(plus), X.scale(X.powInt(X.genPow(h), 2n), Q(s))));
  // Каждое слагаемое — сумма синусов и косинусов без произведений: у равных многочленов от синусов запись одна и та же
  const HARMONICS = 8; // множителей в слагаемом
  function harmonics(P) {
    let r = X.ZERO;
    for (const t of P.values()) {
      const waves = t.m.filter(({ g, e }) => g.kind === 'f' && (g.name === 'sin' || g.name === 'cos') && e.q === 1n && e.p > 0n);
      const rest = X.fromPoly(X.poly(t.c, t.m.filter((f) => !waves.includes(f))));
      const list = waves.flatMap(({ g, e }) => { if (e.p > BigInt(HARMONICS)) throw new TooBig('степень'); return Array(Number(e.p)).fill(g); });
      if (list.length > HARMONICS) throw new TooBig('степень');
      let sum = new Map([['', { c: Q1, name: 'cos', u: X.ZERO }]]);
      for (const g of list) {
        const next = new Map(), b = g.args[0];
        const put = (name, u, c) => { const k = name + X.key(u), old = next.get(k); next.set(k, { name, u, c: old ? X.qadd(old.c, c) : c }); };
        for (const { c, name, u } of sum.values()) {
          const h = X.qmul(c, X.HALF), plus = X.add(u, b), minus = X.sub(u, b);
          if (name === g.name) { put('cos', minus, h); put('cos', plus, name === 'cos' ? h : X.qneg(h)); } // cos·cos, sin·sin
          else { put('sin', plus, h); put('sin', minus, name === 'sin' ? h : X.qneg(h)); } // sin·cos, cos·sin
        }
        sum = next;
      }
      for (const { c, name, u } of sum.values()) r = X.add(r, X.scale(X.mul(rest, trig(name, u)), c));
    }
    return r;
  }
  // Углы кратны общему θ → { u: θ, n: Map(ключ угла → кратность) }
  function commonAngle(args) {
    const q = args.map((u) => X.ratOf(X.div(u, args[0])));
    if (!q.every((x) => x && x.p)) return null;
    const step = q.reduce((s, x) => Q(X.gcd(s.p * x.q, x.p * s.q), s.q * x.q)), n = q.map((x) => Number(X.qdiv(x, step).p));
    return n.some((k) => Math.abs(k) > 9) || n.every((k) => Math.abs(k) === 1) ? null : { u: X.scale(args[0], step), n: new Map(args.map((u, i) => [X.key(u), n[i]])) };
  }
  // sin nθ и cos nθ через sin θ и cos θ; квадрат функции name убираем
  function multiples(v, { u, n }, name) {
    const s = X.fnGen('sin', u), c = X.fnGen('cos', u), S = X.genPow(s), C = X.genPow(c);
    const lower = (w) => (name === 'cos' ? replaceSquares(w, c, s, 1, -1n) : replaceSquares(w, s, c, 1, -1n));
    return lower(X.mapGens(v, (g) => {
      if (g.kind !== 'f' || (g.name !== 'sin' && g.name !== 'cos')) return undefined;
      const k = n.get(X.key(g.args[0]));
      let [co, si] = [X.UNIT, X.ZERO];
      for (let i = Math.abs(k); i > 0; i--) [co, si] = [lower(X.sub(X.mul(co, C), X.mul(si, S))), lower(X.add(X.mul(si, C), X.mul(co, S)))];
      return g.name === 'cos' ? co : k < 0 ? X.neg(si) : si;
    }));
  }
  function rewrites(v) {
    const list = [];
    const all = X.gens(v).filter((g) => g.kind === 'f');
    const args = new Map();
    for (const g of all) if (A.TRIG.includes(g.name) || A.HYP.includes(g.name)) args.set(X.key(g.args[0]), g.args[0]);
    const f = (name, u) => X.genPow(X.fnGen(name, u));
    if (all.some((g) => ['tan', 'cot', 'sec', 'csc', 'tanh', 'coth', 'sech', 'csch'].includes(g.name))) {
      list.push(() => X.mapGens(v, (g) => {
        if (g.kind !== 'f') return undefined;
        const h = g.name.endsWith('h') ? 'h' : '', u = g.args[0];
        switch (h ? g.name.slice(0, -1) : g.name) {
          case 'tan': return X.div(f('sin' + h, u), f('cos' + h, u));
          case 'cot': return X.div(f('cos' + h, u), f('sin' + h, u));
          case 'sec': return X.inverse(f('cos' + h, u));
          case 'csc': return X.inverse(f('sin' + h, u));
          default: return undefined;
        }
      }));
    }
    for (const u of args.values()) {
      const sin = X.fnGen('sin', u), cos = X.fnGen('cos', u), sh = X.fnGen('sinh', u), ch = X.fnGen('cosh', u);
      const has = (g) => all.includes(g);
      if (has(cos)) list.push(() => replaceSquares(v, cos, sin, 1, -1n));
      if (has(sin)) list.push(() => replaceSquares(v, sin, cos, 1, -1n));
      if (has(ch)) list.push(() => replaceSquares(v, ch, sh, 1, 1n));
      if (has(sh)) list.push(() => replaceSquares(v, sh, ch, -1, 1n));
      for (const [s, c, t, ct] of [[sin, cos, 'tan', 'cot'], [sh, ch, 'tanh', 'coth']]) {
        const nm = X.content(v.n).m, dm = X.content(v.d).m;
        const at = (m, g) => m.find((x) => x.g === g)?.e;
        for (const [a, b, name] of [[s, c, t], [c, s, ct]]) {
          const p = at(nm, a), q = at(dm, b);
          if (p && q && X.qeq(p, q)) list.push(() => X.mul(X.mul(v, X.powRat(X.div(X.genPow(b), X.genPow(a)), p)), X.powRat(f(name, u), p)));
          if (q && !p && b === c && s === sin) list.push(() => X.mul(X.mul(v, X.genPow(b, q)), X.powRat(X.add(X.UNIT, X.powInt(f(t, u), 2n)), X.qmul(q, X.HALF))));
        }
      }
      const half = X.scale(u, X.HALF);
      if (args.has(X.key(half))) {
        list.push(() => X.mapGens(v, (g) => {
          if (g === sin) return X.scale(X.mul(f('sin', half), f('cos', half)), Q(2n));
          if (g === cos) return X.sub(X.scale(X.powInt(f('cos', half), 2n), Q(2n)), X.UNIT);
          return undefined;
        }));
      }
      const twice = X.scale(u, Q(2n));
      if (has(sin) && has(cos)) {
        const joined = X.scale(trig('sin', twice), X.HALF); // sin u·cos u → (sin 2u)/2 в каждом слагаемом
        const part = (P) => [...P.values()].reduce((r, t) => {
          const both = [sin, cos].every((g) => t.m.some((x) => x.g === g && X.qeq(x.e, Q1)));
          const x = X.fromPoly(X.poly(t.c, both ? t.m.filter((y) => y.g !== sin && y.g !== cos) : t.m));
          return X.add(r, both ? X.mul(x, joined) : x);
        }, X.ZERO);
        list.push(() => X.div(part(v.n), part(v.d)));
      }
      if (has(sin) || has(cos)) { // cos²u → (1 + cos 2u)/2: для cos²x − sin²x и 1 − 2sin²x
        list.push(() => squareTo(replaceSquares(v, sin, cos, 1, -1n), cos, X.scale(X.add(X.UNIT, trig('cos', twice)), X.HALF)));
      }
    }
    for (const g of all) { // arcsin x + arccos x = π/2
      const pair = { arccos: 'arcsin', arccot: 'arctan', arcsec: 'arccsc' }[g.name];
      if (pair && all.includes(X.fnGen(pair, g.args[0]))) list.push(() => X.mapGens(v, (h) => (h === g ? X.sub(X.scale(halfTurn(), X.HALF), f(pair, g.args[0])) : undefined)));
    }
    const circular = all.filter((g) => g.name === 'sin' || g.name === 'cos');
    if (circular.length > 1) {
      if (v.n.size + v.d.size <= 24) list.push(() => X.div(harmonics(v.n), harmonics(v.d))); // произведения → суммы: sin 3x·cos x − cos 3x·sin x = sin 2x
      const base = commonAngle([...new Map(circular.map((g) => [X.key(g.args[0]), g.args[0]])).values()]);
      if (base) list.push(() => multiples(v, base, 'cos'), () => multiples(v, base, 'sin')); // (sin 3x + sin x)/cos x = 2 sin 2x
    }
    const facts = all.filter((g) => g.name === 'fact');
    for (const a of facts) for (const b of facts) {
      const d = a !== b && X.ratOf(X.sub(a.args[0], b.args[0]));
      if (d && d.q === 1n && d.p > 0n && d.p <= 10n) {
        list.push(() => X.mapGens(v, (g) => {
          if (g !== a) return undefined;
          let r = X.genPow(b);
          for (let k = 1n; k <= d.p; k++) r = X.mul(r, X.add(b.args[0], X.rat(Q(k))));
          return r;
        }));
      }
    }
    return list;
  }
  const MAX_STATES = 60;
  function tidy(v) {
    if (!X.gens(v).some((g) => g.kind === 'f')) return v;
    const known = Calc.engine.angles.whole(v) || Calc.engine.angles.product(v);
    if (known) return known;
    let best = v, bestSize = size(v);
    const seen = new Set([X.key(v)]);
    let front = [v];
    for (let depth = 0; depth < 4 && front.length; depth++) {
      const next = [];
      for (const u of front) for (const f of rewrites(u)) {
        if (seen.size >= MAX_STATES) return best;
        let w;
        try { w = f(); } catch (e) { if (e instanceof TooBig || e instanceof Undefined || e instanceof Unsure) continue; throw e; }
        if (seen.has(X.key(w))) continue;
        seen.add(X.key(w));
        const s = size(w);
        if (s < bestSize - 1e-9) { best = w; bestSize = s; }
        next.push([s, w]);
      }
      front = next.sort((a, b) => a[0] - b[0]).slice(0, 6).map((x) => x[1]);
    }
    return best;
  }

  // ---- Начало расчёта ----

  // Основание, через которое удобно записать все логарифмы задачи: 'e' или целое число.
  function logUnit(ast) {
    const bases = [];
    let natural = false;
    A.some(ast, (n) => {
      if (n.t === 'log') {
        const r = A.rational(n.base);
        if (r && r.p > 0n && r.p !== r.q && (r.p === 1n || r.q === 1n) && r.p * r.q < 10n ** 9n) bases.push(r.p * r.q); else natural = true;
      }
      if ((n.t === 'fn' && (n.name === 'ln' || A.ARH.includes(n.name))) || n.t === 'diff' || n.t === 'int' || n.t === 'lim') natural = true;
      return false;
    });
    if (natural || !bases.length) return 'e';
    const roots = bases.map((b) => { // 8 → 2
      const f = X.factorInt(b), g = f.reduce((s, [, k]) => X.gcd(s, k), 0n);
      return f.reduce((s, [p, k]) => s * p ** (k / g), 1n);
    });
    return roots.every((r) => r === roots[0]) ? roots[0] : 'e';
  }
  const start = (ast, options = {}) => X.begin({ angle: options.angle === 'deg' ? 'deg' : 'rad', complex: !!options.complex, unit: logUnit(ast) });

  // ---- Порядок величины: для 2^100000 и 5000!, которые точно не показать ----

  const LN10 = Math.LN10;
  function magnitude(a) {
    const go = magnitude;
    const plain = () => {
      const r = Calc.core.numeric.estimate(a, {}, { angle: context.angle });
      if (!r || !Number.isFinite(r.v) || r.e > 1e-9 * Math.abs(r.v)) return null;
      return { s: Math.sign(r.v), log: Math.log10(Math.abs(r.v)) };
    };
    const small = plain();
    if (small && small.s) return small;
    switch (a.t) {
      case 'num': return a.v.length > 15 ? { s: 1, log: a.v.split('.')[0].length - 1 + Math.log10(Number(a.v[0] + '.' + a.v.replace('.', '').slice(1, 18))) } : small;
      case 'neg': { const x = go(a.x); return x && { s: -x.s, log: x.log }; }
      case 'abs': { const x = go(a.x); return x && { s: 1, log: x.log }; }
      case 'mul': { const l = a.args.map(go); return l.every(Boolean) ? { s: l.reduce((s, x) => s * x.s, 1), log: l.reduce((s, x) => s + x.log, 0) } : null; }
      case 'div': { const x = go(a.a), y = go(a.b); return x && y && y.s ? { s: x.s * y.s, log: x.log - y.log } : null; }
      case 'add': {
        const l = a.args.map(go);
        if (!l.every(Boolean)) return null;
        const top = Math.max(...l.map((x) => x.log)), sum = l.reduce((s, x) => s + x.s * 10 ** (x.log - top), 0);
        return Math.abs(sum) > 1e-4 ? { s: Math.sign(sum), log: top + Math.log10(Math.abs(sum)) } : null;
      }
      case 'pow': {
        const x = go(a.x), r = A.rational(a.n);
        const n = r ? { v: Number(r.p) / Number(r.q), e: 0 } : Calc.core.numeric.estimate(a.n, {}, { angle: context.angle });
        if (!x || !n || !Number.isFinite(n.v) || n.e * Math.abs(x.log) > 1e-8 || (x.s < 0 && !Number.isSafeInteger(n.v)) || !x.s) return null;
        const base = Calc.core.numeric.estimate(a.x, {}, { angle: context.angle }); // 1 + 10⁻¹⁵ известно в double с ошибкой, степень 10¹⁵ её раздует
        if (base && Number.isFinite(base.v) && (base.e / Math.abs(base.v)) * Math.abs(n.v) > 1e-7) {
          const p = Calc.core.precise(A.fn('ln', A.abs(a.x)), {}, { angle: context.angle, far: true }), log = p ? (p.v * n.v) / LN10 : NaN;
          return Math.abs(log) < 1e7 && x.s > 0 ? { s: 1, log } : null;
        }
        return { s: x.s < 0 && n.v % 2 ? -1 : 1, log: x.log * n.v };
      }
      case 'fact': {
        const n = Calc.core.numeric.value(a.x, {}, { angle: context.angle });
        if (!Number.isSafeInteger(n) || n < 100) return null;
        return { s: 1, log: (n * (Math.log(n) - 1) + Math.log(2 * Math.PI * n) / 2 + 1 / (12 * n) - 1 / (360 * n ** 3)) / LN10 }; // Стирлинг
      }
      default: return null;
    }
  }

  Calc.engine.evaluate = { toValue, start, tidy, turned: (name, c) => TURN[name](c), magnitude, power, log, call, halfTurn, splitTurn, harmonics, replaceSquares, commonAngle, multiples, Unsupported };
})();
