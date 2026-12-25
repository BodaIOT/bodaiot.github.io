'use strict';
// Узел int: неопределённый, определённый и несобственный интеграл. Первообразную ищет integral.js, здесь её проверяют,
// записывают и подставляют пределы. Набор tools передаёт calculus.js.
//
//   integrals.node(a, tools)          значение узла — AST. Неопределённый: первообразная + своя постоянная
//   integrals.answer(ast, node, tools) ответ задачи, в которой остались постоянные: … + C
//
// Определённый интеграл (числа в пределах и в функции). Отрезок режется в точках, где разрывается функция или первообразная
// (∫₀^2π dx/(2 + cos x): arctan(…tan(x/2)) рвётся в π), на куске значение F(q−) − F(p+). Затем каждый кусок сверяется с
// квадратурой. Предел F на краю бесконечен — интеграл расходится. Первообразной нет — квадратура двумя способами, ответ со знаком ≈.
//
// Буквы в пределах или в функции: F(b) − F(a) верно не при всех буквах (∫₁ˣ dt/t только при x > 0). Условие подбирается из границ,
// где особая точка входит в отрезок, и сверяется квадратурой на наборах чисел.
(function () {
  const { ast: A, numeric } = Calc.core;
  const X = Calc.engine.exact;
  const { evaluate, forms, derive, limit, approach, integral, rational } = Calc.engine;
  const { Q, HALF } = X;
  let T = null; // набор из calculus.js

  const has = (node, key) => A.freeVars(node).includes(key);
  const put = (node, key, at) => derive.replace(node, key, at);
  const zero = A.num(0);

  // ---- Запись суммы: слагаемые с одинаковыми функциями вместе, у каждого свой знаменатель ----

  function layout(v) {
    const groups = new Map(), special = (m) => m.filter(({ g }) => g.kind === 'f' || g.kind === 'w' || g.kind === 'a' || g.kind === 'u').map(({ g, e }) => `${g.id}^${e.p}/${e.q}`).join(' ');
    const wild = [...v.d.values()].some((t) => special(t.m)) && v.d.size > 1;
    if (wild || v.n.size > 60) return derive.show(v);
    for (const [k, t] of v.n) { const mark = special(t.m); if (!groups.has(mark)) groups.set(mark, new Map()); groups.get(mark).set(k, t); }
    const parts = [...groups.values()].map((P) => X.div(X.fromPoly(P), X.fromPoly(v.d)));
    const nodes = parts.flatMap((p) => { const s = derive.show(p); return s.t === 'add' ? s.args : [s]; });
    nodes.sort((a, b) => (a.t === 'neg') - (b.t === 'neg'));
    return nodes.length ? A.add(...nodes) : zero;
  }
  // ln(2|u|) → ln|u| и прочие постоянные слагаемые
  function trimmed(v, key) {
    const logs = X.mapGens(v, (g) => {
      if (g.kind !== 'f' || g.name !== 'log' || !derive.hasGen(g, key)) return undefined;
      const u = g.args[0], n = X.content(u.n), d = X.content(u.d), free = (m) => X.poly(X.Q1, m.filter((f) => !derive.hasGen(f.g, key)));
      return evaluate.log(X.div(u, X.div(X.mul(X.rat(n.c), X.fromPoly(free(n.m))), X.mul(X.rat(d.c), X.fromPoly(free(d.m))))));
    });
    const den = X.fromPoly(logs.d), top = new Map([...logs.n].filter(([, t]) => !X.isZero(derive.d(X.div(X.fromPoly(X.poly(t.c, t.m)), den), key)))); // и π·|x|/x: производная у них ноль
    return top.size === logs.n.size ? logs : X.make(top, logs.d);
  }
  // (2x + 3)⁵ → (2x + 3)⁶/12: степень линейного не раскрываем
  function linearPower(v, key) {
    if (!X.gens(v).every((g) => g.kind === 's') || derive.has(X.fromPoly(v.d), key)) return null;
    const { c, m, sums } = forms.factorPoly(v.n);
    if (sums.length !== 1 || sums[0][1] < 2n || m.some(({ g }) => derive.hasGen(g, key))) return null;
    const u = X.fromPoly(sums[0][0]), a = derive.d(u, key), k = sums[0][1] + 1n;
    if (X.isZero(a) || derive.has(a, key)) return null;
    const factor = X.div(X.scale(X.mul(X.rat(c), X.fromPoly(X.poly(X.Q1, m))), Q(1n, k)), X.mul(a, X.fromPoly(v.d)));
    const top = X.fromPoly(factor.n), bottom = X.fromPoly(factor.d), power = A.pow(forms.toAst(u), A.num(String(k)));
    const minus = X.leadSign(factor.n) < 0n, lead = forms.toAst(minus ? X.neg(top) : top), body = X.isOne(minus ? X.neg(top) : top) ? power : A.mul(lead, power);
    const node = X.isOne(bottom) ? body : A.div(body, forms.toAst(bottom));
    return minus ? A.neg(node) : node;
  }

  // ---- Первообразная ----

  const find = (v, key, own) => {
    const list = integral.find(v, key, { until: Math.min(T.C.until, performance.now() + 1500), nonzero: own, sign: (u) => { const s = T.signKnown(u); if (s) return s; throw new limit.Need(u); } });
    return list && T.settle(list.reduce(X.add, X.ZERO));
  };
  // Проверенная первообразная { node, v } или null. Знаки букв уже известны из разбора случаев либо бросается Need
  function primitive(f, key) {
    T.tick();
    const v = T.value(f), own = [];
    if (X.isZero(v)) return { node: zero, v };
    let F;
    try { F = find(v, key, own); } catch (e) { if (T.soft(e)) return null; throw e; }
    if (!F) return null;
    const keys = [...new Set([...A.freeVars(f), key])];
    const points = derive.envs(keys, T.C.given.map(({ v: u, s }) => T.positive(s > 0 ? u : X.neg(u))), 72), enough = Math.min(4, points.length);
    const tries = [() => ({ node: linearPower(v, key), v: F }), () => { const u = trimmed(steady(F, f, key, points), key); return { node: derive.polish(layout(u)), v: u }; }, () => { const u = trimmed(F, key); return { node: derive.polish(layout(u)), v: u }; }, () => { const u = trimmed(F, key); return { node: layout(u), v: u }; }, () => ({ node: layout(F), v: F })];
    for (const make of tries) {
      const r = guarded(make);
      if (r && r.node && derive.slope(r.node, f, key, { points, whole: true, enough }) === 'yes') { for (const u of own) if (X.isFree(u)) T.C.nonzero.push(u); return r; }
    }
    return null;
  }
  // |x + 1| → x + 1, если там, где есть сама функция, x + 1 > 0
  function steady(v, f, key, points) {
    const where = points.filter((env) => numeric.value(f, env) !== undefined);
    return X.mapGens(v, (g) => {
      if (g.kind !== 'a' || !derive.hasGen(g, key)) return undefined;
      const u = X.fromPoly(g.base), node = forms.toAst(u), s = new Set(where.map((env) => Math.sign(numeric.value(node, env) || 0)));
      return s.size === 1 && !s.has(0) && where.length > 5 ? X.scale(u, Q(BigInt([...s][0]))) : undefined;
    });
  }
  function guarded(f) { try { return f(); } catch (e) { if (T.soft(e) || e instanceof X.Undefined) return null; throw e; } }

  const constant = (i) => A.sym('constant', i);
  const constants = (node) => A.freeVars(node).filter((k) => k.startsWith('constant_'));

  function node(a, tools) {
    T = tools;
    const key = A.key(a.v), before = T.C.conditions.length, f = T.reduce(a.x);
    T = tools;
    if (A.some(f, (n) => n.t === 'const' && (n.name === 'inf' || n.name === 'i'))) throw new T.Stop('undefined');
    if (T.C.approx) throw T.failed();
    if (a.lo === undefined) {
      const exists = derive.dense(derive.envs([...new Set([...A.freeVars(f), key])], [], 72), f, key).some((env) => numeric.estimate(f, env));
      if (!exists) throw new T.Stop('undefined');
      const F = primitive(f, key);
      if (!F) throw T.failed();
      return A.add(F.node, constant(++T.C.constants));
    }
    if (constants(f).length) throw T.failed();
    const lo = T.reduce(a.lo), hi = T.reduce(a.hi);
    if (constants(A.add(lo, hi)).length) throw T.failed();
    for (const e of [lo, hi]) if (!T.isInf(e) && A.some(e, (n) => n.t === 'const' && n.name === 'inf')) throw new T.Stop('undefined');
    T.scoped(before, key, (c) => { // условие на x внутри ∫…dx обязано выполняться на всём отрезке
      const [p, q] = [lo, hi].map((e) => (T.isInf(e) ? at(e) : A.freeVars(e).length ? NaN : at(e)));
      if (A.freeVars(c).length > 1 || !(p !== q)) return false;
      const l = Math.max(Math.min(p, q), -1e3), h = Math.min(Math.max(p, q), 1e3);
      return Array.from({ length: 99 }, (_, i) => l + ((h - l) * (i + 0.5)) / 99).every((x) => numeric.holds(c, { [key]: x }));
    });
    if (has(lo, key) || has(hi, key)) return definite(put(f, key, A.sym('t', 9)), 't_9', lo, hi); // ∫₀ˣ x dx: связанная буква другая
    return definite(f, key, lo, hi);
  }
  const definite = (f, key, lo, hi) => {
    const letters = A.freeVars(f).filter((k) => k !== key).concat(A.freeVars(A.add(T.isInf(lo) ? zero : lo, T.isInf(hi) ? zero : hi)));
    if (!letters.length) return numbers(f, key, lo, hi);
    const absent = () => { // при каких-то буквах функции на отрезке нет вовсе
      const g = numeric.compile(f), envs = T.samples([...new Set(letters)]), end = (e, env) => (T.isInf(e) ? at(e) : numeric.value(e, env));
      return envs.filter((env) => { const [a, b] = [end(lo, env), end(hi, env)].sort((p, q) => p - q); return a === undefined || b === undefined || (a < b && gaps((x) => g({ ...env, [key]: x }) ?? NaN, a, b)); }).length / envs.length;
    };
    try { return lettered(f, key, lo, hi); } catch (e) {
      const diverges = e instanceof T.Stop && e.answer.kind === 'diverges', part = diverges ? absent() : 0;
      if (!part) throw e;
      if (part === 1) throw new T.Stop('undefined');
      if (new Set(letters).size > 1 || T.C.given.length) throw T.failed();
      throw new limit.Need(T.value(A.sym(...letters[0].split('_'))));
    }
  };

  // ---- Числовые пределы ----

  const at = (e) => (T.isInf(e) ? (e.t === 'neg' ? -Infinity : Infinity) : numeric.value(e));
  function numbers(f, key, lo, hi) {
    const a = at(lo), b = at(hi);
    if (a === undefined || b === undefined) throw new T.Stop('undefined');
    const g = numeric.compile(f), F1 = (x) => g({ [key]: x }) ?? NaN;
    if (a === b) { if (!Number.isFinite(a)) throw new T.Stop('undefined'); return zero; }
    if (a > b) { const r = numbers(f, key, hi, lo); return r.t === 'num' && r.v === '0' ? r : T.minus(r); }
    if (gaps(F1, a, b)) throw new T.Stop('undefined');
    const cuts = breaks(f, key, a, b);
    const F = cuts && attemptPieces(f, key, lo, hi, cuts, F1);
    if (F) return F;
    return byTable(f, key, lo, hi, F1) || approximate(f, key, lo, hi, cuts || [], F1);
  }
  // Функция не определена на целом отрезке, а не в отдельных точках
  function gaps(g, a, b) {
    const map = Number.isFinite(a) && Number.isFinite(b) ? (u) => a + (b - a) * u : Number.isFinite(a) ? (u) => a + u / (1 - u) : Number.isFinite(b) ? (u) => b - u / (1 - u) : (u) => Math.tan(Math.PI * (u - 0.5));
    let run = 0;
    for (let i = 0; i < 400; i++) { run = Number.isNaN(g(map((i + 0.4142135) / 400))) ? run + 1 : 0; if (run >= 2) return true; }
    return false;
  }

  // Нули выражений, при которых рвётся функция: знаменатели, аргументы ln и |…|, cos под тангенсом
  function suspects(node, key) {
    const list = [], push = (n) => { if (has(n, key) && !list.some((x) => A.equal(x, n))) list.push(n); };
    A.some(node, (n) => {
      if (n.t === 'div') push(n.b);
      else if (n.t === 'abs') push(n.x);
      else if (n.t === 'log') { push(n.x); if (has(n.base, key)) push(A.sub(n.base, 1)); }
      else if (n.t === 'pow') { const r = A.rational(n.n); if (!r || r.p < 0n || r.q !== 1n) push(n.x); }
      else if (n.t === 'root') push(n.x);
      else if (n.t === 'fn') {
        if (n.name === 'ln' || n.name === 'sign') push(n.x);
        else if (['tan', 'sec'].includes(n.name)) push(A.fn('cos', n.x));
        else if (['cot', 'csc'].includes(n.name)) push(A.fn('sin', n.x));
        else if (['coth', 'csch', 'arsech', 'arcsch', 'arcsec', 'arccsc'].includes(n.name)) push(n.x);
        else if (['artanh', 'arcoth'].includes(n.name)) push(A.sub(A.pow(n.x, 2), 1));
      }
      return false;
    });
    return list;
  }
  // Точки разрыва внутри (a; b) и на краях — точные AST по возрастанию; null — их бесконечно много или не найти
  function breaks(node, key, a, b) {
    const out = [], x = A.sym(...key.split('_')), eps = 1e-9 * Math.max(1, Number.isFinite(a) ? Math.abs(a) : 0, Number.isFinite(b) ? Math.abs(b) : 0);
    const add = (p) => { const v = numeric.value(p); if (v === undefined || v <= a + eps || v >= b - eps) return; if (!out.some((q) => Math.abs(q.v - v) < eps)) out.push({ v, node: p }); };
    for (const u of suspects(node, key)) {
      T.tick();
      if (!numeric.compile(u)) continue;
      const r = X.hold(() => Calc.engine.solve(A.rel('=', u, 0), { angle: 'rad' }));
      if (r.kind === 'none' || r.kind === 'undefined') continue;
      if (r.kind !== 'solutions') { if (touches(u, key, a, b)) return null; continue; }
      for (const s of r.main) {
        if (s.t !== 'rel' || A.key(s.l) !== A.key(x)) continue;
        const n = A.freeVars(s.r);
        if (!n.length) { add(s.r); continue; }
        if (n.length > 1 || !Number.isFinite(a) || !Number.isFinite(b)) { if (Number.isFinite(a) && Number.isFinite(b)) return null; if (n.length > 1 || endless(s.r, n[0], a, b)) return null; }
        const from = numeric.value(s.r, { [n[0]]: 0 }), step = numeric.value(s.r, { [n[0]]: 1 }) - from;
        if (!step || !Number.isFinite(step)) return null;
        const k = [(a - from) / step, (b - from) / step].sort((p, q) => p - q);
        if (!Number.isFinite(k[1] - k[0]) || k[1] - k[0] > 60) return null;
        for (let i = Math.floor(k[0]); i <= Math.ceil(k[1]); i++) add(simple(put(s.r, n[0], A.num(i))));
      }
    }
    return out.sort((p, q) => p.v - q.v);
  }
  const endless = () => true;
  const simple = (p) => guarded(() => forms.toAst(T.value(p))) || p;
  const touches = (u, key, a, b) => { const g = numeric.compile(u), l = Math.max(a, -50), h = Math.min(b, 50); let was = 0; for (let i = 1; i < 400; i++) { const v = g({ [key]: l + ((h - l) * i) / 400 }); if (v === undefined) continue; if (v === 0 || v * was < 0 || Math.abs(v) < 1e-6) return true; was = v; } return false; };

  // Модули и знаки на куске раскрываются по знаку в середине
  function opened(f, key, mid) {
    const go = (n) => {
      if (A.children(n).length) n = A.map(n, go);
      if ((n.t === 'abs' || (n.t === 'fn' && n.name === 'sign')) && has(n, key)) { const s = Math.sign(numeric.value(n.x, { [key]: mid })); if (s) return n.t === 'abs' ? (s > 0 ? n.x : A.neg(n.x)) : A.num(s); }
      return n;
    };
    return go(f);
  }

  // Сумма F(q−) − F(p+) по кускам; null — первообразной нет
  function attemptPieces(f, key, lo, hi, cuts, g) {
    const ends = [{ v: at(lo), node: lo }, ...cuts, { v: at(hi), node: hi }], modular = A.some(f, (n) => n.t === 'abs' || (n.t === 'fn' && n.name === 'sign'));
    let sum = X.ZERO, whole = null, diverges = false;
    const parts = [];
    for (let i = 0; i + 1 < ends.length; i++) {
      T.tick();
      const [p, q] = [ends[i], ends[i + 1]], own = modular ? opened(f, key, middle(p.v, q.v)) : f;
      const F = modular || !whole ? primitive(own, key) : whole;
      if (!F) return null;
      whole = F;
      const inner = breaks(F.node, key, p.v, q.v);
      if (!inner) return null;
      const row = [p, ...inner, q];
      for (let j = 0; j + 1 < row.length; j++) {
        const [l, r] = [row[j], row[j + 1]], top = edge(F, key, r, '-', ends.includes(r)), bottom = edge(F, key, l, '+', ends.includes(l));
        if (!checkPiece(F.node, key, l.v, r.v, g)) return null;
        if (!top || !bottom) { diverges = true; continue; }
        sum = X.add(sum, X.sub(top.v, bottom.v));
        parts.push([top, bottom]);
      }
    }
    if (diverges) throw new T.Stop('diverges');
    const out = guarded(() => derive.show(derive.best(sum))) || forms.toAst(sum), want = quadrature(g, ends), got = numeric.value(out);
    if (got === undefined || (want !== undefined && Math.abs(got - want) > 1e-5 * Math.max(Math.abs(want), size(g, ends)))) return null;
    return out;
  }
  const middle = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? a + (b - a) * 0.4871 : Number.isFinite(a) ? a + 1.3127 : Number.isFinite(b) ? b - 1.3127 : 0.3127);
  // Значение F у края: { v } или null (бесконечность или колебания — интеграл расходится)
  function edge(F, key, p, side, broken) {
    const infinite = T.isInf(p.node);
    if (!infinite) {
      const plain = guarded(() => derive.put(T.value(F.node), key, T.value(p.node)));
      const smooth = !broken || !suspects(F.node, key).some((u) => { const s = numeric.value(u, { [key]: p.v }); return s === undefined || Math.abs(s) < 1e-9; });
      if (plain && smooth && numeric.value(F.node, { [key]: p.v }) !== undefined) return { v: plain };
    }
    const r = T.limitAt(F.node, key, p.node, infinite ? 'both' : side);
    if (r.empty) throw T.failed();
    return r.v ? { v: r.v } : null;
  }
  // На внутренней части куска квадратура равна приросту F
  function checkPiece(F, key, a, b, g) {
    const l = Number.isFinite(a) ? a : Number.isFinite(b) ? b - 9 : -7, r = Number.isFinite(b) ? b : Number.isFinite(a) ? a + 9 : 8, w = r - l;
    const x = [l + 0.03 * w, l + 0.52 * w, r - 0.03 * w], G = numeric.compile(F), v = x.map((t) => G({ [key]: t }));
    if (v.includes(undefined)) return false;
    return [0, 1].every((i) => { const want = numeric.integral(g, x[i], x[i + 1]), got = v[i + 1] - v[i]; return want !== undefined && Math.abs(want - got) <= 1e-7 * Math.max(Math.abs(want), Math.abs(v[i]) * 1e-6, 1e-9) + 1e-12 * Math.abs(v[i]); });
  }
  // x/(eˣ − 1) у самого нуля в double даёт 0/0, и tanh-sinh, которому важны края, не сходится. Гаусс с делением пополам к краю не подходит
  const NODES8 = [0.1834346424956498, 0.525532409916329, 0.7966664774136267, 0.9602898564975363], WEIGHTS8 = [0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];
  function gauss(g, a, b) {
    const one = (l, r) => { const m = (l + r) / 2, h = (r - l) / 2; return NODES8.reduce((s, x, i) => s + WEIGHTS8[i] * (g(m - h * x) + g(m + h * x)), 0) * h; };
    let calls = 0, scale = Math.abs(one(a, b)) || 1e-9;
    const go = (l, r, whole, depth) => {
      const m = (l + r) / 2, p = one(l, m), q = one(m, r);
      if (++calls > 4000 || Number.isNaN(p + q)) return NaN;
      if (Math.abs(p + q - whole) <= 1e-12 * scale) return p + q;
      return depth > 24 ? NaN : go(l, m, p, depth + 1) + go(m, r, q, depth + 1);
    };
    const r = go(a, b, one(a, b), 0);
    return Number.isNaN(r) ? undefined : r;
  }
  function segment(g, a, b) {
    const r = numeric.integral(g, a, b);
    if (r !== undefined || (a === -Infinity && b === Infinity)) return r;
    if (Number.isFinite(a) && Number.isFinite(b)) return gauss(g, a, b);
    const near = a === -Infinity ? gauss(g, b - 1, b) : gauss(g, a, a + 1), far = near === undefined ? undefined : a === -Infinity ? numeric.integral(g, a, b - 1) : numeric.integral(g, a + 1, b);
    return far === undefined ? undefined : near + far;
  }
  function quadrature(g, ends) {
    let s = 0;
    for (let i = 0; i + 1 < ends.length; i++) { const r = segment(g, ends[i].v, ends[i + 1].v); if (r === undefined) return undefined; s += r; }
    return s;
  }
  const size = (g, ends) => quadrature((x) => Math.abs(g(x)), ends) || 1e-9;

  // ---- Без первообразной ----

  // ∫₀^∞ x^m·e^(−axⁿ) dx = Γ((m + 1)/n)/(n·a^((m+1)/n)), ∫₀^∞ sin(ax)/x dx = ±π/2
  function gamma(q) { // целые и половинные
    if (q.q === 1n) { let r = 1n; for (let i = 2n; i < q.p; i++) r *= i; return X.rat(Q(r)); }
    if (q.q !== 2n) return null;
    let v = X.powRat(X.genPow(X.constGen('pi')), HALF);
    for (let x = HALF; X.qcmp(x, q) < 0; x = X.qadd(x, X.Q1)) v = X.scale(v, x);
    return v;
  }
  function tableValue(f, key, lo, hi) { // значение exact.js или null; в пределах 0 и ±∞
    const from = T.isInf(lo) ? -1 : numeric.value(lo) === 0 ? 0 : null, v = T.value(f), x = rational.xOf(key);
    if (from === null || !T.isInf(hi) || hi.t === 'neg' || v.d.size !== 1) return null;
    const half = (w) => { // ∫₀^∞
      let sum = X.ZERO;
      const [below] = w.d.values();
      for (const t of w.n.values()) {
        const m = [...t.m, ...below.m.map(({ g, e }) => ({ g, e: X.qneg(e) }))], c = X.qdiv(t.c, below.c), own = m.filter(({ g }) => derive.hasGen(g, key)), rest = derive.monomial(c, m.filter((q) => !own.includes(q)));
        const power = own.find(({ g }) => g === x)?.e || X.Q0, other = own.filter(({ g }) => g !== x);
        if (other.length !== 1) return null;
        const { g, e } = other[0];
        if (g.kind === 'f' && g.name === 'sin' && X.qeq(e, X.Q1) && X.qeq(power, Q(-1n))) {
          const a = X.div(g.args[0], X.genPow(x));
          if (derive.has(a, key)) return null;
          sum = X.add(sum, X.mul(rest, X.scale(X.genPow(X.constGen('pi')), Q(BigInt(sign(a)), 2n))));
          continue;
        }
        if (g.kind !== 'w' || derive.has(g.base, key) || X.qcmp(power, Q(-1n)) <= 0) return null;
        const E = X.scale(X.mul(g.exp, evaluate.log(g.base)), X.qneg(e)), n = [1n, 2n, 3n, 4n].find((k) => !derive.has(X.div(E, X.powInt(X.genPow(x), k)), key));
        if (!n) return null;
        const a = X.div(E, X.powInt(X.genPow(x), n)), s = X.qdiv(X.qadd(power, X.Q1), Q(n)), G = gamma(s);
        if (!G) return null;
        if (sign(a) <= 0) throw new T.Stop('diverges');
        sum = X.add(sum, X.div(X.mul(rest, G), X.scale(X.powRat(a, s), Q(n))));
      }
      return sum;
    };
    const right = half(v);
    if (!right || from === 0) return right;
    const left = half(derive.put(v, key, X.neg(X.genPow(x))));
    return left && X.add(left, right);
  }
  const sign = (a) => { if (!X.isFree(a)) return X.sign(a); if (X.valueNonneg(a)) { T.C.nonzero.push(a); return 1; } const s = T.signKnown(a); if (s) return s; throw new limit.Need(a); };
  function byTable(f, key, lo, hi, g) {
    const v = guarded(() => tableValue(f, key, lo, hi));
    if (!v) return null;
    const node = derive.show(derive.best(v)), got = numeric.value(node), want = accurate(g, at(lo), at(hi), [])?.v;
    return want !== undefined && Math.abs(got - want) <= 1e-7 * Math.max(Math.abs(want), 1e-6) ? node : null;
  }

  // Квадратура двумя разными разбиениями; на бесконечности при колебаниях — суммы по полуволнам с ускорением
  function accurate(g, a, b, cuts) {
    const ends = [{ v: a }, ...cuts, { v: b }], one = quadrature(g, ends);
    if (one !== undefined) {
      const inner = [];
      for (let i = 0; i + 1 < ends.length; i++) inner.push(ends[i], { v: middle(ends[i].v, ends[i + 1].v) });
      const two = quadrature(g, [...inner, ends.at(-1)]);
      if (two !== undefined && Math.abs(one - two) <= 1e-9 * Math.max(Math.abs(one), size(g, ends) * 1e-2)) return { v: one, e: Math.abs(one - two) };
    }
    if (Number.isFinite(a) && Number.isFinite(b) && !cuts.length) return oscillating((t) => g(a + 1 / t) / (t * t), 1 / (b - a), 1 / (b - a), []); // sin(1/x)/x у нуля
    if (Number.isFinite(a) && b === Infinity) return oscillating(g, cuts.length ? cuts.at(-1).v : a, a, cuts);
    if (a === -Infinity && Number.isFinite(b)) return accurate((x) => g(-x), -b, Infinity, cuts.map((c) => ({ v: -c.v })).reverse());
    if (a === -Infinity && b === Infinity && !cuts.length) { const l = accurate(g, a, 0, []), r = accurate(g, 0, b, []); return l && r ? { v: l.v + r.v, e: l.e + r.e } : undefined; }
    return undefined;
  }
  function oscillating(g, from, a, cuts) {
    const roots = [];
    let x = from + 1, was = g(x);
    for (let i = 0; i < 60000 && roots.length < 44; i++) { // нули функции
      const y = x + 0.05, v = g(y);
      if (Number.isNaN(v)) return undefined;
      if (v * was < 0) { let l = x, r = y; for (let k = 0; k < 60; k++) { const m = (l + r) / 2; if (g(m) * was > 0) l = m; else r = m; } roots.push((l + r) / 2); }
      if (v) was = v;
      x = y;
    }
    if (roots.length < 44) return undefined;
    const start = quadrature(g, [{ v: a }, ...cuts, { v: roots[0] }]);
    if (start === undefined) return undefined;
    const waves = [];
    for (let i = 0; i + 1 < roots.length; i++) waves.push(numeric.integral(g, roots[i], roots[i + 1]));
    if (waves.includes(undefined) || waves.some((w, i) => i && w * waves[i - 1] >= 0) || Math.abs(waves.at(-1)) > 0.8 * Math.abs(waves[0])) return undefined;
    const speed = (skip) => { let s = 0, sums = []; waves.forEach((w, i) => { s += w; if (i >= skip) sums.push(s); }); while (sums.length > 1) sums = sums.slice(1).map((v, i) => (v + sums[i]) / 2); return sums[0]; };
    const [p, q] = [speed(8), speed(14)];
    return Math.abs(p - q) <= 1e-9 * Math.max(1e-3, Math.abs(start + p)) ? { v: start + q, e: Math.abs(p - q) } : undefined;
  }

  // Расходится ли: сравниваем с 1/|x − s| у особых точек и с 1/x на бесконечности
  function diverging(f, key, lo, hi, cuts) {
    const x = A.sym(...key.split('_')), spots = [];
    for (const p of [{ node: lo, sides: ['+'] }, ...cuts.map((c) => ({ node: c.node, sides: ['-', '+'] })), { node: hi, sides: ['-'] }]) for (const s of p.sides) spots.push({ node: p.node, s });
    for (const { node: p, s } of spots) {
      const infinite = T.isInf(p), weight = infinite ? x : A.sub(x, p);
      try {
        if (!infinite) { const own = T.limitAt(f, key, p, s); if (own.v || own.none) continue; }
        const r = T.limitAt(A.mul(f, weight), key, p, infinite ? 'both' : s);
        if (r.inf || (r.v && !X.isZero(r.v))) return true;
      } catch (e) { if (!(e instanceof T.Stop) && !T.soft(e)) throw e; }
    }
    return false;
  }
  function approximate(f, key, lo, hi, cuts, g) {
    if (diverging(f, key, lo, hi, cuts)) throw new T.Stop('diverges');
    const r = accurate(g, at(lo), at(hi), cuts);
    if (!r || !Number.isFinite(r.v) || Math.abs(r.v) > 1e15) throw T.failed();
    if (Math.abs(r.v) < 1e-12 * Math.max(1, size(g, [{ v: at(lo) }, ...cuts, { v: at(hi) }]))) return zeroBySymmetry(f, key, lo, hi);
    T.C.approx = true;
    return A.num(Math.abs(r.v) < 1e-5 ? r.v.toFixed(20) : r.v.toPrecision(16).includes('e') ? r.v.toFixed(6) : r.v.toPrecision(16));
  }
  // ∫₋₁¹ sin(x³) dx = 0: функция нечётная, отрезок симметричный
  function zeroBySymmetry(f, key, lo, hi) {
    const x = A.sym(...key.split('_')), even = T.isInf(lo) ? T.isInf(hi) : numeric.value(A.add(lo, hi)) === 0;
    if (!even || derive.same(f, A.neg(put(f, key, A.neg(x))), { points: derive.envs([key], [], 48) }) !== 'yes') throw T.failed();
    return zero;
  }

  // ---- Буквы в пределах или в функции ----

  function lettered(f, key, lo, hi) {
    if (!T.isInf(lo) && !T.isInf(hi) && A.equal(lo, hi)) return zero;
    const F = primitive(f, key);
    let v = null, tail = null;
    if (F) {
      const end = (e, side) => {
        const infinite = T.isInf(e), plain = infinite ? null : guarded(() => derive.put(T.value(F.node), key, T.value(e)));
        if (plain && !(A.freeVars(e).length === 0 && suspects(F.node, key).some((u) => { const w = guarded(() => T.value(put(u, key, e))); return !w || X.isZero(w); }))) return plain;
        const r = T.limitAt(F.node, key, e, infinite ? 'both' : side);
        if (r.empty) throw T.failed();
        if (!r.v) throw new T.Stop('diverges');
        return r.v;
      };
      const top = end(hi, '-'), bottom = end(lo, '+');
      v = X.sub(top, bottom);
      tail = { F: F.node, top: forms.toAst(top), bottom: forms.toAst(bottom) };
    } else v = guarded(() => tableValue(f, key, lo, hi));
    if (!v) throw T.failed();
    v = T.settle(v);
    for (const g of X.gens(v)) if (g.kind === 'f') for (const h of X.gens(g.args[0])) if (h.kind === 'a') { const u = X.fromPoly(h.base); if (A.freeVars(forms.toAst(u)).length === 1 && X.isZero(X.sub(X.mul(g.args[0], g.args[0]), X.UNIT))) throw new limit.Need(u); } // arcsin(a/|a|) = ±π/2
    const letters = A.freeVars(A.add(f, T.isInf(lo) ? zero : lo, T.isInf(hi) ? zero : hi)).filter((k) => k !== key);
    const list = guarded(() => T.writings(v)) || [forms.toAst(v)], envs = T.samples(letters, [], 48).slice(0, 40);
    for (const out of list) {
      const found = condition(f, key, lo, hi, out, envs, letters, tail);
      if (!found) continue;
      T.C.conditions.push(...found);
      A.some(out, (n) => { if (n.t === 'div' && A.freeVars(n.b).length) for (const u of n.b.t === 'mul' ? n.b.args : [n.b]) { const w = A.freeVars(u).length && u.t !== 'num' ? guarded(() => T.value(u.t === 'pow' ? u.x : u)) : null; if (w && X.isFree(w)) T.C.nonzero.push(w); } return false; }); // (1 − cos πa)/a при a ≠ 0
      return plainAbs(out, found);
    }
    throw T.failed();
  }
  // ln|x| при x > 0 → ln x
  const plainAbs = (node, list) => (A.children(node).length ? ((n) => (n.t === 'abs' && list.some((c) => { const p = guarded(() => T.positive(T.value(n.x))); return p && A.equal(p, c); }) ? n.x : n))(A.map(node, (x) => plainAbs(x, list))) : node);
  // Где F(b) − F(a) равно квадратуре: пустой список — везде, где интеграл существует, иначе самое слабое подходящее условие
  function condition(f, key, lo, hi, out, envs, letters, tail) {
    const g = numeric.compile(f), L = numeric.compile(T.isInf(lo) ? A.constant('inf') : lo), H = numeric.compile(T.isInf(hi) ? A.constant('inf') : hi), O = numeric.compile(out);
    const until = Math.min(T.C.until, performance.now() + (T.C.given.length ? 300 : 700)), rows = [];
    for (const env of envs) {
      if (performance.now() > until) break;
      const a = T.isInf(lo) ? at(lo) : L(env), b = T.isInf(hi) ? at(hi) : H(env), got = O(env);
      if (a === undefined || b === undefined) { if (got !== undefined) rows.push({ env, ok: false }); continue; }
      const h = (x) => g({ ...env, [key]: x }) ?? NaN;
      let want;
      if (tail && (T.isInf(lo) || T.isInf(hi))) { // хвост считаем по первообразной: её предел уже сверен, а ∫₂^∞ dx/(x·ln²x) квадратуре не даётся
        const G = (x) => numeric.value(tail.F, { ...env, [key]: x }) ?? NaN, far = (e, s, x) => numeric.value(e, env) * s - G(x) * s;
        const A1 = T.isInf(lo) ? (T.isInf(hi) ? -19.3 : b - 37.3) : a, B1 = T.isInf(hi) ? (T.isInf(lo) ? 23.7 : a + 37.3) : b;
        const rest = (T.isInf(hi) ? far(tail.top, 1, B1) : 0) + (T.isInf(lo) ? far(tail.bottom, -1, A1) : 0);
        want = measured(h, A1, B1);
        if (typeof want === 'number') want += rest;
        if (Number.isNaN(want)) continue;
      } else want = measured(h, a, b);
      if (want === null) continue;
      if (want === undefined) { if (got !== undefined && !unclear(h, a, b)) rows.push({ env, ok: false }); continue; }
      if (got === undefined) continue; // ответа здесь нет — это видно по его ОДЗ
      const off = Math.abs(got - want) / Math.max(Math.abs(want), 1e-6);
      if (off <= 1e-6 || off > 1e-3) rows.push({ env, ok: off <= 1e-6 }); // между ними — неточная квадратура
    }
    const good = rows.filter((r) => r.ok);
    if (good.length < Math.min(3, envs.length)) return null;
    if (good.length === rows.length) return [];
    const ends = [lo, hi].filter((e) => !T.isInf(e)), exprs = [];
    const push = (u) => { const v = guarded(() => T.value(u)); if (!v || !X.isFree(v) || exprs.some((q) => X.same(q, v) || X.same(q, X.neg(v)))) return; exprs.push(v); };
    A.some(f, (n) => { if (n.t === 'pow' && !has(n.n, key) && A.freeVars(n.n).length) push(A.add(n.n, 1)); return false; }); // xⁿ у нуля и на бесконечности: n + 1
    for (const u of suspects(f, key)) for (const s of spots(u, key)) ends.forEach((e) => push(A.sub(e, s)));
    for (const k of letters) push(A.sym(...k.split('_')));
    if (ends.length === 2) push(A.sub(hi, lo));
    for (const u of suspects(f, key)) ends.forEach((e) => push(put(u, key, e)));
    const single = exprs.slice(0, 10).flatMap((v) => [v, X.neg(v)]).map((v) => guarded(() => T.positive(v))).filter(Boolean);
    const pick = (sets) => sets.map((c) => { const own = rows.filter((r) => c.every((q) => numeric.holds(q, r.env))); return { c, n: own.length, fine: own.every((r) => r.ok) }; }).filter((q) => q.fine && q.n >= 3).sort((p, q) => q.n - p.n)[0];
    const pairs = single.flatMap((p, i) => single.slice(i + 1).map((q) => [p, q]));
    const best = pick(single.map((c) => [c])) || pick(pairs);
    return best ? best.c : null;
  }
  // Число, если две квадратуры согласны; undefined — не сошлась; null — сошлись плохо, судить нельзя (∫₁^∞ x^(−1,05) dx)
  function accurate2(h, a, b) {
    const one = numeric.integral(h, a, b);
    if (one === undefined || a === b) return one;
    const m = Number.isFinite(a) && Number.isFinite(b) ? a + (b - a) * 0.4871 : null, two = m === null ? numeric.integral(h, a, middle(a, b)) + numeric.integral(h, middle(a, b), b) : numeric.integral(h, a, m) + numeric.integral(h, m, b);
    return Math.abs(one - two) <= 1e-8 * Math.max(Math.abs(one), 1e-6) ? one : null;
  }
  function measured(h, a, b) {
    if (a === -Infinity && b === Infinity && unclear(h, a, b)) { const l = measured((x) => h(-x), 0, b), r = measured(h, 0, b); return l === undefined || r === undefined ? undefined : l === null || r === null ? null : l + r; }
    const w = b === Infinity && Number.isFinite(a) && unclear(h, a, b) ? oscillating(h, a, a, [])?.v : undefined;
    return w === undefined ? accurate2(h, a, b) : w;
  }
  // Квадратура не сошлась не из-за расходимости: колебания на бесконечности
  const unclear = (h, a, b) => (b === Infinity || a === -Infinity) && [11, 37, 91, 203].some((t) => [0.3, 0.9, 1.7, 8, 40].some((d) => { const x = b === Infinity ? t : -t; return h(x) * h(b === Infinity ? x + d : x - d) < 0; }));
  function spots(u, key) {
    const r = X.hold(() => Calc.engine.solve(A.rel('=', put(u, key, A.sym('x')), 0), { angle: 'rad' }));
    if (r.kind !== 'solutions' || !r.variable || A.key(r.variable) !== 'x') return [];
    return r.main.filter((s) => s.t === 'rel' && !r.integer.length).map((s) => s.r);
  }

  // ---- Ответ с постоянными ----

  function answer(ast, node, tools) {
    T = tools;
    const names = constants(node), taken = new Set(A.freeVars(ast));
    if (!names.length) return T.withConditions(T.result('value', { main: [node] }));
    const v = T.value(node), slopes = names.map((k) => derive.d(v, k));
    const single = !taken.has('C') && slopes.every((s) => X.ratOf(s) !== null);
    const free = names.map((_, i) => (names.length === 1 || single ? (taken.has('C') ? A.sym('C', i + 1) : A.sym('C')) : A.sym('C', i + 1)));
    const points = T.samples(A.freeVars(node), [], 96), good = (n) => derive.same(node, n, { points, enough: 3 }) === 'yes';
    if (single) {
      const rest = names.reduce((s, k) => put(s, k, zero), node), base = names.reduce((s, k) => derive.put(s, k, X.ZERO), v);
      const bare = ast.t === 'int' && node.t === 'add' ? A.add(...node.args.filter((x) => !constants(x).length)) : null;
      const list = [bare, guarded(() => derive.polish(layout(base))), guarded(() => layout(base)), ...(guarded(() => T.writings(base)) || [])].filter((n) => n && derive.same(rest, n, { points, enough: 3 }) === 'yes');
      if (!list.length) throw T.failed();
      const seen = [];
      for (const n of list) if (!seen.some((x) => forms.same(x, n))) seen.push(n);
      return T.withConditions(T.result('value', { main: [withC(seen[0], A.sym('C'))], alt: seen.slice(1, 3).filter((n) => derive.weigh(n) < 0.75 * derive.weigh(seen[0])).map((n) => withC(n, A.sym('C'))), constants: [A.sym('C')] }));
    }
    if (slopes.some((s) => names.some((k) => derive.has(s, k)))) throw T.failed(); // C в знаменателе или под функцией
    const out = [guarded(() => layout(v)), node].find((n) => n && good(n));
    if (!out) throw T.failed();
    return T.withConditions(T.result('value', { main: [names.reduce((n, k, i) => put(n, k, free[i]), out)], constants: free }));
  }
  const withC = (n, c) => (n.t === 'num' && n.v === '0' ? c : A.add(...(n.t === 'add' ? n.args : [n]), c));

  Calc.engine.integrals = { node, answer };
})();
