'use strict';
// Производные, интегралы и пределы: узлы diff, int и lim внутри любого выражения, уравнения или неравенства.
//
//   calculus.present(ast)           есть ли в дереве такие узлы
//   calculus.solve(ast, options)    результат (вид — в docs/ARCHITECTURE.md, раздел «Результат solve»)
//
// Ход решения: узлы заменяются своими значениями изнутри наружу (reduce), каждое сверено с самой функцией численно;
// то, что получилось, — обычное выражение или уравнение, его досчитывает evaluate или Calc.engine.solve.
//
// Углы. Внутри этих узлов всегда радианы. Если такой узел есть, вся задача переписывается в радианы (ast.toRadians) и ответ
// тоже в них: sin(30) + d/dx sin x в режиме deg это 1/2 + cos x. Так же читает узлы core.numeric.
//
// Постоянные. У каждого неопределённого интеграла своя: 2·∫x dx + ∫1 dx → x² + x + C, но ∫(∫x dx) dx → x³/6 + C₁x + C₂.
//
// Буквы. Если ответ зависит от знака буквы (∫₀^∞ e^(−ax) dx), limit бросает Need, и задача решается отдельно при a > 0, a = 0 и a < 0.
(function () {
  const { ast: A, numeric, precise } = Calc.core;
  const X = Calc.engine.exact;
  const { evaluate, forms, equation, derive, limit, approach } = Calc.engine;
  const { Q } = X;

  const LIMIT = 2600; // мс на задачу
  const MAX_ORDER = 60;
  const NODES = ['diff', 'int', 'lim'];
  const present = (ast) => A.some(ast, (n) => NODES.includes(n.t));

  const result = (kind, extra) => ({ kind, main: [], alt: [], complex: [], integer: [], exact: true, ...extra });
  class Stop extends Error { constructor(kind, extra) { super(kind); this.answer = result(kind, extra); } } // ответ всей задачи уже известен
  const failed = () => new Stop('failed');
  const soft = (e) => e instanceof limit.Hard || e instanceof X.TooBig || e instanceof X.Unsure || e instanceof evaluate.Unsupported || e instanceof RangeError;

  const INF = A.constant('inf');
  const isInf = approach.isInf;
  const infinite = (s) => (s < 0 ? A.neg(INF) : INF);
  const value = (ast) => { X.refresh(); return evaluate.toValue(ast); };
  const minus = (a) => (a.t === 'neg' ? a.x : A.neg(a));

  // ---- Запись ответа ----

  const polynomial = (v) => !!X.pconst(v.d) && X.gens(v).every((g) => !g.free || g.kind === 's');
  const summands = (a) => (a.t === 'div' ? summands(a.a) : a.t === 'neg' ? summands(a.x) : a.t === 'add' ? a.args.length : 1);
  // [главная запись, другие]: короче из двух — раскрытой и разложенной на множители
  function writings(v) {
    const same = (a, b) => derive.same(a, b, { points: derive.envs(A.freeVars(a), [], 96), enough: 3 }) === 'yes';
    const neat = (node) => { const p = node && derive.polish(node); return p && !A.equal(p, node) && same(node, p) ? p : node; };
    const list = [], push = (node) => { node = neat(node); if (node && !list.some((x) => forms.same(x, node))) list.push(node); };
    const short = derive.best(v), plain = derive.show(short), factored = tidyFactors(short);
    const expand = polynomial(short) ? summands(plain) <= 7 : !factored || derive.weigh(plain) <= derive.weigh(factored) + 0.5;
    if (expand || !factored) push(plain);
    push(factored);
    push(derive.show(v));
    return list.filter((node) => summands(node) <= 25);
  }
  function tidyFactors(v) { // разложение, если в нём нет корня в числителе при скобках в знаменателе
    if (X.content(v.n).m.some(({ e }) => e.q > 1n) && v.d.size > 1) return null;
    return forms.factored(v);
  }

  // ---- Задача ----

  let C = null; // { until, given: [{ v, s }], signs: Map, nonzero: [], conditions: [AST], constants: 0, approx }

  // Условия, при которых верен ответ: знаки букв из разбора случаев и то, на что делили
  function conditions() {
    const signs = C.given.filter((q) => !q.implied).map(({ v, s }) => positive(s > 0 ? v : X.neg(v)));
    const fixed = new Set(C.given.flatMap(({ v }) => [X.key(v), X.key(X.neg(v))]));
    const other = C.nonzero.filter((v) => X.isFree(v) && !fixed.has(X.key(v)));
    const list = other.length ? equation.conditions(other.map((v) => ({ op: '≠', v }))) : [];
    const all = [...signs, ...C.conditions];
    const implied = (c) => {
      const keys = A.freeVars(c), at = c.l.t === 'sym' ? numeric.value(c.r) : undefined;
      if (all.every((q) => q.op === '≠')) return false; // a ≠ 1/2 ничего не говорит об a = −1/2
      if (keys.length === 1 && at !== undefined) return !all.filter((q) => A.freeVars(q).join() === keys[0]).every((q) => numeric.holds(q, { [keys[0]]: at }));
      return dull(c);
    };
    const dull = (c) => !derive.envs(A.freeVars(A.system([c, ...all])), all, 200).some((env) => !numeric.holds(c, env)) && [0, 1, -1].every((a) => { const env = Object.fromEntries(A.freeVars(c).map((k) => [k, a])); return numeric.holds(c, env) || !all.every((q) => numeric.holds(q, env)); });
    for (const c of list) if (!all.some((x) => A.equal(x, c)) && !(all.length && implied(c))) all.push(c);
    return all;
  }
  function positive(v) { // v > 0 → a > 2
    const [k] = A.freeVars(forms.toAst(v)), line = linear(v, k);
    if (!line) return A.rel('>', forms.toAst(v), 0);
    return A.rel(line.up ? '>' : '<', line.node, forms.toAst(line.at));
  }
  function linear(v, key) { // v = p·a + q с числами → { node, at: −q/p, up }
    const keys = A.freeVars(forms.toAst(v));
    if (keys.length !== 1 || !X.pconst(v.d)) return null;
    const p = derive.d(v, key);
    if (X.isFree(p)) return null;
    const node = X.gens(v).find((g) => g.kind === 's').node;
    return { node, at: X.neg(X.div(derive.put(v, key, X.ZERO), p)), up: X.sign(p) > 0 };
  }
  // Известные знаки снимают модули: |a| → a при a > 0
  const settle = (v) => (C.given.length ? X.mapGens(v, (g) => {
    if (!g.free) return undefined;
    switch (g.kind) {
      case 'a': { const s = signKnown(X.fromPoly(g.base)); return s ? X.scale(X.fromPoly(g.base), Q(BigInt(s))) : undefined; }
      case 'f': return g.name === 'log' ? evaluate.log(settle(g.args[0])) : g.args.length === 1 ? evaluate.call(g.name, settle(g.args[0])) : undefined;
      case 'w': return evaluate.power(settle(g.base), settle(g.exp));
      default: return undefined;
    }
  }) : v);
  const signKnown = (v) => { const own = C.given.find((q) => X.same(q.v, v)); if (own) return own.s; const back = C.given.find((q) => X.same(q.v, X.neg(v))); return back ? -back.s : 0; };

  // Условия, появившиеся внутри узла, со связанной буквой key: снаружи они не видны. Должны выполняться там, где узел читает функцию
  function scoped(from, key, holds) {
    const own = C.conditions.slice(from).filter((c) => A.freeVars(c).includes(key));
    const zeros = C.nonzero.filter((v) => A.freeVars(forms.toAst(v)).includes(key));
    if (!own.every(holds) || !zeros.every((v) => holds(A.rel('≠', forms.toAst(v), 0)))) throw failed();
    C.nonzero = C.nonzero.filter((v) => !zeros.includes(v));
    C.conditions = C.conditions.filter((c, i) => i < from || !own.includes(c));
  }
  const samples = (keys, extra = [], count = 48) => derive.envs(keys, [...conditions(), ...extra], count);
  const tick = () => { X.refresh(); if (performance.now() > C.until) throw failed(); };

  // ---- Замена узлов ----

  function reduce(a) {
    switch (a.t) {
      case 'diff': return derivative(a);
      case 'int': return Calc.engine.integrals.node(a, tools);
      case 'lim': return limitOf(a);
      default: return A.children(a).length ? A.map(a, reduce) : a;
    }
  }

  // ---- Производная ----

  function derivative(a) {
    const order = A.rational(reduce(a.n)), key = A.key(a.v);
    if (!order || order.q !== 1n || order.p < 0n || order.p > BigInt(MAX_ORDER)) throw failed();
    const n = Number(order.p);
    const { ast, table } = present(a.x) ? hideIntegrals(a.x, key) : { ast: a.x, table: [] };
    if (!n) return reduce(a.x);
    const keys = [...new Set([...A.freeVars(ast), key])], points = derive.envs(keys, [], 72);
    if (!derive.dense(points, ast, key).some((env) => precise(ast, env))) throw table.length ? failed() : new Stop('undefined'); // производная от ничего
    let v = value(ast), node = ast;
    if (!table.length && !derive.has(v, key)) return A.num(0); // 0^(2/3)
    const extra = table.length ? new Map(table.map((j) => [X.symGen(j.sym), j.d])) : undefined;
    for (let i = 0; i < n; i++) {
      tick();
      const next = derive.d(v, key, extra);
      const better = polynomial(next) || table.length ? next : derive.best(next), shown = derive.show(better);
      if (!table.length && derive.slope(node, shown, key, { points, enough: Math.min(4, points.length) }) !== 'yes') throw failed();
      v = better; node = shown;
    }
    if (table.length) {
      if (n === 1 && !checkHidden(a, node, table, key)) throw failed();
      for (const j of table) if (A.freeVars(node).includes(A.key(j.sym))) node = derive.replace(node, A.key(j.sym), reduce(j.node));
      if (n > 1 && !checkHidden(a, node, [], key)) throw failed();
      return node;
    }
    C.last = { node, v };
    return node;
  }
  // d/dx от интеграла: сам интеграл становится буквой J, производная которой известна по формуле Лейбница
  function hideIntegrals(ast, key) {
    const table = [];
    const go = (a) => {
      if (a.t === 'int' && A.freeVars(a).includes(key)) {
        const own = A.key(a.v), f = reduce(a.x);
        let d = null;
        if (a.lo === undefined) { if (own === key) d = value(f); } else if (own === key || !A.freeVars(f).includes(key)) {
          const edge = (at) => { const e = reduce(at); return isInf(e) || !A.freeVars(e).includes(key) ? X.ZERO : X.mul(derive.put(value(f), own, value(e)), derive.d(value(e), key)); };
          d = X.sub(edge(a.hi), edge(a.lo));
        }
        if (d) { const sym = A.sym('J', table.length + 1); table.push({ sym, node: a, d }); return sym; }
      }
      if (NODES.includes(a.t)) return reduce(a);
      return A.children(a).length ? A.map(a, go) : a;
    };
    return { ast: go(ast), table };
  }
  // Интеграл считаем квадратурой, производную — разностью
  function checkHidden(a, node, table, key) {
    const order = Number(A.rational(a.n).p);
    if (order > 2) return false;
    let good = 0;
    for (const env of derive.envs([...new Set([...A.freeVars(a), key])], [], 60)) {
      const base = A.num((Math.abs(env[key]) * 0.9).toFixed(6)), from = env[key] < 0 ? A.neg(base) : base;
      const whole = (x) => (x.t === 'int' && x.lo === undefined ? A.int(whole(x.x), x.v, from, x.v) : A.children(x).length ? A.map(x, whole) : x);
      const f = numeric.compile(whole(a.x)), at = (x) => f({ ...env, [key]: x }) ?? NaN, x = env[key], h = 1e-2 * Math.max(1, Math.abs(x)) * (Math.abs(x) < 0.1 ? 0.3 : 1);
      const ratio = order === 1 ? (s) => (at(x + s) - at(x - s)) / (2 * s) : (s) => (at(x + s) - 2 * at(x) + at(x - s)) / (s * s);
      const p = [ratio(h), ratio(h / 2), ratio(h / 4)], q = [(4 * p[1] - p[0]) / 3, (4 * p[2] - p[1]) / 3], want = (16 * q[1] - q[0]) / 15;
      if (!Number.isFinite(want) || Math.abs(q[1] - q[0]) > 1e-4 * Math.max(1, Math.abs(want))) continue;
      const known = Object.fromEntries(table.map((j) => [A.key(j.sym), numeric.value(whole(j.node), env)])), r = numeric.value(node, { ...env, ...known });
      if (r === undefined || Math.abs(r - want) > 1e-5 * Math.max(1, Math.abs(want))) return false;
      if (++good >= 5) return true;
    }
    return good >= 3;
  }

  // ---- Предел ----

  function limitOf(a) {
    const key = A.key(a.v), before = C.conditions.length, f = reduce(a.x), to = reduce(a.to);
    scoped(before, key, (c) => { // верны вблизи точки
      const p = isInf(to) ? null : numeric.value(to), near = isInf(to) ? [1e2, 1e4, 1e6].map((x) => (to.t === 'neg' ? -x : x)) : [1e-2, 1e-4, 1e-6].flatMap((h) => (a.side === '+' ? [p + h] : a.side === '-' ? [p - h] : [p - h, p + h]));
      return A.freeVars(c).length === 1 && p !== undefined && near.every((x) => numeric.holds(c, { [key]: x }));
    });
    if (!isInf(to) && A.some(to, (n) => n.t === 'const' && n.name === 'inf')) throw new Stop('undefined');
    if (A.freeVars(to).includes(key)) throw failed();
    const r = limitAt(f, key, to, a.side);
    if (r.none) throw new Stop('nolimit', r.sides ? { sides: r.sides } : {});
    if (r.empty) throw new Stop('undefined');
    if (r.inf) return infinite(r.inf);
    if (!X.isFree(r.v)) C.last = null; else C.last = { node: r.node, v: r.v };
    return r.node;
  }
  // { v, node } | { inf } | { none, sides } | { empty }
  function limitAt(f, key, to, side) {
    const one = (s) => oneSide(f, key, to, s);
    if (isInf(to)) { const r = one(''); return r.wave ? { none: true } : r; }
    if (side !== 'both') { const r = one(side); return r.wave ? { none: true } : r; }
    const l = one('-'), r = one('+');
    if (l.empty) return r.wave ? { none: true } : r;
    if (r.empty) return l.wave ? { none: true } : l;
    if (l.wave || r.wave) return { none: true };
    if (l.inf && l.inf === r.inf) return l;
    if (l.v && r.v && equal(l, r)) return r;
    if (l.v && r.v) { const gap = X.sub(l.v, r.v); if (X.isFree(gap)) C.nonzero.push(gap); } // a·|x|/x: при a = 0 стороны совпадут
    const node = (q) => (q.inf ? infinite(q.inf) : q.node);
    return { none: true, sides: [node(l), node(r)] };
  }
  const equal = (a, b) => X.same(a.v, b.v) || derive.same(a.node, b.node, { points: samples(A.freeVars(A.add(a.node, b.node))) }) === 'yes';
  function oneSide(f, key, to, side) {
    tick();
    const letters = A.freeVars(A.add(f, isInf(to) ? A.num(0) : to)).filter((k) => k !== key), way = { to, side };
    const envs = () => { const list = samples(letters); return letters.length ? list.filter((_, i) => i % Math.max(1, Math.floor(list.length / 6)) === 0).slice(0, 6) : list; };
    // Функции рядом с точкой нет: ни при каких буквах или только при некоторых (√(ax) при x → ∞ и a < 0)
    const many = letters.length ? derive.dense(samples(letters), A.add(...letters.map((k) => A.sym(...k.split('_')))), letters[0]).slice(0, 40) : [{}];
    if (letters.length === 1) for (let i = -20; i <= 20; i++) { const env = { [letters[0]]: i / 8 + 0.013 }; if (conditions().every((c) => numeric.holds(c, env))) many.push(env); }
    const empties = [], start = performance.now();
    let seen = 0;
    for (const env of many) { if (performance.now() - start > 250) break; seen++; if (approach.confirm(f, key, way, { empty: true }, env, 60) === 'yes') empties.push(env); }
    if (empties.length && empties.length === seen && seen >= Math.min(many.length, 12)) return { empty: true };
    const whole = (r) => { // ответ верен не при всех буквах, а по нему самому этого не видно
      if (!empties.length || (r.v && empties.every((env) => numeric.value(r.node, env) === undefined))) return r;
      if (letters.length === 1 && !C.given.length) throw new limit.Need(value(A.sym(...letters[0].split('_'))));
      throw failed();
    };
    try { return whole(found(f, key, way, letters, envs, (v) => v)); } catch (e) { // sin²x + cos²x: сперва упростить
      if (!(e instanceof Stop) || e.answer.kind !== 'failed' || !A.some(f, (n) => n.t === 'fn')) throw e;
      let same = true;
      try { same = X.same(value(f), evaluate.tidy(value(f))); } catch (q) { if (!soft(q)) throw q; }
      if (same) throw e;
      return whole(found(f, key, way, letters, envs, evaluate.tidy));
    }
  }
  function found(f, key, way, letters, envs, prepare) {
    const { to, side } = way;
    let r;
    try {
      const signs = new Map(C.given.map(({ v, s }) => [X.key(v), s])), own = [];
      r = limit.find(prepare(value(f)), key, isInf(to) ? { inf: to.t === 'neg' ? -1 : 1 } : { v: value(to) }, side, { signs, nonzero: own, until: Math.min(C.until, performance.now() + 1500) });
      for (const v of new Map(own.map((u) => [X.key(u), u])).values()) if (X.isFree(v) && !needless(v, f, key, way, r)) C.nonzero.push(v);
    } catch (e) { if (soft(e)) throw failed(); throw e; }
    let claim = r;
    if (r.v) { const v = settle(r.v), [node] = X.isFree(v) ? writings(v) : [forms.toAst(evaluate.tidy(v))]; r = { v, node }; claim = { v: node }; }
    const list = [], start = performance.now();
    for (const env of envs()) { const spent = performance.now() - start; if (spent > 500 && list.length >= 3) break; if (spent > 1000) throw failed(); list.push(approach.confirm(f, key, way, claim, env, letters.length ? 250 : 400)); }
    if (list.includes('no') || list.filter((x) => x === 'yes').length < (letters.length ? 2 : 1)) throw failed();
    return r;
  }
  // Делили на букву, но ответ верен и там, где она ноль: условие не нужно
  function needless(v, f, key, way, r) {
    const letters = A.freeVars(forms.toAst(v));
    if (letters.length !== 1 || !r.v) return false;
    const line = linear(v, letters[0]);
    if (!line) return false;
    const env = Object.fromEntries(A.freeVars(f).filter((k) => k !== key).map((k, i) => [k, 1.7 + i])), at = numeric.value(forms.toAst(line.at));
    try { return approach.confirm(f, key, way, { v: forms.toAst(r.v) }, { ...env, [letters[0]]: at }, 60) === 'yes'; } catch (e) { if (soft(e) || e instanceof X.Undefined) return false; throw e; }
  }

  // ---- Выражение после замены ----

  // ∞ как число: 2·∞ + 1 = ∞, всё остальное не определено
  function extended(a) {
    const bad = new Stop('undefined'), sign = (x) => { const s = numeric.value(x); if (!s || A.freeVars(x).length) throw bad; return Math.sign(s); };
    const go = (x) => { // 0 — конечное выражение, ±1 — бесконечность
      if (!A.some(x, (n) => n.t === 'const' && n.name === 'inf')) return 0;
      switch (x.t) {
        case 'const': return 1;
        case 'neg': return -go(x.x);
        case 'add': { const list = x.args.map(go).filter(Boolean); if (new Set(list).size > 1) throw bad; return list[0]; }
        case 'mul': return x.args.reduce((s, q) => s * (go(q) || sign(q)), 1);
        case 'div': if (go(x.b)) throw bad; return go(x.a) * sign(x.b);
        case 'abs': go(x.x); return 1;
        default: throw bad;
      }
    };
    return go(a);
  }

  function once(ast) {
    const node = reduce(ast);
    if (ast.t === 'rel' || ast.t === 'system') return relation(ast, node);
    if (A.some(node, (n) => n.t === 'const' && n.name === 'inf')) return value1([infinite(extended(node))]);
    if (C.approx) {
      if (A.freeVars(node).length || C.constants) throw failed();
      const x = numeric.value(node), near = x === undefined ? null : forms.approx(x);
      if (!near) throw failed();
      return result('value', { main: [near], exact: false });
    }
    if (C.constants) return Calc.engine.integrals.answer(ast, node, tools);
    if (!A.freeVars(node).length) {
      const { trivial: _, ...r } = Calc.engine.solve(node, { angle: 'rad' });
      return withConditions(r);
    }
    const v = NODES.includes(ast.t) && C.last && C.last.node === node ? C.last.v : value(node);
    const list = writings(v).filter((x) => derive.same(node, x, { points: samples(A.freeVars(node), [], 96), enough: 3 }) === 'yes');
    if (!list.length) throw failed();
    return value1(list);
  }
  const withConditions = (r) => { const list = conditions(); return list.length && r.kind !== 'failed' ? { ...r, conditions: [...(r.conditions || []), ...list] } : r; };
  const value1 = ([main, ...alt]) => withConditions(result('value', { main: [main], alt }));

  // d/dx(x³) = 3: после замены это обычное уравнение. Корни вне области самой функции (ln x под производной) отбрасываем
  // ∫₁ˣ dt/t = 1: ln|x| = 1 только при x > 0, поэтому x = e
  function narrowed(r, letters) {
    const own = conditions().filter((c) => A.freeVars(c).some((k) => letters.includes(k)));
    if (!own.length || r.kind === 'none' || r.kind === 'failed') return r;
    const key = r.variable && A.key(r.variable);
    if (!own.some((c) => A.freeVars(c).includes(key))) return r; // условие на параметр останется у ответа
    if (letters.length > 1 || r.kind !== 'solutions' || r.integer.length || r.variables || r.when) throw failed();
    const good = (q) => own.every((c) => numeric.holds(c, { [key]: numeric.value(q.r) })), main = r.main.filter(good);
    C.given = []; C.conditions = []; C.nonzero = [];
    return main.length ? { ...r, main, alt: r.alt.filter(good) } : result('none', { variable: r.variable, real: true });
  }
  function relation(ast, node) {
    if (C.constants || C.approx || A.some(node, (n) => n.t === 'const' && n.name === 'inf')) throw failed();
    const r = narrowed(Calc.engine.solve(node, { angle: 'rad' }), A.freeVars(node));
    if (r.kind === 'failed') return r;
    const letters = A.freeVars(node);
    if (!letters.length) return withConditions(r);
    if (letters.length > 1 && A.freeVars(ast).some((k) => !letters.includes(k))) return withConditions(r);
    const domain = []; // внутри производной функция должна существовать
    A.some(ast, (n) => { if (n.t === 'diff' && !present(n.x)) domain.push(n.x); return false; });
    if (!domain.length) return withConditions(r);
    const fine = (env) => domain.every((f) => numeric.estimate(f, env));
    const narrower = derive.envs(letters, [], 96).some((env) => !fine(env) && numeric.estimate(node.t === 'rel' ? A.sub(node.l, node.r) : A.num(0), env));
    if (!narrower) return withConditions(r);
    if (r.kind === 'none') return withConditions(r);
    if (r.kind !== 'solutions' || r.integer.length || letters.length > 1 || r.variables || r.when) throw failed();
    const good = (q) => fine({ [letters[0]]: numeric.value(q.r) }), main = r.main.filter(good);
    if (main.length === r.main.length) return withConditions(r);
    return withConditions(main.length ? { ...r, main, alt: r.alt.filter(good) } : result('none', { variable: r.variable, real: true }));
  }

  // ---- Разбор случаев ----

  function attempt(ast, given, until, nested) {
    C = { until, given, signs: new Map(), nonzero: [], conditions: [], constants: 0, approx: false, last: null };
    evaluate.start(ast, { angle: 'rad' });
    X.context.unit = 'e';
    try { return once(ast); } catch (e) {
      if (e instanceof Stop) return withConditions(e.answer);
      if (e instanceof X.Undefined) return withConditions(result('undefined'));
      if (soft(e)) return result('failed');
      if (e instanceof limit.Need) return nested >= 2 ? result('failed') : split(ast, given, until, nested, e.v);
      throw e;
    }
  }
  // n + 1 < 0, а нужен знак n: он уже известен
  function implied(v, line, given) {
    if (!line || !given.length) return 0;
    let lo = -Infinity, hi = Infinity;
    for (const q of given) {
      const own = A.freeVars(forms.toAst(q.v)), l = own.length === 1 && A.key(line.node) === own[0] ? linear(q.v, own[0]) : null;
      if (!l) continue;
      const at = numeric.value(forms.toAst(l.at));
      if ((q.s > 0) === l.up) lo = Math.max(lo, at); else hi = Math.min(hi, at);
    }
    const z = numeric.value(forms.toAst(line.at));
    return z <= lo ? (line.up ? 1 : -1) : z >= hi ? (line.up ? -1 : 1) : 0;
  }
  const bad = (r) => r.kind === 'failed';
  const alike = (a, b) => a.kind === b.kind && a.main.length === b.main.length && a.main.every((x, i) => forms.same(x, b.main[i]))
    && !a.sides === !b.sides && (a.sides || []).every((x, i) => forms.same(x, b.sides[i])); // lim a/x: при a < 0 стороны меняются местами
  function split(ast, given, until, nested, v) {
    const [key] = A.freeVars(forms.toAst(v)), line = linear(v, key), known = implied(v, line, given);
    if (known) return attempt(ast, [...given, { v, s: known, implied: true }], until, nested);
    const plus = attempt(ast, [...given, { v, s: 1 }], until, nested + 1), less = attempt(ast, [...given, { v, s: -1 }], until, nested + 1);
    if (bad(plus) && bad(less)) return plus;
    if (bad(plus) || bad(less) || [plus, less].some((r) => r.kind === 'cases')) return bad(plus) || plus.kind === 'cases' ? (bad(less) || less.kind === 'cases' ? result('failed') : less) : plus;
    if (given.length || !line) return plus;
    const zero = attempt(derive.replace(ast, key, forms.toAst(line.at)), given, until, nested + 1);
    const at = A.rel('=', line.node, forms.toAst(line.at));
    const strip = (r) => { const at0 = given.filter((q) => !q.implied).length, rest = (r.conditions || []).filter((_, i) => i !== at0), { conditions: _, ...own } = r; return rest.length ? { ...own, conditions: rest } : own; };
    const rest0 = (r) => A.system(r.conditions || []), rest = (r) => rest0(strip(r));
    if (alike(plus, less) && A.equal(rest(plus), rest(less))) {
      const own = strip(plus);
      if (!bad(zero) && alike(plus, zero)) return own;
      return { ...own, conditions: [A.rel('≠', line.node, at.r), ...(own.conditions || [])] };
    }
    if (bad(zero) || zero.kind === 'cases') return plus;
    let list = [{ on: plus.conditions.slice(0, 1), result: strip(plus) }, { on: [at], result: zero }, { on: less.conditions.slice(0, 1), result: strip(less) }];
    // Расходится и при a = 0, и при a < 0: одна строка a ≤ 0
    const side = [0, 2].find((i) => ['>', '<'].includes(list[i].on[0]?.op) && alike(list[i].result, zero) && A.equal(rest0(list[i].result), rest0(zero)));
    if (side !== undefined) {
      const { on: [q], result: own } = list[side];
      list[side] = { on: [A.rel(`${q.op}=`, q.l, q.r)], result: own };
      list = [list[0], list[2]];
    }
    return result('cases', { variable: line.node, cases: line.up ? list : list.reverse() });
  }

  function solve(ast) {
    ast = A.toRadians(ast);
    evaluate.start(ast, { angle: 'rad' });
    return X.hold(() => attempt(ast, [], performance.now() + LIMIT, 0));
  }

  const tools = {
    A, X, get C() { return C; }, Stop, failed, soft, value, reduce, scoped, writings, samples, tick, settle, limitAt, infinite, isInf, conditions, withConditions, result, positive, linear, minus, signKnown,
  };
  Calc.engine.calculus = { solve, present };
})();
