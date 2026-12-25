'use strict';
// Системы: несколько уравнений и неравенств.
//
//   system.definite(rel, { angle })  одно уравнение вида «сумма квадратов» или null
//   system.solve(ast, { angle })   результат (вид — в docs/ARCHITECTURE.md, раздел «Результат solve»)
//
// Какие буквы неизвестные: все, если букв не больше, чем уравнений. Иначе x, y, z (и с индексами), а если их меньше,
// чем уравнений, то ещё и следующие по алфавиту; остальные буквы параметры. Если после исключения неизвестных осталось
// уравнение на одни параметры (x + y = 3; a = 2), неизвестными становятся все буквы.
//
// Ход решения (go): уравнения приводим к числителям, раскладываем на множители (каждый множитель — своя ветка) и
// по одному исключаем неизвестные: линейные системы методом Гаусса, дальше уравнение с одной неизвестной
// (equation.items), подстановка, замена 2^x, √x, 1/x, sin x… новой буквой, результант. Шаг может добавить
// посторонние решения, но не потерять настоящие; если это не доказано, бросаем Hard, и ответ failed.
// Затем каждое решение подставляется во все исходные строки, а метод Ньютона из многих точек ищет пропущенные:
// нашёл хоть одно — failed.
//
// Решение внутри: { b: Map(буква → { v, approx }), c: [{ op, v }] }: v — значение exact.js от свободных неизвестных,
// параметров и букв серий, c — условия. Неизвестной без записи в b можно взять любое значение.
(function () {
  const { ast: A, numeric } = Calc.core;
  const X = Calc.engine.exact;
  const { evaluate, forms, roots, equation, inequality } = Calc.engine;
  const { Q, Q1 } = X;
  const { Hard, soft, number, near, tick } = equation;
  const { result, replace, verdict } = inequality;

  class OnlyParameters extends Error {} // осталось уравнение на одни параметры
  const MAX_DEPTH = 24;
  const MAX_SOLUTIONS = 40;
  const SERIES = ['k', 'n', 'm', 'j'];
  let S = null; // { nodes: буква → узел, vars: Set неизвестных, letters: буквы серий, rows, options, reach: Map образующая → буквы, factors, extra }

  const failed = () => result('failed');
  const poly = (v) => v.n;
  const value = (P) => X.fromPoly(P);
  const node = (P) => forms.toAst(value(P));

  // ---- Буквы ----

  function letters(g) {
    let r = S.reach.get(g);
    if (!r) S.reach.set(g, r = !g.free ? [] : g.kind === 's' ? [A.key(g.node)] : A.freeVars(forms.toAst(X.genPow(g))));
    return r;
  }
  const gensOf = (P) => X.gens({ n: P, d: X.ONE });
  const all = (P) => new Set(gensOf(P).flatMap(letters));
  const unknowns = (P) => [...all(P)].filter((k) => S.vars.has(k));
  const active = (P) => gensOf(P).filter((g) => letters(g).some((k) => S.vars.has(k)));
  const gen = (key) => X.symGen(S.nodes[key]);
  function fresh() {
    const n = A.sym('t', 'u' + ++S.extra), key = A.key(n);
    S.nodes[key] = n;
    S.vars.add(key);
    return key;
  }

  function put(v, key, to) { // значение, в котором буква key заменена значением to
    const g = gen(key);
    const list = X.gens(v).filter((h) => letters(h).includes(key));
    if (!list.length) return v;
    if (list.every((h) => h === g)) return X.mapGens(v, (h) => (h === g ? to : undefined));
    return evaluate.toValue(replace(forms.toAst(v), { [key]: forms.toAst(to) }));
  }

  // P = Σ c[i]·key^i или null, если буква входит иначе
  function powers(P, key, limit = 40n) {
    const g = gen(key), c = [];
    for (const t of P.values()) {
      const f = t.m.find((x) => x.g === g), rest = t.m.filter((x) => x !== f);
      if (rest.some((x) => letters(x.g).includes(key)) || (f && (f.e.q !== 1n || f.e.p > limit))) return null;
      const i = f ? Number(f.e.p) : 0;
      while (c.length <= i) c.push(X.ZERO);
      c[i] = X.add(c[i], X.fromPoly(X.poly(t.c, rest)));
    }
    return c;
  }
  const polynomial = (P) => P.size && active(P).every((g) => g.kind === 's') && [...P.values()].every((t) => t.m.every((f) => f.e.q === 1n || !active(X.poly(Q1, [f])).length));

  // ---- Уравнения ----

  // Множители, хотя бы один из которых равен нулю; [] — уравнение невозможно
  function factors(P) {
    const key = X.pkey(P);
    if (S.factors.has(key)) return S.factors.get(key);
    tick();
    const { c, m } = X.content(P);
    const list = [], conditions = [];
    const own = (g) => letters(g).some((k) => S.vars.has(k));
    for (const { g } of m) {
      if (!own(g)) { if (g.free && g.kind !== 'w') conditions.push({ op: '≠', v: X.genPow(g) }); continue; }
      if (g.kind === 'w') { if (unknowns(g.base.n).length) list.push(g.base.n); } else list.push(g.kind === 'r' || g.kind === 'a' || g.kind === 'u' ? g.base : X.genPoly(g));
    }
    const rest = X.pscale(P, X.qdiv(Q(X.leadSign(P)), c), X.minv(m));
    if (rest.size > 1) {
      const linear = [...rest.values()].every((t) => t.m.reduce((s, f) => s + (own(f.g) ? Number(f.e.p) / Number(f.e.q) : 0), 0) <= 1) && gensOf(rest).every((g) => !own(g) || g.kind === 's');
      const parts = linear ? [[rest, 1n]] : forms.factorPoly(rest).sums;
      for (const [T] of parts) {
        if (unknowns(T).length) list.push(T); else if (X.pfree(T)) conditions.push({ op: '≠', v: value(T) });
      }
    }
    const seen = new Set(), out = list.map(primitive).filter((T) => { const k = X.pkey(T); return seen.has(k) ? false : seen.add(k); });
    const r = { list: out, conditions };
    S.factors.set(key, r);
    return r;
  }
  const primitive = (P) => X.pscale(P, X.qdiv(Q(X.leadSign(P)), X.content(P).c));

  // Равно ли нулю значение без неизвестных
  function vanishes(v) {
    if (X.isZero(v)) return true;
    if (X.ratOf(v)) return false;
    if (!X.isFree(v)) { const w = evaluate.tidy(v); return X.isZero(w) || (!X.ratOf(w) && X.sign(w) === 0); }
    return X.isZero(evaluate.tidy(v));
  }

  const product = (P, solve, c = []) => solve(P).map((s) => ({ b: s.b, c: [...s.c, ...c] }));

  function go(eqs, ctx) {
    tick();
    if (ctx.depth > MAX_DEPTH) throw new Hard('глубина');
    const next = { ...ctx, depth: ctx.depth + 1 };
    const seen = new Map();
    const conditions = [];
    for (const P of eqs) {
      if (!P.size) continue;
      if (!unknowns(P).length) {
        if (ctx.approx) continue; // приближённые коэффициенты: решает окончательная проверка
        const v = value(P);
        if (vanishes(v)) continue;
        if (!X.isFree(v)) return [];
        if ([...all(P)].some((k) => S.letters.has(k))) throw new Hard('условие на номер серии');
        throw new OnlyParameters();
      }
      const f = ctx.approx ? { list: [primitive(P)], conditions: [] } : factors(P);
      if (!f.list.length) return [];
      if (f.list.length > 1) {
        const others = eqs.filter((R) => R !== P);
        return f.list.flatMap((T) => product(T, (U) => go([U, ...others], next), f.conditions));
      }
      conditions.push(...f.conditions);
      seen.set(X.pkey(f.list[0]), f.list[0]);
    }
    const list = [...seen.values()];
    if (!list.length) return [{ b: new Map(), c: conditions }];
    for (const step of STEPS) {
      const r = step(list, next);
      if (r) return conditions.length ? r.map((s) => ({ b: s.b, c: [...s.c, ...conditions] })) : r;
    }
    throw new Hard('способ не найден');
  }

  // Дописывает к решению остатка значение исключённой буквы
  function bind(solution, key, v, approx = false) {
    for (const [k, t] of solution.b) {
      if (!X.gens(v).some((g) => letters(g).includes(k))) continue;
      approx = approx || !!t.approx;
      v = put(v, k, t.v);
    }
    v = settle(v);
    if (approx && !X.ratOf(v)) v = near(number(v));
    if (!X.ratOf(v)) v = turned(evaluate.tidy(v));
    solution.b.set(key, { v, approx });
    return solution;
  }
  // sin(π/6 + 2πk) → sin(π/6): номер серии целый
  function settle(v) {
    return X.mapGens(v, (g) => {
      if (g.kind !== 'f' || !A.TRIG.includes(g.name)) return undefined;
      let [u] = g.args;
      for (const k of S.letters) {
        if (!letters(g).includes(k)) continue;
        const zero = put(u, k, X.ZERO), p = X.sub(put(u, k, X.UNIT), zero);
        const q = X.isFree(p) ? null : X.ratOf(X.div(p, X.scale(evaluate.halfTurn(), Q(['tan', 'cot'].includes(g.name) ? 1n : 2n))));
        if (q && q.q === 1n && X.same(u, X.add(zero, X.mul(p, X.genPow(X.symGen(S.nodes[k])))))) u = zero;
      }
      return X.same(u, g.args[0]) ? undefined : evaluate.call(g.name, u);
    });
  }
  // −ln((3 + √5)/2) → ln((3 − √5)/2)
  function turned(v) {
    const terms = [...v.n.values()];
    if (X.isFree(v) || !X.pconst(v.d) || !terms.length || !terms.every((t) => t.m.length === 1 && t.m[0].g.name === 'log' && X.qeq(t.m[0].e, Q1) && t.c.q === 1n && t.c.p < 9n && t.c.p > -9n)) return v;
    const odd = terms.filter((t) => !X.ratOf(t.m[0].g.args[0]));
    if (!odd.length || odd.some((t) => t.c.p > 0n)) return v;
    return X.div(evaluate.log(terms.reduce((s1, t) => X.mul(s1, X.powInt(t.m[0].g.args[0], t.c.p)), X.UNIT)), X.fromPoly(v.d));
  }
  const quiet = (f, approx) => { // подстановка вне области определения: решения нет
    try { return f(); } catch (e) { if (e instanceof X.Undefined && !approx) return []; throw e; }
  };

  // ---- Линейная система: метод Гаусса ----

  function linearForm(P, keys) {
    const c = new Map(keys.map((k) => [k, X.ZERO]));
    let rest = X.ZERO;
    for (const t of P.values()) {
      const dep = t.m.filter((f) => letters(f.g).some((k) => S.vars.has(k)));
      const v = X.fromPoly(X.poly(t.c, t.m.filter((f) => !dep.includes(f))));
      if (!dep.length) { rest = X.add(rest, v); continue; }
      if (dep.length > 1 || dep[0].g.kind !== 's' || !X.qeq(dep[0].e, Q1)) return null;
      const k = A.key(dep[0].g.node);
      c.set(k, X.add(c.get(k), v));
    }
    return { c, rest };
  }
  function gauss(list, ctx) {
    if (ctx.approx) return null;
    const keys = order(new Set(list.flatMap(unknowns)));
    let rows = list.map((P) => linearForm(P, keys));
    if (!rows.every(Boolean)) return null;
    const pivots = [];
    let det = X.UNIT;
    const cost = (v) => (X.isFree(v) ? 1e6 : 0) + (X.ratOf(v) ? 0 : 1e3) + X.key(v).length;
    for (const key of keys) {
      tick();
      const live = rows.filter((r) => !pivots.some((p) => p.row === r) && !vanishes(r.c.get(key))).sort((a, b) => cost(a.c.get(key)) - cost(b.c.get(key)));
      if (!live.length) { rows.forEach((r) => { if (!pivots.some((p) => p.row === r)) r.c.set(key, X.ZERO); }); continue; }
      const lead = live[0].c.get(key), row = { c: new Map([...live[0].c].map(([k, v]) => [k, X.div(v, lead)])), rest: X.div(live[0].rest, lead) };
      if (X.isFree(lead)) det = X.mul(det, lead);
      const replaced = new Map([[live[0], row]]);
      for (const r of rows) {
        if (r === live[0] || X.isZero(r.c.get(key))) continue;
        const m = r.c.get(key);
        replaced.set(r, { c: new Map([...r.c].map(([k, v]) => [k, X.sub(v, X.mul(m, row.c.get(k)))])), rest: X.sub(r.rest, X.mul(m, row.rest)) });
      }
      rows = rows.map((r) => replaced.get(r) || r);
      for (const p of pivots) p.row = replaced.get(p.row) || p.row;
      pivots.push({ key, row });
    }
    for (const r of rows) {
      if (pivots.some((p) => p.row === r) || vanishes(r.rest)) continue;
      if (X.isFree(r.rest)) throw new OnlyParameters();
      return [];
    }
    const b = new Map();
    for (const { key, row } of pivots) {
      let v = X.neg(row.rest);
      for (const [k, c] of row.c) if (k !== key) v = X.sub(v, X.mul(c, X.genPow(gen(k))));
      b.set(key, { v: X.ratOf(v) ? v : evaluate.tidy(v) });
    }
    return [{ b, c: X.isFree(det) ? [{ op: '≠', v: det }] : [] }];
  }
  // ---- Сумма квадратов: x² + y² = −1 решений не имеет, x² + y² = 2x − 1 только (1; 0) ----

  function squares(list, ctx) {
    if (ctx.approx) return null;
    for (const P of list) {
      if (unknowns(P).length < 2 || !polynomial(P) || S.parameters.length) continue;
      const parts = []; // P = Σ a·L² + остаток, все a одного знака
      let rest = value(P), sign = 0;
      while (sign !== null && unknowns(rest.n).length) {
        const key = order(unknowns(rest.n)).find((k) => { const c = powers(rest.n, k, 2n); return c && c.length === 3 && !X.isFree(c[2]); });
        const c = key && powers(rest.n, key, 2n).map((v) => X.div(v, X.fromPoly(rest.d))), own = c && X.sign(c[2]);
        if (!c || (sign && own !== sign)) { sign = null; break; }
        sign = own;
        const half = X.div(c[1], X.scale(c[2], Q(2n)));
        parts.push(X.add(X.genPow(gen(key)), half).n);
        rest = X.sub(c[0], X.mul(c[2], X.mul(half, half)));
      }
      if (sign === null || X.isFree(rest)) continue;
      const left = X.isZero(rest) ? 0 : X.sign(rest);
      if (left === sign) return [];
      if (!left) return go([...parts, ...list.filter((R) => R !== P)], ctx);
    }
    return null;
  }

  const order = (keys) => [...keys].sort(rank);
  function rank(a, b) { // x, x₁, y, z, затем по алфавиту
    const at = (k) => { const i = ['x', 'y', 'z'].indexOf(k.split('_')[0]); return i < 0 ? 3 : i; };
    return at(a) - at(b) || equation.rank(a, b);
  }

  // ---- Уравнение с одной неизвестной ----

  function single(list, ctx) {
    const cost = (P) => (polynomial(P) ? 0 : 1e6) + Math.max(...[...P.values()].map((t) => t.m.reduce((s, f) => s + Number(f.e.p) / Number(f.e.q), 0))) * 100 + P.size;
    const own = list.filter((P) => unknowns(P).length === 1).sort((a, b) => cost(a) - cost(b));
    if (!own.length) return null;
    const P = own[0], [key] = unknowns(P), rest = list.filter((R) => R !== P);
    const { items, conditions, all: anywhere } = rootsOf(P, key, ctx);
    // |y| = y верно на целом промежутке: уравнение отбрасываем (промежуток вернёт проверка), а корни вне его берём как обычно
    return [...(anywhere ? go(rest, ctx) : []), ...items.flatMap((t) => quiet(() => choose(rest, key, t, ctx), ctx.approx)).map((s) => ({ b: s.b, c: [...s.c, ...conditions] }))];
  }
  function rootsOf(P, key, ctx) {
    if (ctx.approx) {
      const c = powers(P, key);
      if (c && !c.some(X.isFree)) return { items: roughRoots(c), conditions: [] };
    }
    return equation.items(A.rel('=', node(P), 0), S.nodes[key], S.options);
  }
  // Корни многочлена, коэффициенты которого известны примерно: двойной корень мог исчезнуть, поэтому берём и корни производных
  function roughRoots(c) {
    const q = c.map((v) => X.ratOf(v) || X.ratOf(near(number(v))));
    const den = q.reduce((s, x) => X.lcm(s, x.q), 1n);
    let ints = q.map((x) => x.p * (den / x.q));
    const size = c.map((v) => Math.abs(number(v)));
    if (Math.max(...size) < 1e-12) throw new Hard('уравнение вырождается');
    const out = [];
    while (ints.length > 1) {
      for (const r of roots.real(ints)) {
        const x = number(X.rat(r)), v = c.reduceRight((s, a) => s * x + number(a), 0), top = size.reduceRight((s, a) => s * Math.abs(x) + a, 0);
        if (Math.abs(v) <= 1e-9 * top && !out.some((t) => Math.abs(number(t.v) - x) <= 1e-13 * Math.max(1e-3, Math.abs(x)))) out.push({ v: X.rat(r), approx: true });
      }
      ints = ints.slice(1).map((x, i) => x * BigInt(i + 1));
    }
    return out;
  }

  // Подставляет найденный корень (или серию) в остальные уравнения и решает их
  function choose(rest, key, t, ctx) {
    const next = { ...ctx, approx: ctx.approx || !!t.approx };
    if (!t.p) return go(rest.map((P) => poly(put(value(P), key, t.v))), next).map((s) => bind(s, key, t.v, t.approx));
    const name = SERIES.filter((k) => !S.busy.has(k))[ctx.series];
    if (!name) throw new Hard('много серий');
    S.nodes[name] = A.sym(name);
    S.letters.add(name);
    const K = X.genPow(X.symGen(S.nodes[name]));
    next.series = ctx.series + 1;
    // Уже исключённые буквы тоже могут зависеть от этой: y = 1 − sin x
    const trig = [...rest.map(value), ...ctx.pending].flatMap(X.gens).filter((g) => g.kind === 'f' && A.TRIG.includes(g.name) && letters(g).includes(key)).map((g) => X.genPoly(g));
    const own = rest.filter((P) => all(P).has(key));
    const whole = turns([...own, ...trig], key, t), m = whole || turns(trig, key, t) || 1;
    const out = [];
    for (let r = 0; r < m; r++) {
      const at = X.add(t.v, X.scale(t.p, Q(BigInt(r)))), v = X.add(at, X.mul(X.scale(t.p, Q(BigInt(m))), K));
      out.push(...quiet(() => go(rest.map((P) => poly(whole ? put(value(P), key, at) : settle(put(value(P), key, v)))), next), next.approx).map((s) => bind(s, key, v, t.approx)));
    }
    return out;
  }
  // Через сколько шагов серии значения остальных уравнений повторяются: sin(x + y) при x = πk — через 2. 0 — не повторяются
  const POINTS = [0.37, 1.61, -0.72, 2.3, -1.9, 0.83, 3.1];
  function turns(rest, key, t) {
    if (!rest.length) return 1;
    const v = number(t.v), p = number(t.p);
    const table = rest.flatMap((P) => {
      const f = numeric.compile(node(P), S.options), names = [...all(P)].filter((k) => k !== key);
      return [0, 1, 2].map((i) => Array.from({ length: 17 }, (_, j) => f({ ...Object.fromEntries(names.map((k, n) => [k, POINTS[(i * 2 + n) % POINTS.length]])), [key]: v + (j - 8) * p })));
    });
    const same = (a, b) => a === b || (a !== undefined && b !== undefined && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)));
    for (let m = 1; m <= 6; m++) if (table.every((row) => row.every((x, j) => j < m || same(x, row[j - m])))) return m;
    return 0;
  }

  // ---- Подстановка ----

  // P = c·key + d, где key больше никуда не входит
  function linearIn(P, key) {
    const c = powers(P, key);
    return c && c.length === 2 ? { c: c[1], d: c[0] } : null;
  }
  function substitution(list, ctx, any = false) {
    const options = [];
    list.forEach((P) => order(unknowns(P)).forEach((key, i) => {
      const l = linearIn(P, key);
      if (!l) return;
      const inner = unknowns(X.mul(l.c, X.UNIT).n).length > 0;
      if (inner !== any) return;
      if (!inner && ctx.approx && Math.abs(number(l.c)) < 1e-9) return;
      const elsewhere = list.some((R) => R !== P && active(R).some((g) => g.kind !== 's' && letters(g).includes(key))); // внутрь функций подставляем в последнюю очередь
      options.push({ P, key, ...l, inner, cost: l.d.n.size * 4 + l.c.n.size * 8 + (X.isFree(l.c) ? 20 : 0) + (elsewhere ? 100 : 0) + (S.original.has(key) ? 0 : 40) + i });
    }));
    if (!options.length) return null;
    const { P, key, c, d, inner } = options.sort((a, b) => a.cost - b.cost)[0];
    const rest = list.filter((R) => R !== P), v = X.neg(X.div(d, c));
    const conditions = X.isFree(c) ? [{ op: '≠', v: c }] : [];
    const main = quiet(() => go(rest.map((R) => poly(put(value(R), key, v))), { ...ctx, pending: [...ctx.pending, v] }).flatMap((s) => quiet(() => [bind(s, key, v, ctx.approx)])), ctx.approx);
    main.forEach((s) => s.c.push(...conditions));
    return inner ? [...main, ...go([c.n, d.n, ...rest], ctx)] : main;
  }
  const constantSubstitution = (list, ctx) => (list.length > 1 ? substitution(list, ctx) : null);
  const anySubstitution = (list, ctx) => (list.length > 1 ? substitution(list, ctx, true) : null);

  // Осталось одно уравнение с несколькими неизвестными: выражаем одну через остальные
  function underdetermined(list, ctx) {
    if (list.length !== 1) return null;
    if (ctx.approx) throw new Hard('приближённое семейство');
    const [P] = list, keys = order(unknowns(P));
    if (keys.some((k) => !S.original.has(k))) return substitution(list, ctx) || (() => { throw new Hard('вспомогательная буква'); })();
    for (const key of keys) {
      const l = linearIn(P, key);
      if (!l) continue;
      const main = { b: new Map([[key, { v: X.neg(X.div(l.d, l.c)) }]]), c: X.isFree(l.c) ? [{ op: '≠', v: l.c }] : [] };
      return unknowns(l.c.n).length ? [main, ...go([l.c.n, l.d.n], ctx)] : [main];
    }
    for (const key of keys) {
      let r;
      try { r = equation.items(A.rel('=', node(P), 0), S.nodes[key], S.options); } catch (e) { if (soft(e)) continue; throw e; }
      return r.items.flatMap((t) => choose([], key, t, ctx)).map((s) => ({ b: s.b, c: [...s.c, ...r.conditions] }));
    }
    throw new Hard('семейство');
  }

  // ---- Одна образующая, внутри которой несколько неизвестных: 2^(x+y) = 8, sin(x − y) = 1/2 ----

  function opened(list, ctx) {
    for (const P of list) {
      const G = active(P);
      if (G.length !== 1 || G[0].kind === 's' || unknowns(P).length < 2) continue;
      const [g] = G;
      let inner;
      if (g.kind === 'f') { if (g.args.length > 1) continue; [inner] = g.args; } else if (g.kind === 'w') {
        const [up, down] = [unknowns(g.exp.n).length + unknowns(g.exp.d).length, unknowns(g.base.n).length + unknowns(g.base.d).length];
        if (up && down) continue;
        inner = up ? g.exp : g.base;
      } else inner = value(g.base);
      const t = fresh(), T = X.genPow(gen(t));
      const put1 = (h) => {
        if (h !== g) return undefined;
        if (g.kind === 'f') return evaluate.toValue(replaceArg(g, S.nodes[t]));
        if (g.kind === 'w') return inner === g.exp ? evaluate.power(g.base, T) : evaluate.power(T, g.exp);
        return g.kind === 'a' ? X.abs(T) : T;
      };
      const { items, all: anywhere } = rootsOf(poly(X.mapGens(value(P), put1)), t, ctx);
      if (anywhere) throw new Hard('промежуток');
      S.vars.delete(t);
      const rest = list.filter((R) => R !== P);
      return items.flatMap((r) => {
        const next = { ...ctx, approx: ctx.approx || !!r.approx };
        let v = r.v;
        if (r.p) {
          const name = SERIES.filter((k) => !S.busy.has(k))[ctx.series];
          if (!name) throw new Hard('много серий');
          S.nodes[name] = A.sym(name);
          S.letters.add(name);
          next.series++;
          v = X.add(v, X.mul(r.p, X.genPow(X.symGen(S.nodes[name]))));
        }
        return go([X.sub(inner, v).n, ...rest], next);
      });
    }
    return null;
  }
  const replaceArg = (g, t) => (g.name === 'log' ? (X.context.unit === 'e' ? A.fn('ln', t) : A.log(X.context.unit, t)) : g.name === 'fact' ? A.fact(t) : A.fn(g.name, t));

  // ---- 2^x·3^y = 12 → x·ln 2 + y·ln 3 = ln 12 ----

  function exponentials(list, ctx) {
    for (const P of list) {
      if (P.size !== 2) continue;
      const [s, t] = [...P.values()];
      const own = (m) => m.filter((f) => letters(f.g).some((k) => S.vars.has(k)));
      const all1 = [...own(s.m), ...own(t.m)];
      if (!all1.length || !all1.every((f) => f.g.kind === 'w' && !X.isFree(f.g.base))) continue;
      const constant = (x) => X.fromPoly(X.poly(x.c, x.m.filter((f) => !own(x.m).includes(f))));
      const k = X.neg(X.div(constant(t), constant(s)));
      if (X.isFree(k)) continue;
      if (X.sign(k) <= 0) return [];
      const E = (m) => own(m).reduce((r, { g, e }) => X.add(r, X.scale(X.mul(g.exp, evaluate.log(g.base)), e)), X.ZERO);
      return go([X.sub(X.sub(E(s.m), E(t.m)), evaluate.log(k)).n, ...list.filter((R) => R !== P)], ctx);
    }
    return null;
  }

  // ---- Модули и знак ----

  function modules(list, ctx) {
    const G = [...new Set(list.flatMap(active))];
    const g = G.find((h) => h.kind === 'a') || G.find((h) => h.kind === 'f' && h.name === 'sign');
    if (!g) return null;
    const way = (v, extra = []) => go([...extra, ...list.map((P) => poly(X.mapGens(value(P), (h) => (h === g ? v : undefined))))], ctx);
    if (g.kind === 'a') { const u = value(g.base); return [...way(u), ...way(X.neg(u))]; }
    return [...way(X.UNIT), ...way(X.int(-1)), ...way(X.ZERO, [g.args[0].n])];
  }

  // ---- log₂x + log₂y = 3 → xy = 8 ----

  function logarithms(list, ctx) {
    for (const P of list) {
      const G = active(P);
      if (G.length < 2 || !G.every((g) => g.kind === 'f' && g.name === 'log')) continue;
      const parts = [];
      let rest = X.ZERO, fine = true;
      for (const t of P.values()) {
        const own = t.m.filter((f) => G.includes(f.g)), k = X.fromPoly(X.poly(t.c, t.m.filter((f) => !own.includes(f))));
        if (!own.length) rest = X.add(rest, k); else if (own.length > 1 || !X.qeq(own[0].e, Q1)) fine = false; else parts.push([k, own[0].g.args[0]]);
      }
      if (!fine) continue;
      const ratios = parts.map(([k]) => X.ratOf(X.div(k, parts[0][0])));
      if (!ratios.every(Boolean)) continue;
      const den = ratios.reduce((s, q) => X.lcm(s, q.q), 1n), n = ratios.map((q) => q.p * (den / q.q));
      if (n.some((k) => k > 12n || k < -12n)) continue;
      const unit = X.context.unit === 'e' ? X.genPow(X.constGen('e')) : X.int(X.context.unit);
      let left = X.UNIT, right = evaluate.power(unit, X.neg(X.scale(X.div(rest, parts[0][0]), Q(den))));
      parts.forEach(([, a], i) => { if (n[i] > 0n) left = X.mul(left, X.powInt(a, n[i])); else right = X.mul(right, X.powInt(a, -n[i])); });
      return go([X.sub(left, right).n, ...list.filter((R) => R !== P)], ctx);
    }
    return null;
  }

  // ---- Замена: √x = u, 2^y = v, 1/x, x² ----

  function change(list, ctx) {
    if (list.length < 2 || ctx.approx) return null;
    const G = [...new Set(list.flatMap(active))];
    const keys = new Set(list.flatMap(unknowns));
    if (G.length > keys.size) return null;
    const steps = new Map();
    for (const g of G) {
      let s = null;
      for (const P of list) for (const t of P.values()) { const f = t.m.find((x) => x.g === g); if (f) s = s ? Q(X.gcd(s.p * f.e.q, f.e.p * s.q), s.q * f.e.q) : f.e; }
      steps.set(g, s);
    }
    if (G.every((g) => g.kind === 's' && X.qeq(steps.get(g), Q1))) return null;
    const names = new Map(G.map((g) => [g, fresh()]));
    const moved = list.map((P) => new Map([...P.values()].flatMap((t) => [...X.poly(t.c, X.mmul(t.m.filter((f) => !names.has(f.g)), sorted(t.m.filter((f) => names.has(f.g)).map((f) => ({ g: gen(names.get(f.g)), e: X.qdiv(f.e, steps.get(f.g)) }))))) ])));
    const inner = go(moved, ctx);
    names.forEach((k) => S.vars.delete(k));
    return inner.flatMap(({ b, c }) => {
      if (![...names.values()].every((k) => b.has(k))) throw new Hard('семейство после замены');
      const approx = [...names.values()].some((k) => b.get(k).approx);
      const eqs = G.map((g) => ({ g, t: b.get(names.get(g)) })).map(({ g, t }) => X.sub(X.genPow(g, steps.get(g)), t.v).n);
      return go(eqs, { ...ctx, approx }).map((s) => ({ b: s.b, c: [...s.c, ...c] }));
    });
  }
  const sorted = (m) => m.sort((a, b) => (a.g.id < b.g.id ? -1 : 1));

  // ---- Корни: √(x + y) = t, t² = x + y ----

  function radicals(list, ctx) {
    if (ctx.approx) return null;
    const terms = list.flatMap((P) => [...P.values()]).flatMap((t) => t.m).filter((f) => f.e.q !== 1n && f.g.kind !== 'w' && letters(f.g).some((k) => S.vars.has(k)));
    if (!terms.length) return null;
    const { g } = terms.find((f) => f.g.kind === 'r' && gensOf(f.g.base).some((h) => h.kind === 'r')) || terms.find((f) => f.g.kind === 'r') || terms[0];
    const L = terms.filter((f) => f.g === g).reduce((s, f) => X.lcm(s, f.e.q), 1n);
    if (L > 6n) return null;
    const t = fresh(), T = gen(t);
    const eqs = list.map((P) => [...P.values()].reduce((R, x) => {
      const f = x.m.find((y) => y.g === g);
      return X.padd(R, f ? X.pmul(X.poly(x.c, x.m.filter((y) => y !== f)), X.genPoly(T, X.qmul(f.e, Q(L)))) : X.poly(x.c, x.m));
    }, new Map()));
    const base = g.kind === 'r' ? value(g.base) : X.genPow(g);
    return drop(go([X.sub(X.genPow(T, Q(L)), base).n, ...eqs], ctx), [t]);
  }
  function drop(solutions, keys) {
    for (const s of solutions) for (const k of keys) {
      if (!s.b.has(k)) throw new Hard('вспомогательная буква свободна');
      s.b.delete(k);
    }
    keys.forEach((k) => S.vars.delete(k));
    return solutions;
  }

  // ---- Сложение уравнений: x² + y² + x + y = 18, x² − y² + x − y = 6 ----

  function combine(list, ctx) {
    if (list.length < 2 || ctx.approx || ctx.combined) return null;
    const names = new Map();
    const own = (t) => t.m.filter((f) => letters(f.g).some((k) => S.vars.has(k)));
    const rows = list.map((P) => {
      const r = new Map();
      for (const t of P.values()) {
        const m = own(t), M = X.poly(Q1, m), k = X.pkey(M), v = X.fromPoly(X.poly(t.c, t.m.filter((f) => !m.includes(f))));
        if (!names.has(k)) names.set(k, { M, vars: unknowns(M).length, degree: m.reduce((s, f) => s + Number(f.e.p) / Number(f.e.q), 0) });
        r.set(k, X.add(r.get(k) || X.ZERO, v));
      }
      return r;
    });
    if (rows.some((r) => [...r.values()].some(X.isFree)) || names.size > 30) return null;
    const columns = [...names.entries()].filter(([, x]) => x.vars);
    const score = (P) => [unknowns(P).length, degree(P), P.size];
    const better = (a, b) => { const [x, y] = [score(a), score(b)]; for (let i = 0; i < 2; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
    // Исключаем сначала смешанные и старшие одночлены; для каждой буквы — ещё и все одночлены с остальными буквами
    const plans = [columns.slice().sort((a, b) => b[1].vars - a[1].vars || b[1].degree - a[1].degree)];
    for (const key of new Set(list.flatMap(unknowns))) plans.push(columns.slice().sort((a, b) => [a, b].map(([, x]) => (unknowns(x.M).some((k) => k !== key) ? 1 : 0)).reduce((x, y) => y - x) || b[1].degree - a[1].degree));
    for (const plan of plans) {
      let work = rows.map((r) => new Map(r));
      const done = [];
      for (const [k] of plan) {
        const row = work.find((r) => !done.includes(r) && r.has(k) && !vanishes(r.get(k)));
        if (!row) continue;
        done.push(row);
        for (const r of work) {
          if (r === row || !r.has(k) || X.isZero(r.get(k))) continue;
          const m = X.div(r.get(k), row.get(k));
          for (const [j, v] of row) r.set(j, X.sub(r.get(j) || X.ZERO, X.mul(m, v)));
          r.delete(k);
        }
      }
      const eqs = work.map((r) => [...r].reduce((s, [k, v]) => X.add(s, X.mul(v, X.fromPoly(names.get(k).M))), X.ZERO).n);
      const sizes = (l) => l.filter((P) => P.size).sort((a, b) => (better(a, b) ? -1 : 1))[0];
      if (eqs.some((P) => P.size && !unknowns(P).length) || better(sizes(eqs), sizes(list))) return go(eqs, { ...ctx, combined: true });
    }
    return null;
  }
  const degree = (P) => Math.max(0, ...[...P.values()].map((t) => t.m.reduce((s, f) => s + (letters(f.g).some((k) => S.vars.has(k)) ? Number(f.e.p) / Number(f.e.q) : 0), 0)));

  // ---- Многочлены: результант ----

  // Определитель разложением по строкам с запоминанием наборов столбцов
  function determinant(rows) {
    const n = rows.length;
    let level = new Map([[0, X.ONE]]);
    for (let i = 0; i < n; i++) {
      const next = new Map();
      tick();
      for (const [mask, P] of level) for (let j = 0; j < n; j++) {
        if (mask & (1 << j) || !rows[i][j].size) continue;
        let sign = 1n;
        for (let k = j + 1; k < n; k++) if (mask & (1 << k)) sign = -sign;
        const m = mask | (1 << j);
        next.set(m, X.padd(next.get(m) || new Map(), X.pmul(P, rows[i][j]), Q(sign)));
      }
      level = next;
    }
    return level.get((1 << n) - 1) || new Map();
  }
  function resultant(P, R, key) {
    const [a, b] = [powers(P, key), powers(R, key)].map((c) => c && c.map((v) => v.n));
    if (!a || !b) throw new Hard('не многочлен');
    const [m, n] = [a.length - 1, b.length - 1];
    if (!m) return P;
    if (!n) return R;
    if (m + n > 10) throw new Hard('степень результанта');
    const row = (c, shift) => Array.from({ length: m + n }, (_, j) => c[c.length - 1 - (j - shift)] || new Map());
    return determinant([...Array.from({ length: n }, (_, i) => row(a, i)), ...Array.from({ length: m }, (_, i) => row(b, i))]);
  }
  // Общий множитель двух многочленов отщепляем: на нём решений бесконечно много
  function common(P, R) {
    const q = X.div(value(P), value(R));
    return q.n.size && X.pkey(primitive(q.n)) !== X.pkey(primitive(P)) ? [X.div(value(P), value(q.n)).n, q.n, q.d] : null;
  }

  function algebraic(list, ctx) {
    if (ctx.approx || list.length < 2 || !list.every(polynomial)) return null;
    const keys = order(new Set(list.flatMap(unknowns)));
    if (list.some((P) => unknowns(P).some((k) => !powers(P, k)))) return null; // степень выше 40
    const byDegree = list.slice().sort((a, b) => degree(a) - degree(b) || a.size - b.size);
    for (let i = 0; i < byDegree.length; i++) for (let j = 0; j < i; j++) {
      const c = common(byDegree[i], byDegree[j]);
      if (!c || !unknowns(c[0]).length) continue;
      const rest = byDegree.filter((_, k) => k !== i && k !== j);
      return [...go([c[0], ...rest], ctx), ...go([c[1], c[2], ...rest], ctx)];
    }
    if (keys.length === 2) {
      if (list.every((P) => [...P.values()].every((t) => t.m.every((f) => f.g.kind === 's' && S.vars.has(A.key(f.g.node)))))) return grid(byDegree, keys);
      if (ctx.resolved) return null;
      const pair = byDegree.filter((P) => unknowns(P).length === 2).slice(0, 2);
      const best = keys.slice().sort((a, b) => powers(pair[0], a).length + powers(pair[1], a).length - powers(pair[0], b).length - powers(pair[1], b).length)[0];
      return go([resultant(pair[0], pair[1], best), ...list], { ...ctx, resolved: true });
    }
    // три буквы и больше: исключаем одну, остальные находим, затем возвращаемся к ней
    const load = (key) => byDegree.reduce((s, P) => s + (powers(P, key).length - 1), 0);
    const key = keys.slice().sort((a, b) => load(a) - load(b))[0];
    const own = byDegree.filter((P) => all(P).has(key));
    if (own.length < 2) return null;
    const less = [...byDegree.filter((P) => !own.includes(P)), ...own.slice(1).map((P) => resultant(own[0], P, key))];
    if (less.some((P) => !P.size)) return null;
    return go(less, ctx).flatMap((s) => {
      const approx = [...s.b.values()].some((t) => t.approx);
      const eqs = own.map((P) => { let v = value(P); for (const [k, t] of s.b) v = put(v, k, t.v); return v.n; });
      return go(eqs, { ...ctx, approx }).map((r) => { s.b.forEach((t, k) => r.b.set(k, t)); r.c.push(...s.c); return r; });
    });
  }

  // Две неизвестные, рациональные коэффициенты: корни обоих результантов точны, пары отбираем подстановкой в дробях
  function grid(list, keys) {
    const [x, y] = keys;
    const two = list.filter((P) => unknowns(P).length === 2);
    const candidates = (key, other) => {
      const alone = list.find((P) => unknowns(P).length === 1 && unknowns(P)[0] === key);
      const R = alone || interpolated(two[0], two[1], other, key);
      if (!R.size) throw new Hard('результант равен нулю');
      const c = powers(R, key, 400n).map((v) => X.ratOf(v)), den = c.reduce((s, q) => X.lcm(s, q.q), 1n);
      return realRoots(c.map((q) => q.p * (den / q.q)));
    };
    const [xs, ys] = [candidates(x, y), candidates(y, x)];
    const forms2 = list.map((P) => [...P.values()].map((t) => ({ c: t.c, i: exponentOf(t, x), j: exponentOf(t, y) })));
    const out = [];
    for (const a of xs) for (const b of ys) {
      tick();
      const fits = forms2.every((terms) => {
        let v = X.Q0, e = 0;
        const [u, w] = [Math.abs(number(X.rat(a.q))) + 1e-9, Math.abs(number(X.rat(b.q))) + 1e-9];
        for (const { c, i, j } of terms) {
          v = X.qadd(v, X.qmul(c, X.qmul(X.qpowInt(a.q, BigInt(i)), X.qpowInt(b.q, BigInt(j)))));
          e += Math.abs(number(X.rat(c))) * u ** i * w ** j * (i + j + 1);
        }
        return Math.abs(number(X.rat(v))) <= e * 2 ** -52;
      });
      if (fits) out.push({ b: new Map([[x, a.t], [y, b.t]]), c: [] });
    }
    return out;
  }
  const exponentOf = (t, key) => Number(t.m.find((f) => f.g === gen(key))?.e.p ?? 0n);

  // Результант по целым точкам: определители из чисел и интерполяция
  function interpolated(P, R, key, left) {
    const table = (Z) => {
      const m = [];
      for (const t of Z.values()) { const i = exponentOf(t, key); (m[i] ??= []).push([exponentOf(t, left), t.c]); }
      return Array.from(m, (x) => x || []);
    };
    const [a, b] = [table(P), table(R)], [m, n] = [a.length - 1, b.length - 1], size = m + n;
    if (!m || !n || size > 24) throw new Hard('степень результанта');
    const top = (t) => Math.max(...t.flat().map(([i]) => i), 0), bound = n * top(a) + m * top(b);
    const at = (t, x) => t.map((c) => c.reduce((s, [i, k]) => X.qadd(s, X.qmul(k, X.qpowInt(Q(x), BigInt(i)))), X.Q0));
    const xs = [], d = [];
    for (let k = 0; k <= bound; k++) {
      tick();
      const x = BigInt(k % 2 ? (k + 1) / 2 : -k / 2), [u, v] = [at(a, x), at(b, x)];
      const row = (c, shift) => Array.from({ length: size }, (_, j) => c[c.length - 1 - (j - shift)] || X.Q0);
      xs.push(Q(x));
      d.push(numericDeterminant([...Array.from({ length: n }, (_, i) => row(u, i)), ...Array.from({ length: m }, (_, i) => row(v, i))]));
    }
    for (let k = 1; k < d.length; k++) for (let i = d.length - 1; i >= k; i--) d[i] = X.qdiv(X.qsub(d[i], d[i - 1]), X.qsub(xs[i], xs[i - k])); // разделённые разности
    let c = [];
    for (let i = d.length - 1; i >= 0; i--) { // схема Горнера по узлам
      const next = [X.Q0, ...c];
      c.forEach((v, j) => { next[j] = X.qsub(next[j], X.qmul(v, xs[i])); });
      next[0] = X.qadd(next[0], d[i]);
      c = next;
    }
    return c.reduce((s, v, i) => (v.p ? X.padd(s, X.poly(v, i ? [{ g: gen(left), e: Q(BigInt(i)) }] : [])) : s), new Map());
  }
  function numericDeterminant(rows) {
    let det = Q1;
    for (let j = 0; j < rows.length; j++) {
      const i = rows.findIndex((r, k) => k >= j && r[j].p !== 0n);
      if (i < 0) return X.Q0;
      if (i !== j) { [rows[i], rows[j]] = [rows[j], rows[i]]; det = X.qneg(det); }
      det = X.qmul(det, rows[j][j]);
      for (let k = j + 1; k < rows.length; k++) {
        if (rows[k][j].p === 0n) continue;
        const m = X.qdiv(rows[k][j], rows[j][j]);
        rows[k] = rows[k].map((v, l) => (l < j || rows[j][l].p === 0n ? v : X.qsub(v, X.qmul(m, rows[j][l]))));
      }
    }
    return det;
  }
  // Действительные корни: q — дробь с точностью 2^−70, t — запись { v, approx }
  function realRoots(c) {
    const out = [];
    for (const f of roots.factor(roots.squareFree(c))) {
      const items = equation.integerRoots(f);
      for (const q of roots.real(f)) {
        const x = number(X.rat(q)), t = items.reduce((s, r) => (!s || Math.abs(number(r.v) - x) < Math.abs(number(s.v) - x) ? r : s), null);
        if (!t || Math.abs(number(t.v) - x) > 1e-9 * Math.max(1, Math.abs(x))) throw new Hard('запись корня');
        out.push({ q, t });
      }
    }
    return out;
  }

  // ---- Тригонометрия: sin и cos каждого аргумента — новые буквы, s² + c² = 1 ----

  function trigonometry(list, ctx) {
    if (ctx.approx || ctx.trig) return null;
    const G = [...new Set(list.flatMap(active))].filter((g) => g.kind === 'f' && A.TRIG.includes(g.name));
    if (!G.length) return null;
    const angles = [...new Map(G.map((g) => [X.key(g.args[0]), g.args[0]])).values()];
    if (angles.length > 3) return null;
    const names = new Map(angles.map((u) => [X.key(u), [fresh(), fresh()]]));
    const eqs = list.map((P) => poly(X.mapGens(value(P), (g) => {
      if (!G.includes(g)) return undefined;
      const [s, c] = names.get(X.key(g.args[0])).map((k) => X.genPow(gen(k)));
      return { sin: () => s, cos: () => c, tan: () => X.div(s, c), cot: () => X.div(c, s), sec: () => X.inverse(c), csc: () => X.inverse(s) }[g.name]();
    })));
    const own = new Set([...names.values()].flat());
    if (eqs.some((P) => unknowns(P).some((k) => !own.has(k)))) { own.forEach((k) => S.vars.delete(k)); return null; } // x + sin y
    const circle = [...names.values()].map(([s, c]) => X.sub(X.add(X.powInt(X.genPow(gen(s)), 2n), X.powInt(X.genPow(gen(c)), 2n)), X.UNIT).n);
    const inner = go([...eqs, ...circle], ctx);
    own.forEach((k) => S.vars.delete(k));
    return inner.flatMap(({ b, c }) => {
      if (![...own].every((k) => b.has(k)) || [...b.values()].some((t) => t.approx)) throw new Hard('семейство углов');
      const back = angles.flatMap((u) => names.get(X.key(u)).map((k, i) => X.sub(evaluate.call(i ? 'cos' : 'sin', u), b.get(k).v).n));
      return go(back, { ...ctx, trig: true }).map((s) => ({ b: s.b, c: [...s.c, ...c] }));
    });
  }

  const STEPS = [gauss, single, squares, underdetermined, constantSubstitution, opened, exponentials, modules, logarithms, change, combine, radicals, anySubstitution, algebraic, trigonometry];

  // ---- Проверка ----

  const freeOf = (s) => new Set([...S.original].filter((k) => !s.b.has(k)));
  const values = (s) => Object.fromEntries([...s.b].map(([k, t]) => [k, t.v]));

  // Число или серия: точная подстановка во все строки
  function checked(s, rows) {
    const letters1 = new Set([...s.b.values()].flatMap((t) => X.gens(t.v)).flatMap(letters));
    const loose = [...letters1, ...freeOf(s)].filter((k) => !S.letters.has(k)), series = [...letters1].filter((k) => S.letters.has(k));
    if (loose.length || S.parameters.length) return family(s, rows, series);
    if (series.length) return periodic(s, rows, series);
    if ([...s.b.values()].some((t) => t.approx)) return rough(s, rows);
    const nodes = Object.fromEntries([...s.b].map(([k, t]) => [k, forms.toAst(t.v)]));
    for (const row of rows) {
      const v = verdict(row, nodes, S.options);
      if (v === false) return null;
      if (v === null && !(row.op === '=' && fits(row, env(s)))) throw new Hard('проверка');
    }
    return s;
  }
  const accept = (s, rows) => [checked(s, rows)].flat().filter(Boolean); // семейство на промежутке может распасться на части
  const env = (s) => Object.fromEntries([...s.b].map(([k, t]) => [k, number(t.v)]));

  // Невязка не больше, чем даёт округление самих значений
  function fits(row, at, loose = 1) {
    const d = A.sub(row.l, row.r), r = numeric.estimate(d, at, S.options);
    if (!r || !Number.isFinite(r.v) || holed(row, at)) return false;
    return Math.abs(r.v) <= loose * (20 * r.e + slope(d, at) * 1e-14);
  }
  function slope(d, at) { // Σ |∂d/∂x|·|x|
    let sum = 0;
    const f = numeric.compile(d, S.options);
    for (const k of Object.keys(at)) {
      const h = 1e-6 * Math.max(1e-3, Math.abs(at[k])), pair = [-h, h].map((t) => f({ ...at, [k]: at[k] + t })).filter((v) => v !== undefined);
      if (pair.length === 2) sum += (Math.abs(pair[1] - pair[0]) / (2 * h)) * Math.max(1e-3, Math.abs(at[k])); else sum += 1e3 * Math.abs(at[k]);
    }
    return sum;
  }
  // Знаменатель или аргумент логарифма неотличим от нуля
  const holed = (row, at) => A.some(row, (n) => {
    const zero = (a) => {
      if (!A.freeVars(a).length) return false;
      const r = numeric.estimate(a, at, S.options);
      return !r || !Number.isFinite(r.v) || Math.abs(r.v) <= 20 * r.e + slope(a, at) * 1e-13;
    };
    return (n.t === 'div' && zero(n.b)) || (n.t === 'log' && zero(n.x)) || (n.t === 'fn' && n.name === 'ln' && zero(n.x)) || (n.t === 'pow' && (() => { const q = A.rational(n.n); return !!q && q.p <= 0n; })() && zero(n.x));
  });

  function rough(s, rows) {
    const keys = [...s.b.keys()], start = env(s);
    const eqs = rows.filter((r) => r.op === '=').map((r) => numeric.compile(A.sub(r.l, r.r), S.options));
    const at = newton(eqs, keys, start, 1e-5) || start;
    for (const row of rows) {
      if (row.op === '=') { if (!fits(row, at, 100)) return null; continue; }
      if (holed(row, at)) return null;
      const r = numeric.estimate(A.sub(row.l, row.r), at, S.options);
      if (!r) return null;
      if (Math.abs(r.v) <= 1e-9 * Math.max(1, slope(A.sub(row.l, row.r), at))) throw new Hard('граница');
      if (!numeric.holds(row, at, S.options)) return null;
    }
    const b = new Map([...s.b].map(([k, t]) => [k, t.approx ? { ...t, v: near(at[k]) } : t]));
    return { b, c: s.c };
  }

  function periodic(s, rows, series) {
    const f = [...s.b].map(([k, t]) => [k, numeric.compile(forms.toAst(t.v), S.options), t.approx]);
    const turns1 = [-3, -2, -1, 0, 1, 2, 5, 8];
    const picks = series.length === 1 ? turns1.map((k) => [k]) : series.length === 2 ? turns1.flatMap((k) => turns1.map((n) => [k, n])) : turns1.flatMap((k) => [-1, 0, 1, 4].flatMap((n) => [-2, 0, 1].map((m) => [k, n, m, 1])));
    const good = picks.map((p) => {
      const ks = Object.fromEntries(series.map((k, i) => [k, p[i]])), at = Object.fromEntries(f.map(([k, g]) => [k, g(ks)]));
      return rows.every((r) => (r.op === '=' ? numeric.holds(r, at, { ...S.options, tolerance: 1e-8 }) && !holed(r, at) : numeric.holds(r, at, S.options)));
    });
    if (good.every(Boolean)) return s;
    if (!good.some(Boolean)) return null;
    throw new Hard('серия подходит не вся');
  }

  const SAMPLES = [2, 3, 1.5, -1.3, 0.7, 5.2, -2.6, 0.35, 7.1, 1.1, -0.45, 4.4, -6.3];
  function family(s, rows, series) {
    const loose = [...S.parameters, ...freeOf(s)], nodes = [...s.b].map(([k, t]) => [k, numeric.compile(forms.toAst(t.v), S.options)]);
    let seen = 0, bad = 0, narrow = 0; // narrow: ответ определён, а исходная строка нет
    for (let i = 0; i < 60; i++) {
      const at = {};
      loose.forEach((k, j) => { at[k] = SAMPLES[(i * (j + 1) + j * 5 + Math.floor(i / 13) * j) % SAMPLES.length]; });
      series.forEach((k, j) => { at[k] = ((i * (j + 1)) % 5) - 2; });
      let fine = true;
      for (const [k, f] of nodes) { const v = f(at); if (v === undefined || !Number.isFinite(v)) fine = false; else at[k] = v; }
      if (!fine) continue;
      const values1 = rows.map((r) => [numeric.value(r.l, at, S.options), numeric.value(r.r, at, S.options)]);
      if (values1.some((p) => p.includes(undefined))) { narrow++; continue; }
      if (rows.every((r) => numeric.holds(r, at, { ...S.options, tolerance: 1e-8 }))) seen++; else bad++;
    }
    const free = [...freeOf(s)], single1 = free.length === 1 && !S.parameters.length && !series.length;
    if (single1 && (bad || narrow || !seen || rows.some((r) => A.some(r, (n) => n.t === 'abs' || (n.t === 'fn' && n.name === 'sign'))))) return region(s, rows, free[0]);
    if (narrow && !S.parameters.length) throw new Hard('область семейства');
    if (seen && bad) throw new Hard('семейство подходит не всё');
    return seen ? s : null;
  }
  // |x| + y = 4, x + |y| = 4: (4 − y; y) только при 0 ≤ y ≤ 4
  function region(s, rows, key) {
    const nodes = Object.fromEntries([...s.b].map(([k, t]) => [k, forms.toAst(t.v)]));
    const own = [];
    for (const row of rows) { // строки без свободной буквы проверяем сразу: y² = sin(y) при y ≈ 0,876726
      const r = replace(row, nodes);
      if (A.freeVars(r).length) { own.push(r); continue; }
      const v = verdict(r, {}, S.options);
      if (v === true || (row.op === '=' && fits(row, env(s), 100))) continue;
      const gap = numeric.estimate(A.sub(row.l, row.r), env(s), S.options);
      if (v === null || !gap || !Number.isFinite(gap.v) || Math.abs(gap.v) <= 1e-6 * Math.max(1, slope(A.sub(row.l, row.r), env(s)))) throw new Hard('строка без свободной буквы');
      return null;
    }
    if (!own.length) return s;
    const axis = inequality.axis(own, S.nodes[key], S.options), r = inequality.answer(axis, S.nodes[key]);
    if (r.kind === 'none') return null;
    if (r.kind === 'identity') return { ...s, region: r.main };
    if (!r.exact) throw new Hard('приближённая граница');
    const at = (part) => { const v = evaluate.toValue(part.r); return { b: new Map([[key, { v }], ...[...s.b].map(([k, t]) => [k, { ...t, v: evaluate.tidy(put(t.v, key, v)) }])]), c: s.c }; };
    return r.main.map((part) => {
      if (part.t === 'rel' && part.op === '=') return at(part);
      const list = part.t === 'system' ? part.rows : [part];
      const ends = list.map((q) => numeric.value(q.r, {}, S.options)), [lo, hi] = [list.findIndex((q) => q.op[0] === '>'), list.findIndex((q) => q.op[0] === '<')].map((i) => ends[i]);
      const inner = lo === undefined ? [0.01, 1.3, 40].map((d) => hi - d) : hi === undefined ? [0.01, 1.3, 40].map((d) => lo + d) : [0.02, 0.3, 0.6, 0.98].map((d) => lo + (hi - lo) * d);
      const plain = (g) => { // на промежутке знак под модулем известен: x = 4 − |y| при 0 ≤ y ≤ 4 это 4 − y
        if (g.kind !== 'a') return undefined;
        const u = value(g.base), f = numeric.compile(forms.toAst(u), S.options), signs = inner.map((x) => Math.sign(f({ [key]: x })));
        return signs.every((x) => x > 0) ? u : signs.every((x) => x < 0) ? X.neg(u) : undefined;
      };
      return { ...s, b: new Map([...s.b].map(([k, t]) => [k, { ...t, v: X.mapGens(t.v, plain) }])), region: list };
    });
  }

  // ---- Поиск пропущенных решений методом Ньютона ----

  function newton(fs, keys, start, stay = Infinity, loose = false) { // loose: решений бесконечно много, матрица вырождена
    const at = { ...start }, n = keys.length;
    let last = Infinity;
    for (let round = 0; round < 40; round++) {
      const r = fs.map((f) => f(at));
      if (r.some((v) => v === undefined || !Number.isFinite(v))) return null;
      const J = fs.map(() => []);
      for (const [j, k] of keys.entries()) {
        const h = 1e-7 * Math.max(1e-2, Math.abs(at[k])), up = { ...at, [k]: at[k] + h }, down = { ...at, [k]: at[k] - h };
        for (const [i, f] of fs.entries()) {
          const [a, b] = [f(up), f(down)];
          J[i][j] = a !== undefined && b !== undefined ? (a - b) / (2 * h) : a !== undefined ? (a - r[i]) / h : b !== undefined ? (r[i] - b) / h : NaN;
        }
      }
      // нормальные уравнения JᵀJ·d = Jᵀr
      const M = keys.map((_, a) => [...keys.map((__, b) => J.reduce((s, row) => s + row[a] * row[b], 0)), J.reduce((s, row, i) => s + row[a] * r[i], 0)]);
      if (loose) { const top = Math.max(...M.map((row, j) => row[j])); M.forEach((row, j) => { row[j] += 1e-10 * top; }); }
      for (let j = 0; j < n; j++) {
        let p = j;
        for (let i = j + 1; i < n; i++) if (Math.abs(M[i][j]) > Math.abs(M[p][j])) p = i;
        if (!(Math.abs(M[p][j]) > 1e-280)) return null;
        [M[j], M[p]] = [M[p], M[j]];
        for (let i = 0; i < n; i++) if (i !== j) { const m = M[i][j] / M[j][j]; for (let c = j; c <= n; c++) M[i][c] -= m * M[j][c]; }
      }
      let step = 0;
      for (const [j, k] of keys.entries()) {
        const d = M[j][n] / M[j][j];
        if (!Number.isFinite(d)) return null;
        at[k] -= d;
        step = Math.max(step, Math.abs(d) / Math.max(1, Math.abs(at[k])));
        if (Math.abs(at[k] - start[k]) > stay * Math.max(1, Math.abs(start[k])) || Math.abs(at[k]) > 1e7) return null;
      }
      if (step < 1e-13 || (step < 1e-11 && step >= last)) return at;
      last = step;
    }
    return null;
  }
  const STARTS = [0.31, 1.13, -0.42, 2.2, -1.7, 3.4, 0.07, -3.1, 5.3, -5.9, 8.7, 0.9, 13.1, -11.3, 27.1];
  function hunt(solutions) {
    const eqs = S.rows.filter((r) => r.op === '='), keys = [...S.original];
    if (S.parameters.length || eqs.length < keys.length || keys.length > 4) return;
    const fs = eqs.map((r) => numeric.compile(A.sub(r.l, r.r), S.options)), wide = S.options.angle === 'deg' ? 30 : 1;
    const until = performance.now() + 150;
    const count = keys.length === 1 ? 15 : 60, loose = solutions.some((s) => freeOf(s).size);
    for (let i = 0; i < count && performance.now() < until; i++) {
      const start = Object.fromEntries(keys.map((k, j) => [k, wide * STARTS[(i * (j ? 4 * j + 3 : 1) + j * 2 + Math.floor(i / 15) * (j + 1) * j) % 15]]));
      const at = newton(fs, keys, start, Infinity, loose);
      if (!at || !eqs.every((r) => fits(r, at) && numeric.holds(r, at, { ...S.options, tolerance: 1e-10 }))) continue;
      if (S.rows.some((r) => r.op !== '=' && !numeric.holds(r, at, S.options))) continue;
      if (S.letters.size > 1 && keys.some((k) => Math.abs(at[k]) > 60 * wide)) continue;
      if (!solutions.some((s) => covers(s, at))) throw new Hard('пропущено решение ' + JSON.stringify(at));
    }
  }
  // Есть ли точка среди решений: у семейства при своих значениях свободных букв, у серии при каком-нибудь k
  function covers(s, at, eps = 1e-5) {
    if (s.region && !s.region.every((r) => numeric.holds(r, at, S.options))) return false;
    const list = [...s.b].map(([k, t]) => [k, t.v]);
    const series = [...new Set(list.flatMap(([, v]) => X.gens(v)).flatMap(letters))].filter((k) => S.letters.has(k));
    const close = (a, b) => a !== undefined && Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));
    const f = list.map(([k, v]) => [k, numeric.compile(forms.toAst(v), S.options)]);
    if (!series.length) return f.every(([k, g]) => close(g(at), at[k]));
    // Номер серии виден по неизвестной, в которой других серий нет; остальные номера перебираем
    const guess = {};
    for (const [key, v] of list) {
      const own = series.filter((k) => X.gens(v).some((g) => letters(g).includes(k)));
      if (own.length !== 1) continue;
      const [g] = f.filter(([k]) => k === key).map((x) => x[1]), a = g({ ...at, [own[0]]: 0 }), b = g({ ...at, [own[0]]: 1 });
      if (a !== undefined && b !== undefined && a !== b) guess[own[0]] = Math.round((at[key] - a) / (b - a));
    }
    const range = series.length === 1 ? 400 : series.length === 2 ? 30 : 8;
    const search = (i, ks) => {
      if (i === series.length) return f.every(([k, g]) => close(g(ks), at[k]));
      const own = guess[series[i]];
      if (own !== undefined) return search(i + 1, { ...ks, [series[i]]: own });
      for (let k = -range; k <= range; k++) if (search(i + 1, { ...ks, [series[i]]: k })) return true;
      return false;
    };
    return search(0, { ...at });
  }

  // Убирает повторы и решения, входящие в семейство: (0; 1) при (0; y)
  function distinct(solutions) {
    const sample = (s, i) => {
      const at = {};
      [...freeOf(s), ...S.parameters].forEach((k, j) => { at[k] = SAMPLES[(i * 3 + j * 4) % SAMPLES.length]; });
      S.letters.forEach((k) => { at[k] = [0, 1, -2][i % 3]; });
      if (s.region && !s.region.every((r) => numeric.holds(r, at, S.options))) return null;
      const own = {};
      for (const [k, t] of s.b) { own[k] = numeric.value(forms.toAst(t.v), at, S.options); if (own[k] === undefined) return null; }
      return { ...Object.fromEntries(Object.entries(at).filter(([k]) => !S.letters.has(k))), ...own };
    };
    const out = [];
    const rank1 = (s) => -freeOf(s).size * 100 - new Set([...s.b.values()].flatMap((t) => X.gens(t.v)).flatMap(letters).filter((k) => S.letters.has(k))).size * 10 + ([...s.b.values()].some((t) => t.approx) ? 1 : 0);
    for (const s of solutions.slice().sort((a, b) => rank1(a) - rank1(b))) {
      const points = Array.from({ length: s.region ? 13 : freeOf(s).size || S.parameters.length ? 9 : 3 }, (_, i) => sample(s, i)).filter(Boolean);
      if (!points.length || !out.some((o) => points.every((p) => covers(o, p, 1e-9)))) out.push(s);
    }
    return out;
  }

  // ---- Запись ----

  // v = v₀ + p₁·k + p₂·n
  function seriesParts(v) {
    const parts = [];
    for (const name of SERIES) {
      if (!S.letters.has(name) || !X.gens(v).some((g) => letters(g).includes(name))) continue;
      const zero = put(v, name, X.ZERO), p = X.sub(put(v, name, X.UNIT), zero);
      if (X.gens(p).some((g) => letters(g).includes(name)) || !X.same(v, X.add(zero, X.mul(p, X.genPow(X.symGen(S.nodes[name])))))) throw new Hard('номер серии входит не линейно');
      parts.push([name, p]);
      v = zero;
    }
    return { v, parts };
  }
  const isNumber = (a) => a.t === 'num' || (a.t === 'neg' && isNumber(a.x)) || a.approx;
  const isMixed = (a) => a.t === 'mixed' || (a.t === 'neg' && isMixed(a.x));

  function shown(key, t, only) { // { main, alt: { mixed, decimal, exact } }
    const name = S.nodes[key], { v, parts } = seriesParts(t.v);
    if (!parts.length) {
      const [[main], alt] = equation.display(name, t, { only });
      const other = {};
      for (const row of alt) {
        const kind = isMixed(row.r) ? 'mixed' : isNumber(row.r) || row.approx ? 'decimal' : 'fraction';
        other[kind] ??= row;
      }
      return { main, alt: other };
    }
    const [[k1, p1], ...rest] = parts;
    const [[main], [alt]] = equation.display(name, { v, p: p1, approx: t.approx }, { k: S.nodes[k1] });
    const tail = rest.map(([k, p]) => equation.series({ v: X.ZERO, p }, S.nodes[k]));
    const grow = (row) => (tail.length ? Object.assign(A.rel('=', row.l, A.add(row.r, ...tail)), row.approx ? { approx: true } : {}) : row);
    return { main: grow(main), alt: alt ? { decimal: grow(alt) } : {} };
  }

  // Первая неизвестная с серией получает k, вторая n; у первой шаг положительный, а начало ближайшее к нулю
  function renamed(solutions) {
    const keys = order(S.original), names = SERIES.filter((k) => !S.busy.has(k));
    names.forEach((k) => { S.nodes[k] = A.sym(k); });
    const nodes = names.map((k, i) => A.sym('t', 'k' + i));
    return solutions.map((s) => {
      const used = [], swap = {}, back = {};
      for (const key of keys) if (s.b.has(key)) for (const [k, p] of seriesParts(s.b.get(key).v).parts) {
        if (used.includes(k)) continue;
        const t = nodes[used.length], turn = X.isFree(p) || S.oneSided ? null : X.sign(p), start = seriesParts(s.b.get(key).v).v;
        const shift = turn && !X.isFree(start) ? BigInt(Math.floor(0.5 + 1e-9 - number(X.div(start, X.scale(p, Q(BigInt(turn))))))) : 0n; // (−p/2; p/2]
        swap[k] = A.add(...(shift ? [A.num(shift * BigInt(turn))] : []), turn && turn < 0 ? A.neg(t) : t);
        back[A.key(t)] = S.nodes[names[used.length]];
        used.push(k);
      }
      if (!used.length) return s;
      used.forEach((_, i) => S.letters.add(names[i]));
      const move = (v) => evaluate.toValue(replace(replace(forms.toAst(v), swap), back));
      return { ...s, b: new Map([...s.b].map(([k, t]) => [k, { ...t, v: X.gens(t.v).flatMap(letters).some((l) => S.letters.has(l)) ? move(t.v) : t.v }])) };
    });
  }

  function answer(solutions) {
    solutions = renamed(solutions).sort(byPlace);
    const keys = order(S.original), only = solutions.length === 1;
    const free = order(new Set(solutions.flatMap((s) => [...freeOf(s)])));
    const table = solutions.map((s) => keys.map((k) => (s.b.has(k) ? shown(k, s.b.get(k), only) : { main: A.rel('=', S.nodes[k], S.nodes[k]), alt: {} })));
    const main = table.map((row) => A.system(row.map((x) => x.main)));
    const alt = [];
    for (const kind of ['fraction', 'mixed', 'decimal']) {
      if (!table.some((row) => row.some((x) => x.alt[kind]))) continue;
      table.forEach((row) => { if (row.some((x) => x.alt[kind])) alt.push(A.system(row.map((x) => x.alt[kind] || (kind === 'decimal' ? x.main : x.alt.mixed || x.main)))); });
    }
    const conditions = joined(solutions), regions = solutions.filter((s) => freeOf(s).size), text = (s) => (s.region || []).map((r) => Calc.core.print(r)).join();
    // |x| + |y| = 6, |x + y| = 6: у каждого семейства свой промежуток, условие стоит рядом с решением
    const apart = regions.some((s) => text(s) !== text(regions[0]));
    if (apart && alt.length) throw new Hard('у семейств разные промежутки');
    const when = apart ? { when: solutions.map((s) => (freeOf(s).size && s.region) || []) } : {};
    if (!apart && regions.length && regions[0].region) conditions.push(...regions[0].region.filter((r) => !conditions.some((c) => A.equal(c, r))));
    const integer = [...S.letters].filter((k) => solutions.some((s) => [...s.b.values()].some((t) => X.gens(t.v).some((g) => letters(g).includes(k)))));
    const exact = main.every((s) => s.rows.every((r) => !r.approx));
    return { ...result('solutions', { main, alt, integer, exact }), ...when, ...(free.length ? { free: free.map((k) => S.nodes[k]) } : {}), ...(conditions.length ? { conditions } : {}) };
  }
  // Условия на параметры общие. Условие на свободную букву (y ≠ 1) пишем, только если решение одно: иначе его и так видно по знаменателю
  function joined(solutions) {
    const visible = ({ v }) => X.gens(v).flatMap(letters).every((k) => S.parameters.includes(k) || S.original.has(k)); // не про вспомогательные буквы
    const list = solutions.flatMap((s) => s.c.filter(visible).filter(({ v }) => solutions.length === 1 || !X.gens(v).flatMap(letters).some((k) => S.original.has(k))));
    return equation.conditions(list).filter((c) => A.freeVars(c).every((k) => S.parameters.includes(k) || solutions.some((s) => !s.b.has(k))));
  }

  const place = (s) => order(S.original).map((k) => {
    if (!s.b.has(k)) return 0;
    const at = {};
    S.letters.forEach((n) => { at[n] = 0; });
    return numeric.value(forms.toAst(s.b.get(k).v), at, S.options) ?? 0;
  });
  function byPlace(a, b) {
    const [p, q] = [place(a), place(b)];
    for (let i = 0; i < p.length; i++) if (Math.abs(p[i] - q[i]) > 1e-9 * Math.max(1, Math.abs(p[i]))) return p[i] - q[i];
    return 0;
  }

  // ---- Комплексные решения, если действительных нет ----

  function complexSolutions(eqs) {
    const keys = order(S.original);
    if (S.parameters.length || !eqs.every(polynomial)) return { list: [], unsure: false };
    X.context.complex = true;
    try {
      const every = complexGo(eqs.filter((P) => P.size), 0), found = every.filter((s) => keys.every((k) => s.has(k)));
      const at = (s) => Object.fromEntries(keys.map((k) => [k, numeric.value(forms.toAst(s.get(k)), {}, { complex: true })]));
      const options = { ...S.options, complex: true, tolerance: 1e-8 };
      const list = found.map((s) => ({ s, at: at(s) })).filter(({ at: z }) => S.rows.every((r) => numeric.holds(r, z, options)));
      // x/y + x/x = 1, x = 0: после сокращения y любое, а исходная строка не определена ни при каком
      for (const s of every) {
        if (found.includes(s)) continue;
        for (const y of [2.3, -0.7, 5.1]) {
          const z = Object.fromEntries(keys.filter((k) => !s.has(k)).map((k, i) => [k, { re: y + i, im: 0.37 * y }]));
          for (const [k, v] of s) z[k] = numeric.value(forms.toAst(v), z, { complex: true });
          if (S.rows.every((r) => numeric.holds(r, z, options))) throw new Hard('комплексное семейство');
        }
      }
      const unique = [];
      const flat = (z) => keys.flatMap((k) => [z[k].re, Math.abs(z[k].im), z[k].im]);
      for (const x of list) if (!unique.some((y) => flat(x.at).every((v, i) => Math.abs(v - flat(y.at)[i]) < 1e-9 * Math.max(1, Math.abs(v))))) unique.push(x);
      unique.sort((a, b) => { const [p, q] = [flat(a.at), flat(b.at)]; const i = p.findIndex((v, j) => Math.abs(v - q[j]) > 1e-9); return i < 0 ? 0 : p[i] - q[i]; });
      return { list: unique.map(({ s }) => A.system(keys.map((k) => A.rel('=', S.nodes[k], equation.rootNode(s.get(k)))))), unsure: false };
    } catch (e) {
      if (soft(e)) return { list: [], unsure: true };
      throw e;
    } finally { X.context.complex = false; }
  }
  function complexGo(eqs, depth) { // → [Map(буква → значение)]
    tick();
    if (depth > MAX_DEPTH) throw new Hard('глубина');
    const list = [];
    for (const P of eqs) {
      if (!P.size) continue;
      if (unknowns(P).length) { list.push(primitive(P)); continue; }
      const z = numeric.value(node(P), {}, { complex: true });
      if (!z || Math.hypot(z.re, z.im) < 1e-9) throw new Hard('ноль ли это');
      return [];
    }
    if (!list.length) { return [new Map()]; }
    const swap = (rest, key, v) => complexGo(rest.map((P) => put(value(P), key, v).n), depth + 1).map((s) => { let w = v; for (const [k, x] of s) w = put(w, k, x); return s.set(key, w); });
    for (const any of [false, true]) for (const P of list) for (const key of order(unknowns(P))) {
      const l = linearIn(P, key);
      if (!l || (unknowns(l.c.n).length > 0) !== any) continue;
      const rest = list.filter((R) => R !== P), v = X.neg(X.div(l.d, l.c));
      return [...swap(rest, key, v), ...(any ? complexGo([l.c.n, l.d.n, ...rest], depth + 1) : [])];
    }
    const alone = list.find((P) => unknowns(P).length === 1);
    if (alone) {
      const [key] = unknowns(alone), c = powers(alone, key).map(X.ratOf);
      if (!c.every(Boolean)) throw new Hard('комплексные коэффициенты');
      const den = c.reduce((s, q) => X.lcm(s, q.q), 1n), out = [];
      for (const f of roots.factor(roots.squareFree(c.map((q) => q.p * (den / q.q))))) {
        const [r, q, p] = f.map((x) => X.rat(Q(x)));
        if (f.length === 2) out.push(X.neg(X.div(r, q)));
        else if (f.length === 3) { const D = X.powRat(X.sub(X.mul(q, q), X.scale(X.mul(p, r), Q(4n))), X.HALF), t = X.scale(p, Q(2n)); out.push(X.div(X.sub(X.neg(q), D), t), X.div(X.add(X.neg(q), D), t)); } else throw new Hard('степень');
      }
      return out.flatMap((v) => swap(list.filter((R) => R !== alone), key, v));
    }
    const keys = order(new Set(list.flatMap(unknowns)));
    if (keys.length !== 2 || list.length < 2 || !list.every((P) => gensOf(P).every((g) => g.kind === 's'))) throw new Hard('комплексная система');
    const R = interpolated(list[0], list[1], keys[1], keys[0]);
    if (!R.size) throw new Hard('результант равен нулю');
    return complexGo([R, ...list], depth + 1);
  }

  // ---- Отбор по неравенствам ----

  // Серия и неравенства: sin x = 1/2, 0 < x < 2π. Неравенство с тригонометрией повторяется через несколько шагов серии,
  // остальные решаем методом интервалов: между их границами ничего не меняется, поэтому номера k перебираем только около границ.
  const REACH = 2000;
  function selected(s, rows, equations) {
    const names = [...new Set([...s.b.values()].flatMap((t) => X.gens(t.v)).flatMap(letters))].filter((k) => S.letters.has(k));
    if (!names.length) return accept(s, rows);
    if (S.parameters.length || freeOf(s).size || [...s.b.values()].some((t) => t.approx)) throw new Hard('отбор');
    let list = [{ s, from: -Infinity, to: Infinity }];
    for (const row of rows) list = list.flatMap((part) => (inequality.wavy(row, A.freeVars(row)[0]) ? residues(part, row, names) : between(part, row, names)));
    return list.flatMap(({ s: part, from, to, name }) => {
      if (from === -Infinity && to === Infinity) return [part];
      const at = (k) => ({ b: new Map([...part.b].map(([key, t]) => [key, { ...t, v: put(t.v, name, X.int(k)) }])), c: part.c });
      if (from === -Infinity || to === Infinity) return [{ ...part, side: to === Infinity ? 1 : -1, edge: to === Infinity ? from : to, name }];
      if (to - from >= MAX_SOLUTIONS) throw new Hard('слишком много решений');
      return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => checked(at(from + i), equations)).filter(Boolean);
    });
  }
  const exact = (s, name, k) => Object.fromEntries([...s.b].map(([key, t]) => [key, forms.toAst(put(t.v, name, X.int(k)))]));
  function residues(part, row, names) {
    if (names.length > 1 || part.name) throw new Hard('отбор');
    const [name] = names, own = [...part.s.b.keys()], F = X.sub(evaluate.toValue(row.l), evaluate.toValue(row.r));
    const f = numeric.compile(forms.toAst(own.reduce((v, k) => put(v, k, part.s.b.get(k).v), F)), S.options);
    const table = Array.from({ length: 25 }, (_, i) => f({ [name]: i - 12 }));
    const m = [1, 2, 3, 4, 5, 6].find((d) => table.every((x, i) => i < d || x === table[i - d] || Math.abs(x - table[i - d]) < 1e-9 * Math.max(1, Math.abs(x))));
    if (!m) throw new Hard('отбор');
    return Array.from({ length: m }, (_, r) => r).flatMap((r) => {
      const v = verdict(row, exact(part.s, name, r), S.options);
      if (v === null) throw new Hard('отбор');
      const step = X.add(X.scale(X.genPow(X.symGen(S.nodes[name])), Q(BigInt(m))), X.int(r));
      return v ? [{ ...part, s: { ...part.s, b: new Map([...part.s.b].map(([k, t]) => [k, { ...t, v: put(t.v, name, step) }])) } }] : [];
    });
  }
  function between(part, row, names) {
    const keys = A.freeVars(row);
    if (keys.length !== 1) throw new Hard('отбор');
    const t = part.s.b.get(keys[0]), { parts } = seriesParts(t.v), node1 = S.nodes[keys[0]];
    const { points, open } = inequality.axis([row], node1, S.options);
    if (!parts.length) { const v = verdict(row, { [keys[0]]: forms.toAst(t.v) }, S.options); if (v === null) throw new Hard('отбор'); return v ? [part] : []; }
    if (parts.length > 1 || (part.name && part.name !== parts[0][0]) || (names.length > 1)) throw new Hard('отбор');
    const [[name, p]] = parts, start = number(put(t.v, name, X.ZERO)), step = number(p);
    if (!points.length) return open[0] ? [part] : [];
    const near1 = points.map((q) => (q.x - start) / step), low = Math.floor(Math.min(...near1)) - 2, high = Math.ceil(Math.max(...near1)) + 2;
    if (!(high - low <= REACH)) throw new Hard('отбор далеко');
    const f = numeric.compile(forms.toAst(t.v), S.options), out = [];
    let run = null;
    for (let k = low; k <= high; k++) {
      tick();
      const x = f({ [name]: k }), close = points.some((q) => Math.abs(q.x - x) <= 1e-6 * Math.max(1, Math.abs(x)));
      const good = close ? verdict(row, exact(part.s, name, k), S.options) : open[points.filter((q) => q.x < x).length];
      if (good === null) throw new Hard('отбор');
      if (good && !run) out.push(run = { from: k === low ? -Infinity : k, to: k });
      if (good) run.to = k === high ? Infinity : k; else run = null;
    }
    return out.map((r) => ({ s: part.s, name, from: Math.max(r.from, part.from), to: Math.min(r.to, part.to) })).filter((r) => r.from <= r.to);
  }

  // ---- Одна неизвестная ----

  function oneLetter(rows, key) {
    const name = inequality.symbol(A.system(rows), key);
    const eqs = rows.filter((r) => r.op === '='), wavy = rows.some((r) => inequality.wavy(r, key));
    if (!wavy || !eqs.length) {
      const r = inequality.region(rows, name, S.options);
      if (r.kind === 'none' && eqs.length === rows.length) {
        const { list, unsure } = complexSolutions(eqs.map((q) => X.sub(evaluate.toValue(q.l), evaluate.toValue(q.r)).n));
        return { ...r, complex: list.map((s) => s.rows[0]), ...(unsure ? { real: true } : {}), variable: name };
      }
      return { ...r, variable: name };
    }
    let best = null;
    for (const eq of eqs) {
      let r;
      try { r = equation.items(eq, name, S.options); } catch (e) { if (soft(e)) continue; throw e; }
      if (!r.all && (!best || (best.items.some((t) => t.p) && !r.items.some((t) => t.p)))) best = { eq, items: r.items };
    }
    if (!best) return failed();
    const others = rows.filter((r) => r !== best.eq), equal = others.filter((r) => r.op === '='), unequal = others.filter((r) => r.op !== '=');
    let list = [];
    const K = SERIES.find((k) => k !== key);
    S.nodes[K] = A.sym(K); S.letters.add(K); S.busy = new Set([key]);
    for (const t of best.items) {
      if (!t.p) { const s = checked({ b: new Map([[key, t]]), c: [] }, rows); if (s) list.push(s); continue; }
      const m = turns(equal.map((r) => X.sub(evaluate.toValue(r.l), evaluate.toValue(r.r)).n), key, t);
      if (!m) throw new Hard('пересечение серий');
      for (let r = 0; r < m; r++) {
        const v = X.add(X.add(t.v, X.scale(t.p, Q(BigInt(r)))), X.mul(X.scale(t.p, Q(BigInt(m))), X.genPow(X.symGen(S.nodes[K]))));
        const s = checked({ b: new Map([[key, { v, approx: t.approx }]]), c: [] }, [best.eq, ...equal]);
        if (s) list.push(...(unequal.length ? selected(s, unequal, [best.eq, ...equal]) : [s]));
      }
    }
    // Серии в одну сторону: одну пишем с k ≥ 1, у нескольких сдвигаем начало, чтобы условие было общим: k ≥ 0
    const sides = list.filter((s) => s.side), condition = [];
    if (sides.length) {
      if (list.some((s) => s.side !== sides[0].side)) throw new Hard('серии с разных сторон');
      const one = list.length === 1;
      condition.push(A.rel(sides[0].side > 0 ? '>=' : '<=', S.nodes[K], one ? sides[0].edge : 0));
      if (!one) list = list.map((s) => ({ ...s, b: new Map([...s.b].map(([k, t]) => [k, { ...t, v: put(t.v, K, X.add(X.genPow(X.symGen(S.nodes[K])), X.int(s.edge))) }])) }));
      S.oneSided = true;
    }
    list = (sides.length ? list : distinct(list)).sort(byPlace);
    if (list.length > MAX_SOLUTIONS) return failed();
    if (!list.length) return { ...result('none'), variable: name };
    const r = { ...answer(list), ...(condition.length ? { conditions: condition } : {}) };
    const plain = (s) => s.rows[0];
    return { ...r, main: r.main.map(plain), alt: r.alt.map(plain), variable: name };
  }

  // ---- Точка входа ----

  function attempt(rows, eqs, unequal, letters1, unknown) {
    S.vars = new Set(unknown);
    S.original = new Set(unknown);
    S.parameters = letters1.filter((k) => !unknown.includes(k));
    S.reach = new Map(); S.factors = new Map(); S.letters = new Set(); S.busy = new Set(letters1); S.extra = 0;
    const F = eqs.map((r) => X.sub(evaluate.toValue(r.l), evaluate.toValue(r.r)));
    const start = (list) => go(list.map((v) => v.n), { approx: false, depth: 0, series: 0, pending: [] });
    let found;
    try { found = start(F); } catch (e) {
      if (!soft(e)) throw e;
      const short = F.map((v) => evaluate.tidy(v)); // sin²x + cos²x + y = 3
      if (short.every((v, i) => X.same(v, F[i]))) throw e;
      S.vars = new Set(unknown); S.letters = new Set();
      found = start(short);
    }
    let list = found.flatMap((s) => accept(s, eqs));
    list = distinct(list);
    if (unequal.length) list = distinct(list.flatMap((s) => selected(s, unequal, eqs)));
    if (list.some((s) => s.side)) throw new Hard('серия в одну сторону');
    if (!eqs.every((r, i) => linearForm(F[i].n, unknown) && X.pconst(F[i].d))) hunt(list);
    if (list.length > MAX_SOLUTIONS) throw new Hard('слишком много решений');
    list.sort(byPlace);
    if (list.length) return answer(list);
    const { list: complex, unsure } = unequal.length ? { list: [] } : complexSolutions(F.map((v) => v.n));
    return result('none', { complex, ...(unsure ? { real: true } : {}) });
  }

  // Одно уравнение с несколькими буквами: ответ точкой или «нет решений», если это сумма квадратов. Иначе null
  function definite(row, options = {}) {
    options = { angle: options.angle === 'deg' ? 'deg' : 'rad' };
    const names = order(A.freeVars(row));
    if (names.length < 2 || !A.some(row, (n) => ['pow', 'mul'].includes(n.t)) || A.some(row, (n) => ['fn', 'log', 'root', 'abs', 'fact'].includes(n.t)) || A.some(row, inequality.unfit)) return null;
    try {
      equation.open(row, options, names);
      S = { nodes: Object.fromEntries(names.map((k) => [k, inequality.symbol(row, k)])), options, rows: [row], vars: new Set(names), original: new Set(names), parameters: [], letters: new Set(), busy: new Set(names), reach: new Map(), factors: new Map(), extra: 0 };
      const F = X.sub(evaluate.toValue(row.l), evaluate.toValue(row.r));
      if (unknowns(F.n).length !== names.length || !squares([F.n], { approx: false, depth: 0, series: 0, pending: [] })) return null;
      const r = attempt([row], [row], [], names, names);
      return r.free ? null : { ...r, variables: names.map((k) => S.nodes[k]) }; // (x + a)² = 0 решаем как обычно, относительно x
    } catch (e) { if (soft(e) || e instanceof OnlyParameters) return null; throw e; }
  }

  function solve(ast, options = {}) {
    options = { angle: options.angle === 'deg' ? 'deg' : 'rad' };
    const flat = (a) => (a.t === 'system' ? a.rows.flatMap(flat) : [a]);
    const rows = flat(ast);
    if (!rows.length || rows.some((r) => r.t !== 'rel' || r.op === '≠' || A.some(r, inequality.unfit))) return failed();
    if (rows.length === 1) return Calc.engine.solve(rows[0], options);
    if (inequality.undefinedPart(ast, options)) return result('undefined');
    const live = [];
    let impossible = false;
    for (const row of rows) {
      if (A.freeVars(row).length) { live.push(row); continue; }
      const r = Calc.engine.solve(row, options); // строка без букв
      if (r.kind === 'none') impossible = true; else if (r.kind !== 'identity') return result(r.kind);
    }
    const whole = A.system(live), names = order(A.freeVars(whole));
    const tail = names.length === 1 ? { variable: inequality.symbol(whole, names[0]) } : names.length ? { variables: names.map((k) => inequality.symbol(whole, k)) } : {};
    if (impossible) return { ...result('none'), ...tail };
    if (!live.length) return result('identity');
    try {
      equation.open(whole, options, names);
      S = { nodes: Object.fromEntries(names.map((k) => [k, inequality.symbol(whole, k)])), options, rows: live, vars: new Set(names), original: new Set(names), parameters: [], letters: new Set(), busy: new Set(names), reach: new Map(), factors: new Map(), extra: 0 };
      if (names.length === 1) return oneLetter(live, names[0]);
      const eqs = live.filter((r) => r.op === '='), unequal = live.filter((r) => r.op !== '=');
      if (!eqs.length) return failed();
      const main = names.filter((k) => ['x', 'y', 'z'].includes(k.split('_')[0]));
      const unknown = names.length <= rows.filter((r) => r.op === '=').length ? names : order([...main, ...names.filter((k) => !main.includes(k)).slice(0, Math.max(0, eqs.length - main.length))]);
      let r;
      try { r = attempt(live, eqs, unequal, names, unknown); } catch (e) {
        if (!(e instanceof OnlyParameters) || unknown.length === names.length) throw e;
        r = attempt(live, eqs, unequal, names, names);
      }
      return { ...r, variables: order(S.original).map((k) => S.nodes[k]) };
    } catch (e) {
      if (!soft(e) && !(e instanceof OnlyParameters)) throw e;
      if (Calc.engine.system.debug) console.log(e);
      return failed();
    }
  }

  Calc.engine.system = { solve, definite };
})();
