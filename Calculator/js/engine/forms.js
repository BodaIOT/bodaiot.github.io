'use strict';
// Вид ответа: точное значение exact.js → AST, как его пишут в учебнике, и альтернативные формы.
//
//   forms.toAst(value, { decimal })  AST; decimal: коэффициенты конечными десятичными дробями, если это возможно
//   forms.factored(value)            AST разложения на множители или null, если раскладывать нечего
//   forms.factorPoly(P)              { c, m, sums: [[S, k], …] }: P = c·m·Π S^k для многочлена exact.js
//   forms.numberForms(q)             смешанное число и десятичная запись для дроби { p, q }
//   forms.decimal(q), forms.approx(x)  десятичная запись дроби и числа JS
//   forms.scientific(sign, log10)    1,267651·10^30
//   forms.dms(q)                     30,25 → 30°15′ или null, если не выходит целое число секунд
//   forms.same(a, b)                 одна и та же запись с точностью до порядка слагаемых и множителей
//
// Приближённое значение помечено на корне узла: { t: 'num', v: '0.866025', approx: true }. Интерфейс ставит
// перед ним ≈ (в x = … вместо знака равенства). Конструкторы и ast.map пометку не переносят.
//
// Правила записи: слагаемые по убыванию степеней, числа после букв, дробная степень как корень, отрицательных
// степеней нет, корни одной степени под одним знаком, 2ln 2 + ln 3 → ln 12, при двух слагаемых первым
// идёт положительное (1 − x, √2 − 1).
(function () {
  const A = Calc.core.ast;
  const X = Calc.engine.exact;
  const { Q, Q1, context } = X;
  const PLACES = 10; // конечную десятичную дробь длиннее округляем
  const DIGITS = 6;

  // ---- Логарифмы ----

  const isLog = (g) => g.kind === 'f' && g.name === 'log';
  const MAX_LOG = 10000n;
  // Собирает логарифмы чисел при одном и том же множителе: 2ln 2 + ln 3 → ln 12, 1 − lg 2 → lg 5, ln 2 + ln x → ln(2x).
  function joinLogs(P) {
    const groups = new Map();
    for (const t of P.values()) {
      const logs = t.m.filter(({ g }) => isLog(g));
      if (logs.length !== 1 || !X.qeq(logs[0].e, Q1)) continue;
      const rest = t.m.filter(({ g }) => !isLog(g)), k = X.pkey(X.poly(Q1, rest));
      if (!groups.has(k)) groups.set(k, { rest, numbers: [], others: [] });
      const q = X.ratOf(logs[0].g.args[0]);
      groups.get(k)[q ? 'numbers' : 'others'].push({ t, c: t.c, q, arg: logs[0].g.args[0] });
    }
    let out = P;
    for (const { rest, numbers, others } of groups.values()) {
      if (!numbers.length) continue;
      let constant = Q(0n);
      if (context.unit !== 'e') for (const t of P.values()) if (X.pkey(X.poly(Q1, t.m)) === X.pkey(X.poly(Q1, rest))) constant = t.c;
      const c0 = numbers.reduce((s, { c }) => Q(X.gcd(s.p * c.q, c.p * s.q), s.q * c.q), Q(0n));
      if (numbers.some(({ q, c }) => { const k = X.qdiv(c, c0).p; return (X.bits(q.p) + X.bits(q.q)) * Number(k < 0n ? -k : k) > 200; })) continue;
      const product = (unit) => numbers.reduce((s, { q, c }) => X.qmul(s, X.qpowInt(q, X.qdiv(c, unit).p)), Q1);
      let unit = c0, N = product(unit), shift = 0n;
      if (N.p < N.q) { unit = X.qneg(unit); N = product(unit); }
      if (constant.p !== 0n) { // 1 − lg 2 = lg 5
        for (const u of [c0, X.qneg(c0)]) {
          const M = product(u);
          const base = BigInt(context.unit);
          for (let k = 1n; k <= 6n && !shift && M.q > 1n; k++) {
            const moved = X.qmul(M, Q(base ** k)), left = X.qsub(constant, X.qmul(u, Q(k)));
            const closer = X.qcmp(X.qmul(left, left), X.qmul(constant, constant)) < 0;
            if (moved.q === 1n && moved.p > 1n && closer && left.p * constant.p >= 0n) { shift = k; unit = u; N = moved; }
          }
        }
      }
      if (N.p > MAX_LOG || N.q > MAX_LOG) continue;
      let next = new Map(out);
      const drop = (t) => { next = X.padd(next, X.poly(t.c, t.m), Q(-1n)); };
      numbers.forEach(({ t }) => drop(t));
      if (shift) next = X.padd(next, X.poly(X.qneg(X.qmul(unit, Q(shift))), rest));
      let c = unit, arg = X.rat(N);
      if (others.length === 1) { // ln 2 + ln x = ln(2x)
        const k = X.qdiv(unit, others[0].c);
        if (k.q === 1n && X.bits(N.p) * Math.abs(Number(k.p)) < 60) {
          drop(others[0].t);
          c = others[0].c; arg = X.scale(others[0].arg, X.qpowInt(N, k.p));
        }
      }
      const g = X.fnGen('log', arg);
      out = X.padd(next, X.poly(c, X.mmul(rest, [{ g, e: Q1 }])));
    }
    return out;
  }

  // ---- Одночлен ----

  function genAst(g) {
    switch (g.kind) {
      case 'p': return g.p < 0n ? A.neg(A.num(-g.p)) : A.num(g.p);
      case 'c': return A.constant(g.name);
      case 's': return g.node;
      case 'a': return A.abs(polyAst(g.base));
      case 'w': return A.pow(toAst(g.base), toAst(g.exp));
      case 'f': {
        const args = g.args.map((x) => toAst(x, { decimal: context.decimalArgs }));
        if (g.name === 'log') return context.unit === 'e' ? A.fn('ln', args[0]) : A.log(context.unit, args[0]);
        return g.name === 'fact' ? A.fact(args[0]) : g.name === 'pow' ? A.pow(...args) : A.fn(g.name, args[0]);
      }
      default: return polyAst(g.base);
    }
  }
  const RANK = { pi: 1, e: 1.5 };
  const MAX_ROOT = 12n; // 2^0,333333 остаётся степенью, а не корнем миллионной степени

  // Множители одночлена без коэффициента в порядке записи: π, корни из чисел, буквы, степени, функции, суммы.
  function pieces(m) {
    const out = [];
    const push = (rank, node, name = '') => out.push({ rank, node, name });
    const sums = new Map(); // основание → сумма показателей: e²·e^x → e^(x+2)
    const numeric = new Map(); // показатель → число: 2^x·3^x → 6^x
    for (const { g, e } of m) {
      if (g.kind !== 'w') continue;
      const q = X.ratOf(g.base);
      if (q && e.q === 1n && e.p > 0n) {
        const k = X.key(g.exp), old = numeric.get(k) || { base: Q1, exp: g.exp };
        numeric.set(k, { base: X.qmul(old.base, X.qpowInt(q, e.p)), exp: g.exp });
      } else {
        const k = X.key(g.base), old = sums.get(k) || { base: g.base, exp: X.ZERO };
        sums.set(k, { base: g.base, exp: X.add(old.exp, X.scale(g.exp, e)) });
      }
    }
    const modules = m.filter(({ g, e }) => g.kind === 'a' && X.qeq(e, Q1)); // |x|·|y| → |xy|
    if (modules.length > 1) {
      push(5.5, A.abs(polyAst(modules.reduce((P, { g }) => X.pmul(P, g.base), X.ONE))));
      m = m.filter((f) => !modules.includes(f));
    }
    for (const { base, exp } of numeric.values()) push(5, A.pow(toAst(X.rat(base)), toAst(exp)));
    const roots = new Map();
    for (const { g, e } of m) {
      if (g.kind === 'w') continue;
      const own = g.kind === 'p' ? null : sums.get(X.key(X.genPow(g)));
      if (own) { own.exp = X.add(own.exp, X.rat(e)); continue; }
      const rank = g.kind === 'c' ? RANK[g.name] : g.kind === 's' ? 4 : g.kind === 'f' ? 7 : g.kind === 'a' ? 5.5 : 8;
      const name = g.kind === 's' ? g.node.name + (g.node.sub || '') : g.kind === 'f' ? (A.TRIG.indexOf(g.name) + 1 || 9) + g.name : '';
      if (g.kind === 'p' && g.p === -1n) { push(3, A.constant('i')); continue; }
      if (e.q > MAX_ROOT) { push(g.free ? 6 : 2, A.pow(genAst(g), toAst(X.rat(e)))); continue; }
      const k = g.kind === 'r' ? 0n : X.qfloor(e), f = X.qsub(e, Q(k));
      if (k !== 0n) push(rank, k === 1n ? genAst(g) : A.pow(genAst(g), A.num(k)), name);
      if (f.p === 0n) continue;
      const base = X.polyPow(g.kind === 'r' ? g.base : X.genPoly(g), f.p);
      const old = roots.get(f.q);
      roots.set(f.q, old ? X.pmul(old, base) : base);
    }
    for (const { base, exp } of sums.values()) {
      const node = toAst(base), numericBase = !X.isFree(base);
      push(numericBase && !X.isFree(exp) ? 1.5 : 5, X.isOne(exp) ? node : A.pow(node, toAst(exp)));
    }
    for (const [q, P] of roots) push(X.pfree(P) ? 6 : 2, A.root(polyAst(P), A.num(q)));
    return out.map((x, i) => ({ ...x, i })).sort((a, b) => a.rank - b.rank || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.i - b.i));
  }

  const nodes = (m) => pieces(m).map((x) => x.node);
  const abs = (c) => (c.p < 0n ? X.qneg(c) : c);
  function termAst(c, m, decimal) { // c > 0
    const parts = nodes(m);
    if (decimal) return !parts.length || !X.qeq(c, Q1) ? A.mul(A.num(finite(c)), ...parts) : A.mul(...parts);
    const top = c.p !== 1n || !parts.length ? A.mul(A.num(c.p), ...parts) : A.mul(...parts);
    return c.q === 1n ? top : A.div(top, A.num(c.q));
  }

  // ---- Многочлен и дробь ----

  const hasRootOf = (P, m) => [...P.values()].some((t) => t.m.some(({ g, e }) => e.q !== 1n && m.some((f) => f.g === g)));
  // −4x³ + 3x остаётся по убыванию степеней, а 1 − x, √2 − 1 и y − x начинаются с положительного
  const powersOf = (t) => (t.m.length === 1 && t.m[0].g.kind === 's' ? t.m[0].g : null);
  function polyAst(P, decimal) {
    if (P.size === 0) return A.num(0);
    P = joinLogs(P);
    if (P.size > 1) { // x√(x+1) + √(x+1) → (x+1)√(x+1)
      const common = X.content(P).m.filter(({ g, e }) => g.free && g.kind !== 'w' && e.q !== 1n).map(({ g, e }) => ({ g, e: X.qsub(e, Q(X.qfloor(e))) }));
      const rest = common.length && !decimal ? X.pscale(P, Q1, X.minv(common)) : null;
      if (rest && !hasRootOf(rest, common)) {
        const minus = X.leadSign(rest) < 0n;
        const node = A.mul(polyAst(minus ? X.pscale(rest, Q(-1n)) : rest), ...nodes(common));
        return minus ? A.neg(node) : node;
      }
    }
    const terms = X.sorted(P);
    const oneLetter = powersOf(terms[0]) && powersOf(terms[0]) === powersOf(terms[1] || terms[0]);
    if (terms[0].c.p < 0n && !oneLetter && (terms.length === 2 || !X.pfree(P))) {
      const i = terms.findIndex((t) => t.c.p > 0n);
      if (i > 0) terms.unshift(...terms.splice(i, 1));
    }
    return A.add(...terms.map((t) => { const node = termAst(abs(t.c), t.m, decimal); return t.c.p < 0n ? A.neg(node) : node; }));
  }

  const single = (P) => (P.size === 1 ? [...P.values()][0] : null);
  // e^x/e² → e^(x−2), xⁿ/x → x^(n−1): переносит в числитель степени с тем же основанием
  function moveUp(n, d) {
    const a = single(n), b = single(d);
    if (!a || !b) return [n, d];
    const bases = (m, symbolic) => m.filter(({ g }) => symbolic === (g.kind === 'w') && g.kind !== 'p').map(({ g }) => X.key(g.kind === 'w' ? g.base : X.genPow(g)));
    const powers = [...bases(a.m, true), ...bases(b.m, true)], plain = [...bases(a.m, false), ...bases(b.m, false)];
    const up = b.m.filter(({ g }) => {
      if (g.kind === 'p') return false;
      const k = X.key(g.kind === 'w' ? g.base : X.genPow(g));
      if (g.kind === 'w' && X.ratOf(g.base)) return false;
      return g.kind === 'w' ? bases(a.m, true).includes(k) || plain.includes(k) : powers.includes(k);
    });
    if (!up.length) return sameExponent(a, b) || [n, d];
    const m = X.mmul(a.m, X.minv(up));
    const P = new Map([['', { c: a.c, m }]]);
    return [P, X.pscale(d, Q1, X.minv(up))];
  }

  // 2^x/3^x → (2/3)^x
  function sameExponent(a, b) {
    const numeric = (m) => m.filter(({ g, e }) => g.kind === 'w' && X.ratOf(g.base) && e.q === 1n);
    const up = numeric(a.m), down = numeric(b.m);
    const exp = up[0]?.g.exp;
    if (!exp || !down.length || ![...up, ...down].every(({ g }) => X.same(g.exp, exp))) return null;
    const product = (list) => list.reduce((s, { g, e }) => X.qmul(s, X.qpowInt(X.ratOf(g.base), e.p)), Q1);
    const g = X.powGen(X.rat(X.qdiv(product(up), product(down))), exp);
    return [X.poly(a.c, X.mmul(a.m.filter((f) => !up.includes(f)), [{ g, e: Q1 }])), X.poly(b.c, b.m.filter((f) => !down.includes(f)))];
  }

  function toAst(v, { decimal = false } = {}) {
    if (X.isZero(v)) return A.num(0);
    let [n, d] = moveUp(v.n, v.d);
    const den = X.pconst(d);
    if (decimal && den && [...n.values()].every((t) => finite(X.qdiv(t.c, den)) !== null)) {
      return polyAst(new Map([...n].map(([k, t]) => [k, { c: X.qdiv(t.c, den), m: t.m }])), true);
    }
    const minus = (P) => new Map([...P].map(([k, t]) => [k, { c: X.qneg(t.c), m: t.m }]));
    n = joinLogs(n); d = joinLogs(d);
    if (X.leadSign(d) < 0n) { n = minus(n); d = minus(d); } // после объединения логарифмов знак мог смениться
    const negative = [...n.values()].every((t) => t.c.p < 0n);
    if (den && den.p > 1n && n.size > 1 && [...n.values()].some((t) => t.m.some(({ g }) => g.kind !== 'p')) && [...n.values()].some((t) => t.c.p % den.p === 0n)) {
      return polyAst(new Map([...n].map(([k, t]) => [k, { c: X.qdiv(t.c, den), m: t.m }]))); // x + π/3, а не (3x + π)/3
    }
    if (den && den.p === 1n) return n.size === 1 && negative ? A.neg(polyAst(minus(n))) : polyAst(n);
    if (!negative) { const top = polyAst(n); return top.t === 'neg' ? A.neg(A.div(top.x, polyAst(d))) : A.div(top, polyAst(d)); }
    if (d.size === 2 && [...d.values()].some((t) => t.c.p < 0n)) return A.div(polyAst(minus(n)), polyAst(minus(d))); // −1/(x−1) → 1/(1−x)
    return A.neg(A.div(polyAst(minus(n)), polyAst(d)));
  }

  // ---- Разложение на множители ----

  const plain = (P) => P.size > 1 && P.size <= 30 && [...P.values()].every((t) => X.bits(t.c.p) < 60 && t.m.every(({ g, e }) => g.kind !== 'p' && e.q === 1n && e.p <= 20n));
  // P = c·m·Π Sᵢ^kᵢ; проверено точным перемножением
  function factorPoly(P) {
    const { c, m } = X.content(P);
    const s = X.leadSign(P);
    const rest = X.pscale(P, X.qdiv(Q(s), c), X.minv(m));
    const base = { c: X.qmul(c, Q(s)), m, sums: rest.size > 1 ? [[rest, 1n]] : [] };
    if (!plain(rest)) return base;
    const gens = X.gens(X.fromPoly(rest));
    if (gens.length > 4) return base;
    // много букв и высокая степень: разложение заняло бы секунды
    if (gens.length > 2 && rest.size > (gens.length > 3 ? 6 : 8) && Math.max(...[...rest.values()].map((t) => t.m.reduce((s, f) => s + Number(f.e.p), 0))) > 8) return base;
    const names = gens.map((g, i) => A.sym('t', i + 1));
    const back = new Map(names.map((n, i) => [X.symGen(n), gens[i]]));
    const node = A.add(...[...rest.values()].map((t) => A.mul(A.num(t.c.p), ...t.m.map(({ g, e }) => A.pow(names[gens.indexOf(g)], A.num(e.p))))));
    const answer = Calc.engine.cas.expression('factor', node);
    if (!answer) return base;
    const sums = [];
    let product = X.UNIT;
    try {
      (function walk(a, k) {
        if (a.t === 'mul') { a.args.forEach((x) => walk(x, k)); return; }
        const n = a.t === 'pow' && A.rational(a.n);
        if (n && n.q === 1n && n.p > 0n) { walk(a.x, k * n.p); return; }
        if (a.t === 'neg') { walk(a.x, k); if (k % 2n) product = X.neg(product); return; }
        const v = X.mapGens(Calc.engine.evaluate.toValue(a), (g) => (back.has(g) ? X.genPow(back.get(g)) : undefined));
        if (v.d !== X.ONE) throw new X.Unsure('дробный множитель');
        product = X.mul(product, X.powInt(v, k));
        const { c: vc } = X.content(v.n), vs = X.leadSign(v.n);
        if (v.n.size > 1 || !X.pconst(v.n)) sums.push([X.pscale(v.n, X.qdiv(Q(vs), vc)), k]);
      })(answer, 1n);
      if (!X.same(product, X.fromPoly(rest))) return base;
      // множители приведены к единичному содержанию, поэтому отличаются от rest самое большее знаком
      const check = sums.reduce((p, [S, k]) => X.mul(p, X.powInt(X.fromPoly(S), k)), X.UNIT);
      const sign = X.same(check, X.fromPoly(rest)) ? 1n : X.same(X.neg(check), X.fromPoly(rest)) ? -1n : 0n;
      return sign ? { c: X.qmul(base.c, Q(sign)), m, sums } : base;
    } catch (e) {
      if (e instanceof X.TooBig || e instanceof X.Unsure || e instanceof X.Undefined) return base;
      throw e;
    }
  }
  const total = ({ sums, m, c }) => sums.reduce((s, [, k]) => s + Number(k), 0) + (m.length ? 1 : 0) + (c.p === 1n || c.p === -1n ? 0 : 1);

  function factored(v) {
    if (v.n.size === 0 || (v.n.size === 1 && v.d.size === 1)) return null;
    const [n, d] = [factorPoly(v.n), factorPoly(v.d)];
    if ([n, d].some((f) => f.sums.some(([S]) => hasRootOf(S, f.m)))) return null; // x² + x^(5/4)
    if (!((n.sums.length && total(n) > 1) || (d.sums.length && total(d) > 1))) return null;
    // x − 1 раньше x + 1, короткие множители раньше длинных
    const rank = ([S]) => { const last = X.sorted(S).at(-1), first = X.sorted(S)[0]; return [first.m.reduce((s, { e }) => s + Number(e.p), 0), S.size, last.m.length ? 0 : Number(last.c.p) < 0 ? 0 : 1, Math.abs(Number(last.c.p))]; };
    const order = (a, b) => { const [x, y] = [rank(a), rank(b)]; for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
    let minus = (n.c.p < 0n) !== (d.c.p < 0n);
    if (minus) { // −(x−2)(x+2) → (2−x)(x+2)
      const f = [...n.sums, ...d.sums].find(([S, k]) => k % 2n && S.size === 2 && [...S.values()].some((t) => t.c.p < 0n));
      if (f) { f[0] = X.pscale(f[0], Q(-1n)); minus = false; }
    }
    const build = ({ c, m, sums }) => {
      const first = c.p === 1n || c.p === -1n ? [] : [A.num(abs(c).p)];
      const list = pieces(m), side = (last) => list.filter((x) => (x.rank === 6) === last).map((x) => x.node); // (x+1)√x
      return A.mul(...first, ...side(false), ...sums.sort(order).map(([S, k]) => (k === 1n ? polyAst(S) : A.pow(polyAst(S), A.num(k)))), ...side(true));
    };
    const top = build(n), bottom = build(d);
    const node = bottom.t === 'num' && bottom.v === '1' ? top : A.div(top, bottom);
    return minus ? A.neg(node) : node;
  }

  // ---- Числа ----

  const signed = (minus, text) => (minus ? A.neg(A.num(text)) : A.num(text));
  const point = (digits, k) => { // целое digits · 10^−k
    const s = digits.padStart(k + 1, '0');
    return k ? `${s.slice(0, -k)}.${s.slice(-k)}`.replace(/\.?0+$/, '') : s;
  };
  function finite(q) { // конечная десятичная запись |q| не длиннее PLACES знаков или null
    let k = 0, d = q.q;
    while (d % 10n === 0n) { d /= 10n; k++; }
    while (d % 2n === 0n) { d /= 2n; k++; }
    while (d % 5n === 0n) { d /= 5n; k++; }
    if (d !== 1n || k > PLACES) return null;
    const p = q.p < 0n ? -q.p : q.p;
    return point(String((p * 10n ** BigInt(k)) / q.q), k);
  }
  const mark = (node) => Object.assign(node, { approx: true });
  function scientific(s, log) { // s·10^log; у огромных порядков меньше верных цифр
    const digits = Math.max(1, Math.min(DIGITS, Math.floor(14 - Math.log10(Math.abs(log) + 1))));
    let k = Math.floor(log), m = (10 ** (log - k)).toFixed(digits);
    if (m.startsWith('10')) { k++; m = (1).toFixed(digits); }
    m = m.replace(/\.?0+$/, '');
    const ten = A.pow(10, k), node = m === '1' ? ten : A.mul(A.num(m), ten);
    return mark(s < 0 ? A.neg(node) : node);
  }
  function approx(x) {
    const a = Math.abs(x);
    if (!Number.isFinite(x)) return null;
    if (a !== 0 && (a < 1e-6 || a >= 1e15)) return scientific(Math.sign(x), Math.log10(a));
    const places = a >= 1e-3 || a === 0 ? DIGITS : DIGITS - 1 - Math.floor(Math.log10(a));
    const s = a.toFixed(Math.min(places, Math.max(0, 14 - Math.floor(Math.log10(a || 1)))));
    return mark(signed(x < 0, s.includes('.') ? s.replace(/\.?0+$/, '') : s));
  }
  // log₁₀ целого числа любой длины
  const log10 = (n) => { const s = String(n); return s.length - 1 + Math.log10(Number(s[0] + '.' + (s.slice(1, 18) || '0'))); };
  function decimal(q) {
    const s = finite(q), p = q.p < 0n ? -q.p : q.p;
    if (s !== null && s.length <= 30) return signed(q.p < 0n, s);
    const log = log10(p) - log10(q.q);
    if (log < -3 || log >= 15) return log < -6 || log >= 15 ? scientific(q.p < 0n ? -1 : 1, log) : approx(Number(q.p) / Number(q.q));
    const scale = 10n ** BigInt(DIGITS); // округление без double
    return mark(signed(q.p < 0n, point(String((2n * p * scale + q.q) / (2n * q.q)), DIGITS)));
  }
  function mixed(q) {
    const p = q.p < 0n ? -q.p : q.p;
    if (q.q === 1n || p < q.q) return null;
    const node = A.mixed(A.num(p / q.q), A.num(p % q.q), A.num(q.q));
    return q.p < 0n ? A.neg(node) : node;
  }
  function numberForms(q) {
    if (q.q === 1n) return X.bits(q.p) > 53 ? [decimal(q)].filter((x) => x.approx) : [];
    return [mixed(q), decimal(q)].filter(Boolean);
  }
  function dms(q) {
    const p = (q.p < 0n ? -q.p : q.p) * 3600n;
    if (p % q.q) return null;
    const total = p / q.q, [d, m, s] = [total / 3600n, (total / 60n) % 60n, total % 60n];
    const node = s ? A.deg(A.num(d), A.num(m), A.num(s)) : m ? A.deg(A.num(d), A.num(m)) : A.deg(A.num(d));
    return q.p < 0n ? A.neg(node) : node;
  }

  // ---- Сравнение записей ----

  function canon(a) {
    if (a.t === 'num') return a.v.replace(/^0+(?=\d)/, '');
    if (a.t === 'fn' && a.name === 'exp') return canon(A.pow(A.constant('e'), a.x));
    const parts = A.children(a).map(canon);
    if (a.t === 'add' || a.t === 'mul') parts.sort();
    return `${a.t}${a.name || ''}${a.sub ? '_' + a.sub : ''}${a.op || ''}(${parts.join(',')})`;
  }
  const same = (a, b) => canon(a) === canon(b);

  Calc.engine.forms = { toAst, factored, factorPoly, numberForms, decimal, approx, scientific, log10, mixed, dms, finite, same };
})();
