'use strict';
// Ответ зависит от буквы: |x| = x + a, ax > 1, x³ + ax + 1 = 0. Разбор случаев.
//
//   cases(rel, { angle }) → { kind: 'cases', cases: [{ on, result }] }, или обычный результат, если случай один, или null
//     on: условия на букву, массив отношений и систем, верно хотя бы одно; result: обычный результат solve
//
// Один параметр (parametric). Формулы корней ищет equation.items, но при каких a какая из них годится, не выводится, а
// проверяется. Прямую a делят критические значения: где формулы совпадают, теряют смысл или перестают подходить. При
// нескольких числах из каждого куска задача решается обычным методом интервалов, и ответы обязаны совпасть с одним и тем же
// набором формул. Само критическое значение решается отдельно и точно. Потом случаи с одинаковым ответом склеиваются.
//
// Несколько букв: αx + β > 0 (случаи по знаку α) и кубические уравнения (случаи по дискриминанту, формулы Кардано и Виета).
//
// Всё, что вышло, сверяется с исходной строкой в сотнях точек (a, x). Не сошлось — null.
(function () {
  const { ast: A, numeric } = Calc.core;
  const X = Calc.engine.exact;
  const { evaluate, forms, equation, inequality, roots } = Calc.engine;
  const { Hard, soft, number } = equation;
  const { result, replace, symbol } = inequality;
  const BUDGET = 2000; // мс на задачу
  const FLIP = { '<': '>', '>': '<', '<=': '>=', '>=': '<=' };

  let until = 0;
  const hurry = () => { if (performance.now() > until) throw new Hard('время'); };
  const numberNode = (x) => { const s = A.num(String(Math.abs(x))); return x < 0 ? A.neg(s) : s; };
  const same = (a, b, e = 1e-9) => a === b || (Number.isFinite(a - b) && Math.abs(a - b) <= e * Math.max(1, Math.abs(a), Math.abs(b)));

  // ---- Один параметр ----

  function parametric(row, node, other, options) {
    const key = A.key(node), param = A.key(other), at = (a, extra) => ({ [param]: a, ...extra });
    const { formulas, critical } = collect(row, node, other, options);
    const compiled = formulas.map((n) => numeric.compile(n, options));

    // Ответ при одном числе вместо буквы: границы и куски. coarse: потерянные корни ищем по редкой сетке, готовый ответ ещё раз сверяет check
    const solveAt = (a) => {
      hurry();
      const put = replace(row, { [param]: a });
      if (inequality.undefinedPart(put, options)) return null;
      equation.open(put, options, [key]);
      try {
        const { points, open, closed } = inequality.axis([put], node, { ...options, coarse: true }), keep = points.map((_, i) => !(open[i] === closed[i] && closed[i] === open[i + 1]));
        return { xs: points.filter((_, i) => keep[i]).map((p) => p.x), closed: closed.filter((_, i) => keep[i]), open: [open[0], ...open.slice(1).filter((_, i) => keep[i])] };
      } catch (e) { if (e instanceof X.Undefined) return null; throw e; }
    };
    const patternAt = (a) => {
      const s = solveAt(numberNode(a));
      if (!s) return { ids: [], open: [false], closed: [] };
      const ids = s.xs.map((x) => {
        const near = compiled.map((f, i) => [i, Math.abs(f(at(a)) - x)]).filter(([, d]) => d <= 1e-8 * Math.max(1, Math.abs(x))).sort((p, q) => p[1] - q[1]);
        if (!near.length) throw new Hard('нет формулы для корня');
        return near[0][0];
      });
      return { ids, open: s.open, closed: s.closed };
    };

    // Куски прямой a и сами критические значения вперемежку, слева направо
    const list = [], n = critical.length;
    for (let j = 0; j <= n; j++) {
      const lo = j ? critical[j - 1].x : null, hi = j < n ? critical[j].x : null, found = inside(lo, hi).map(patternAt);
      if (found.some((p) => JSON.stringify(p) !== JSON.stringify(found[0]))) throw new Hard('пропущено критическое значение');
      list.push({ from: j - 1, to: j, left: false, right: false, pattern: found[0] });
      if (j < n) list.push({ point: j });
    }
    // Ответ в критической точке как множество; тот же, что даёт соседний кусок, — точка присоединяется к нему
    const setOf = ({ ids, open, closed }, a) => {
      const xs = ids.map((i) => compiled[i](at(a)));
      return xs.some((x) => x === undefined || !Number.isFinite(x)) ? null : plain(xs, open, closed);
    };
    for (let i = 1; i < list.length; i += 2) {
      const c = critical[list[i].point], s = solveAt(c.node), own = s ? plain(s.xs, s.open, s.closed) : [];
      const fits = [list[i + 1], list[i - 1]].filter((r) => { const v = setOf(r.pattern, c.x); return v && equalSets(v, own) && (own.length > 0 || !r.pattern.open.concat(r.pattern.closed).includes(true)); }); // 0 < x < a при a = 0 пусто: это отдельный случай
      fits.sort((p, q) => (q.pattern.ids.length > 0) - (p.pattern.ids.length > 0));
      if (fits.length) { list[i].joined = fits; fits[0][fits[0] === list[i + 1] ? 'left' : 'right'] = true; }
    }
    // Соседние куски с одним и тем же ответом
    const text = (p) => JSON.stringify(p), groups = [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (r.point !== undefined) { if (!r.joined) groups.push({ on: [{ point: r.point }], pattern: null }); continue; }
      const twin = groups.find((g) => g.pattern && text(g.pattern) === text(r.pattern)), last = twin?.on.at(-1), gap = list[i - 1]?.joined;
      if (last && last.to === r.from && gap?.includes(r) && gap.includes(list[i - 2])) { last.to = r.to; last.right = r.right; continue; }
      const own = { from: r.from, to: r.to, left: r.left, right: r.right };
      if (twin) twin.on.push(own); else groups.push({ on: [own], pattern: r.pattern });
    }

    const out = groups.map((g) => ({
      top: Math.max(...g.on.map((p) => (p.point !== undefined ? critical[p.point].x : p.to < n ? critical[p.to].x - 1e-12 : Infinity))),
      on: conditions(g.on, critical, other),
      result: g.pattern ? written(g.pattern, formulas, node, row) : exactly(replace(row, { [param]: critical[g.on[0].point].node }), node, options),
    }));
    out.sort((a, b) => b.top - a.top);
    const done = out.map(({ on, result: r }) => ({ on, result: r }));
    check(row, key, done, options, [param], [...samplesNear(critical.map((c) => c.x)), ...[0, 1, 2, 3, 4, 5, 0.5, 0.25].flatMap((x) => [x, -x]), ...critical.map((c) => c.x).filter((x) => Number(x.toFixed(3)) === x)].map((a) => at(a)));
    return done;
  }

  // Формулы корней и границ, критические значения параметра: { x, node } по возрастанию
  function collect(row, node, other, options) {
    const letters = [A.key(node), A.key(other)], key = A.key(node), param = A.key(other);
    equation.open(row, options, letters);
    const record = [], formulas = [], add = (n) => { if (!formulas.some((m) => A.equal(m, n))) formulas.push(n); };
    const edges = equation.breakpoints(row, node), seen = [];
    for (const e of [A.sub(row.l, row.r), ...edges]) {
      hurry();
      if (!A.freeVars(e).includes(key) || seen.some((s) => A.equal(s, e))) continue;
      seen.push(e);
      const s = equation.items(A.rel('=', e === seen[0] && !edges.includes(e) ? row.l : e, e === seen[0] && !edges.includes(e) ? row.r : A.num(0)), node, { ...options, apart: true, record });
      if (s.items.some((t) => t.p || t.approx)) throw new Hard('серия с параметром');
      s.items.forEach((t) => add(equation.rootNode(t.v)));
      s.conditions.forEach((c) => c.v && record.push(forms.toAst(c.v)));
    }
    if (formulas.length > 6) throw new Hard('много формул');
    const zeros = record.slice(), critical = [];
    // Лишние корни появляются, когда раскрываем модуль или возводим в степень: корень годится, пока правая часть √(…) = … ≥ 0
    const picky = A.some(row, (n) => ['root', 'abs', 'pow', 'log', 'fn'].includes(n.t) && A.freeVars(n).includes(key) && !(n.t === 'pow' && A.rational(n.n)?.q === 1n));
    zeros.push(...equation.breakpoints(row, other).filter((e) => !A.freeVars(e).includes(key)));
    formulas.forEach((f, i) => {
      zeros.push(...equation.breakpoints(A.rel('=', f, A.num(0)), other), ...formulas.slice(0, i).map((g) => A.sub(f, g)));
      const put = replace(row, { [key]: f });
      zeros.push(...equation.breakpoints(put, other), ...(picky ? [put.l, put.r] : []));
    });
    const done = [];
    if (options.round) for (const x of [-1, 0, 1]) critical.push({ x, node: numberNode(x) });
    for (let e of zeros) {
      e = bare(e);
      if (A.freeVars(e).join() !== param || done.some((d) => A.equal(d, e))) continue;
      done.push(e);
      hurry();
      let s;
      try { s = equation.items(A.rel('=', e, A.num(0)), other, options); } catch (error) {
        if (!soft(error)) throw error;
        if (crossed(e, param, options)) throw error; // нуль есть, а точно не найден
        continue;
      }
      for (const t of s.items) {
        if (t.p || t.approx) throw new Hard('критическое значение приближённое');
        const x = number(t.v);
        if (!critical.some((c) => same(c.x, x, 1e-11))) critical.push({ x, node: forms.toAst(t.v) });
      }
    }
    if (critical.length > 9) throw new Hard('много критических значений');
    return { formulas, critical: critical.sort((a, b) => a.x - b.x) };
  }
  function bare(e) { // нули √f и |f| те же, что у f
    return e.t === 'root' || e.t === 'abs' || e.t === 'neg' ? bare(e.x) : e;
  }
  function crossed(e, param, options) {
    const f = numeric.compile(e, options);
    return roots.scan((a) => f({ [param]: a }), roots.grid({ step: 0.05, far: 1e6, near: 1e-6 }), (a) => numeric.estimate(e, { [param]: a }, options)).length > 0;
  }

  // Короткие десятичные числа внутри куска: с ними обычный решатель справляется точно
  function inside(lo, hi) {
    if (lo === null && hi === null) return [-7.3, -1.1, 0.4, 19];
    if (lo === null) return [0.7, 2.9, 23].map((d) => round(hi - d, 0.05));
    if (hi === null) return [0.7, 2.9, 23].map((d) => round(lo + d, 0.05));
    return [0.41, 0.13, 0.86].map((q) => round(lo + (hi - lo) * q, (hi - lo) * 0.05));
  }
  function round(x, e) {
    for (let d = 0; d < 13; d++) { const y = Number(x.toFixed(d)); if (Math.abs(y - x) <= e) return y; }
    throw new Hard('слишком близкие критические значения');
  }
  const samplesNear = (xs) => {
    const list = [-31.7, -12.3, -7.1, -4.9, -3.21, -2.3, -1.57, -0.83, -0.41, -0.12, 0.17, 0.36, 0.71, 1.29, 1.83, 2.61, 3.37, 4.7, 8.9, 27.3];
    for (const x of xs) for (const d of [1e-3, 0.05]) list.push(x - d, x + d);
    return list;
  };

  // ---- Множества ----

  // Границы и куски → [[от, до, входит ли левый край, правый]]; одинаковые границы сливаются
  function plain(xs, open, closed) {
    const out = [];
    const put = (lo, hi, l, r) => {
      const prev = out.at(-1);
      if (lo !== hi && same(lo, hi)) { if (!l || !r) return; hi = lo; }
      if (lo === hi && !(l && r)) return;
      if (prev && prev[1] === lo && (prev[3] || l)) { prev[1] = hi; prev[3] = r; return; }
      if (prev && lo === hi && same(prev[1], lo)) { prev[3] = true; return; }
      out.push([lo, hi, l, r]);
    };
    const order = xs.map((x, i) => i), sorted = order.every((i) => !i || xs[i] >= xs[i - 1] || same(xs[i], xs[i - 1]));
    if (!sorted) return [[NaN]];
    xs = xs.map((x, i) => (i && same(x, xs[i - 1]) ? xs[i - 1] : x));
    for (let i = 1; i < xs.length; i++) if (same(xs[i], xs[i - 1])) xs[i] = xs[i - 1];
    for (let j = 0; j <= xs.length; j++) {
      const lo = j ? xs[j - 1] : -Infinity, hi = j < xs.length ? xs[j] : Infinity;
      if (open[j] && lo !== hi) put(lo, hi, j > 0 && closed[j - 1], j < xs.length && closed[j]);
      if (j < xs.length && closed[j]) put(hi, hi, true, true);
    }
    return out;
  }
  const equalSets = (a, b) => a.length === b.length && a.every((p, i) => same(p[0], b[i][0], 1e-7) && same(p[1], b[i][1], 1e-7) && p[2] === b[i][2] && p[3] === b[i][3]);

  // ---- Запись ----

  // Куски прямой a → отношения: a > 2, −2 < a < 2, a ≠ 0
  function conditions(parts, critical, other) {
    const n = critical.length, rel = (op, j) => A.rel(op, other, critical[j].node);
    const spans = parts.filter((p) => p.point === undefined).sort((p, q) => p.from - q.from);
    if (spans.length === parts.length && spans.length > 1 && spans[0].from < 0 && spans.at(-1).to === n && spans.every((p, i) => !i || (p.from === spans[i - 1].to && !p.left && !spans[i - 1].right))) {
      const out = spans.slice(1).map((p) => rel('≠', p.from));
      return [out.length > 1 ? A.system(out) : out[0]];
    }
    return parts.map((p) => {
      if (p.point !== undefined) return rel('=', p.point);
      const own = [];
      if (p.from >= 0) own.push(rel(p.left ? '>=' : '>', p.from));
      if (p.to < n) own.push(rel(p.right ? '<=' : '<', p.to));
      return own.length === 1 ? own[0] : A.system(own);
    });
  }
  function written({ ids, open, closed }, formulas, node) {
    const at = (op, j) => A.rel(op, node, formulas[ids[j]]);
    if (!open.includes(true)) {
      const main = ids.flatMap((_, j) => (closed[j] ? [at('=', j)] : []));
      return main.length ? result('solutions', { main, variable: node }) : result('none');
    }
    if (open.every(Boolean)) return result('identity', { main: ids.flatMap((_, j) => (closed[j] ? [] : [at('≠', j)])), variable: node });
    const main = [];
    for (let j = 0; j <= ids.length; j++) {
      if (!open[j]) { if (j < ids.length && closed[j] && !open[j + 1]) main.push(at('=', j)); continue; }
      const own = j ? [at(closed[j - 1] ? '>=' : '>', j - 1)] : [];
      while (j < ids.length && closed[j] && open[j + 1]) j++;
      if (j < ids.length) own.push(at(closed[j] ? '<=' : '<', j));
      main.push(own.length === 1 ? own[0] : A.system(own));
    }
    return result('intervals', { main, variable: node });
  }
  // При критическом значении буквы: обычный решатель
  function exactly(row, node, options) {
    const r = row.op === '=' ? whole(row, node, options) : inequality.solve(row, options);
    if (r.kind === 'undefined') return result('none');
    if (!['solutions', 'intervals', 'identity', 'none'].includes(r.kind) || r.integer?.length) throw new Hard('критический случай');
    return { ...r, complex: [], alt: [], variable: node };
  }
  // |x| = x: уравнению подходит промежуток. Его, как и неравенство, решает метод интервалов
  function whole(row, node, options) {
    const r = equation.solve(row, options);
    if (r.kind !== 'failed') return r;
    equation.open(row, options, [A.key(node)]);
    return inequality.region([row], node, options);
  }

  // ---- Сверка ----

  // Ровно один случай подходит каждому набору букв, и его ответ совпадает с исходной строкой в точках x
  function check(row, key, list, options, params, envs) {
    const solid = (n) => numeric.compile(n, options), l = solid(row.l), r = solid(row.r);
    let seen = 0;
    const loose = (q, env) => numeric.holds(q, env, options);
    for (const env of envs) {
      hurry();
      const own = list.filter((c) => c.on.some((q) => loose(q, env)));
      if (own.length !== 1) throw new Hard('случаи');
      const { kind, main } = own[0].result, value = (q) => numeric.value(q.r, env, options);
      const f = (x) => { const e = { ...env, [key]: x }, a = l(e), b = r(e); return a === undefined || b === undefined ? undefined : a - b; };
      const edges = main.flatMap((q) => (q.t === 'system' ? q.rows : [q])).map(value);
      if (edges.some((x) => x === undefined || !Number.isFinite(x))) throw new Hard('формула не определена');
      const has = (x) => (kind === 'identity' ? !edges.some((e) => same(e, x)) : kind === 'none' ? false : main.some((q) => (q.op === '=' ? same(value(q), x, 1e-7) : numeric.holds(q, { ...env, [key]: x }, options))));
      if (kind === 'solutions' || row.op === '=') {
        for (const q of main) if (q.op === '=' && !numeric.holds(row, { ...env, [key]: value(q) }, { ...options, tolerance: 1e-7 })) throw new Hard('корень не подошёл');
      }
      const points = [...edges.flatMap((x) => [1e-3, 0.3].flatMap((d) => [x - d * Math.max(1, Math.abs(x)), x + d * Math.max(1, Math.abs(x))])), -57.1, -13.7, -5.3, -2.7, -1.43, -0.61, -0.23, 0.13, 0.47, 0.91, 1.71, 2.9, 6.3, 15.1, 83.9];
      for (const x of points) {
        if (edges.some((e) => Math.abs(e - x) < 5e-4)) continue;
        const d = f(x), e = { ...env, [key]: x }, size = Math.max(1, Math.abs(l(e) || 0));
        if (row.op === '=') { // корень рядом с пробной точкой не считаем
          const zero = d !== undefined && Math.abs(d) < 1e-13 * size;
          if (kind !== 'solutions' && kind !== 'none' && has(x) !== zero) throw new Hard('сверка');
          if ((kind === 'solutions' || kind === 'none') && zero) throw new Hard('сверка');
        } else {
          if (d !== undefined && Math.abs(d) < 1e-9 * size) continue;
          const want = d !== undefined && (row.op[0] === '>' ? d > 0 : d < 0);
          if (has(x) !== want) throw new Hard('сверка');
        }
        seen++;
      }
      if (row.op === '=' && (kind === 'solutions' || kind === 'none')) { // ни одного потерянного корня
        const safe = (x) => numeric.estimate(A.sub(row.l, row.r), { ...env, [key]: x }, options);
        for (const { x, kind: way } of roots.scan(f, roots.grid({ from: -30, to: 30, step: 0.07, far: 0, near: 0 }), safe)) if (way === 'cross' && !edges.some((e) => same(e, x, 1e-6))) throw new Hard('потерян корень');
      }
    }
    if (seen < 100) throw new Hard('сверить не удалось');
  }
  const VALUES = [2, 3.1, 1.5, -1.3, 0.7, 5.2, -2.6, 0.35, 7.1, -0.45, -4.2];
  function mixed(params, count = 60) {
    return Array.from({ length: count }, (_, i) => Object.fromEntries(params.map((k, j) => [k, VALUES[(i * (j + 1) + j * 5 + Math.floor(i / 11) * j) % VALUES.length]])));
  }

  // ---- αx + β > 0, буквы и в α ----

  function linear(row, node, options, letters) {
    const key = A.key(node), params = letters.filter((k) => k !== key);
    equation.open(row, options, letters);
    if (equation.breakpoints(row, node).length || equation.breakpoints(row, symbol(row, params[0])).length) return null;
    const c = coefficients(row, node, 1);
    if (!c || !X.isFree(c[1])) return null;
    const [beta, alpha] = c, zero = A.num(0), bound = forms.toAst(X.div(X.neg(beta), alpha));
    const simple = (op, v) => { // α > 0 → a > 0, a > b
      const q = A.rel(op, forms.toAst(v), zero);
      if (!X.isFree(v)) return q;
      equation.open(q, options, A.freeVars(q));
      for (const k of A.freeVars(q).sort(equation.rank)) {
        const r = inequality.linear(op === '=' ? A.rel('>', q.l, q.r) : q, symbol(q, k), options);
        if (r && r.main.length === 1) return op === '=' ? A.rel('=', r.main[0].l, r.main[0].r) : r.main[0];
      }
      return q;
    };
    const zeroAt = simple('=', alpha), list = [];
    let rest = beta; // β при α = 0
    if (zeroAt.l.t === 'sym') { equation.open(row, options, letters); rest = evaluate.toValue(replace(forms.toAst(beta), { [A.key(zeroAt.l)]: zeroAt.r })); }
    const flat = (op, r) => { const q = simple(op, rest); list.push({ on: [A.system([zeroAt, q])], result: r }); };
    const side = (op, on) => list.push({ on: [on], result: result('intervals', { main: [A.rel(op, node, bound)], variable: node }) });
    side(row.op, simple('>', alpha));
    if (X.isFree(rest)) {
      const opposite = { '>': '<=', '<': '>=', '>=': '<', '<=': '>' }[row.op];
      flat(row.op, result('identity', { variable: node }));
      flat(opposite, result('none'));
    } else {
      const s = X.isZero(rest) ? 0 : X.sign(rest), holds = row.op[0] === '>' ? s > 0 : s < 0;
      list.push({ on: [zeroAt], result: holds || (s === 0 && row.op.endsWith('=')) ? result('identity', { variable: node }) : result('none') });
    }
    side(FLIP[row.op], simple('<', alpha));
    const envs = mixed(params, 90);
    if (zeroAt.l.t === 'sym') for (const env of mixed(params, 24)) envs.push({ ...env, [A.key(zeroAt.l)]: numeric.value(zeroAt.r, env, options) });
    check(row, key, list, options, params, envs.filter((e) => numeric.value(zeroAt.r, e, options) !== undefined));
    return list;
  }
  // Коэффициенты многочлена от node степени не выше top: [c0, c1, …] или null
  function coefficients(row, node, top) {
    const F = X.sub(evaluate.toValue(row.l), evaluate.toValue(row.r)), g = X.symGen(node), key = A.key(node), out = [];
    const has = (v) => A.freeVars(forms.toAst(v)).includes(key);
    if (has(X.fromPoly(F.d))) return null;
    for (const t of F.n.values()) {
      const f = t.m.find((x) => x.g === g), i = f ? (f.e.q === 1n ? Number(f.e.p) : NaN) : 0, rest = X.fromPoly(X.poly(t.c, t.m.filter((x) => x !== f)));
      if (!(i >= 0 && i <= top) || has(rest)) return null;
      while (out.length <= i) out.push(X.ZERO);
      out[i] = X.add(out[i], rest);
    }
    const d = X.fromPoly(F.d);
    return out.length === top + 1 ? out.map((v) => X.div(v, d)) : null;
  }

  // ---- x³ + ax + 1 = 0 ----

  function cubic(row, node, options, letters) {
    const key = A.key(node), params = letters.filter((k) => k !== key);
    equation.open(row, options, letters);
    const c = coefficients(row, node, 3);
    if (!c || !X.ratOf(c[3])) return null;
    const q = (a, b = 1n) => X.Q(BigInt(a), BigInt(b)), [D, C, B] = c.slice(0, 3).map((v) => X.div(v, c[3])), shift = X.scale(B, q(1, 3));
    const p = evaluate.tidy(X.sub(C, X.scale(X.mul(B, B), q(1, 3))));
    const r = evaluate.tidy(X.add(X.sub(X.scale(X.mul(B, X.mul(B, B)), q(2, 27)), X.scale(X.mul(B, C), q(1, 3))), D));
    if (X.isZero(p) || X.isZero(r)) return null;
    const P = forms.toAst(p), R = forms.toAst(r), S = forms.toAst(shift), num = (n) => A.num(String(n)), half = forms.toAst(X.scale(r, q(-1, 2)));
    const moved = (n) => (X.isZero(shift) ? n : A.sub(n, S)), eq = (n) => A.rel('=', node, moved(n));
    const inner = forms.toAst(X.add(X.scale(X.mul(r, r), q(1, 4)), X.scale(X.mul(p, X.mul(p, p)), q(1, 27))));
    const root = (sign) => A.root(sign > 0 ? A.add(half, A.root(inner, num(2))) : A.sub(half, A.root(inner, num(2))), num(3));
    const one = result('solutions', { main: [eq(A.add(root(1), root(-1)))], variable: node });
    // Три корня: 2√(−p/3)·cos((arccos(3r/(2p)·√(−3/p)) − 2πk)/3)
    const sqrt = (v) => (X.isFree(v) || X.sign(v) < 0 ? A.root(forms.toAst(v), num(2)) : forms.toAst(X.powRat(v, q(1, 2)))), third = X.div(X.rat(q(-3)), p), front = X.div(X.scale(r, q(3, 2)), p);
    const cosine = X.isFree(p) || X.sign(p) > 0 ? A.mul(forms.toAst(front), sqrt(third)) : forms.toAst(X.mul(front, X.powRat(third, q(1, 2))));
    const long = X.scale(p, q(-1, 3)), size = X.isFree(p) || X.sign(p) > 0 ? A.mul(num(2), sqrt(long)) : forms.toAst(X.scale(X.powRat(long, q(1, 2)), q(2)));
    const angle = (k) => { const a = A.fn('arccos', cosine), back = options.angle === 'deg' ? { t: 'deg', d: num(360 * k) } : A.mul(num(2 * k), A.constant('pi')); return A.div(k ? A.sub(a, back) : a, num(3)); };
    const three = result('solutions', { main: [2, 1, 0].map((k) => eq(A.mul(size, A.fn('cos', angle(k))))), variable: node });
    const twice = [X.div(X.scale(r, q(3)), p), X.div(X.scale(r, q(-3, 2)), p)].map((v) => forms.toAst(X.sub(v, shift))); // при нулевом дискриминанте
    // Знак дискриминанта: 27r² + 4p³
    const whole = X.add(X.scale(X.mul(r, r), q(27)), X.scale(X.mul(p, X.mul(p, p)), q(4))), sign = forms.toAst(X.fromPoly(whole.n));
    const list = [];
    let envs;
    if (params.length === 1) {
      const other = symbol(row, params[0]), solved = (op) => { hurry(); return op === '=' ? equation.solve(A.rel(op, sign, num(0)), options) : inequality.solve(A.rel(op, sign, num(0)), options); };
      const [more, zero, less] = ['>', '=', '<'].map(solved);
      if ([more, zero, less].some((s) => !['intervals', 'solutions', 'none', 'identity'].includes(s.kind) || !s.exact)) return null;
      if (more.kind === 'identity' && !more.main.length) list.push({ on: [A.rel('=', num(0), num(0))], result: one }); else if (more.kind !== 'none') list.push({ on: more.kind === 'identity' ? [more.main.length > 1 ? A.system(more.main) : more.main[0]] : more.main, result: one });
      for (const z of zero.main) {
        const put = { [params[0]]: z.r }, value = (n) => { equation.open(row, options, letters); return forms.toAst(evaluate.tidy(evaluate.toValue(replace(n, put)))); };
        const flat = numeric.value(P, { [params[0]]: numeric.value(z.r, {}, options) }, options) === 0;
        const at = (flat ? [moved(num(0))] : twice).map(value).sort((a, b) => numeric.value(a, {}, options) - numeric.value(b, {}, options));
        list.push({ on: [z], result: result('solutions', { main: at.map((v) => A.rel('=', node, v)), variable: node }) });
      }
      if (less.kind === 'intervals') list.push({ on: less.main, result: three });
      const xs = zero.main.map((z) => numeric.value(z.r, {}, options));
      list.sort((a, b) => Math.max(...b.on.map((x) => reach(x, options))) - Math.max(...a.on.map((x) => reach(x, options))));
      envs = samplesNear(xs).map((a) => ({ [A.key(other)]: a }));
      envs.push(...xs.map((a) => ({ [A.key(other)]: a })));
    } else {
      const on = (op) => A.rel(op, sign, num(0)), strip = (n) => (n.t === 'neg' ? n.x : n), lead = strip(P), free = strip(R), turned = P.t === 'neg' ? -1 : 1, side = R.t === 'neg' ? -1 : 1;
      list.push({ on: [on('>')], result: one });
      list.push({ on: [A.system([on('='), A.rel('≠', lead, num(0))])], result: result('solutions', { main: twice.map((v) => A.rel('=', node, v)), variable: node }) });
      list.push({ on: [A.system([A.rel('=', lead, num(0)), A.rel('=', free, num(0))])], result: result('solutions', { main: [eq(num(0))], variable: node }) });
      list.push({ on: [on('<')], result: three });
      envs = mixed(params, 90);
      if (lead.t === 'sym' && free.t === 'sym') envs.push(...[1, -1, 2, -0.5, 3].map((t) => ({ [A.key(lead)]: turned * -3 * t * t, [A.key(free)]: side * 2 * t * t * t })), { [A.key(lead)]: 0, [A.key(free)]: 0 });
      else return null;
    }
    const strict = envs.filter((e) => list.filter((c1) => c1.on.some((x) => numeric.holds(x, e, options))).length === 1);
    if (strict.length < envs.length - 6) return null;
    check(row, key, list, options, params, strict);
    return list;
  }
  const reach = (q, options) => (q.t === 'system' ? Math.min(...q.rows.map((x) => reach(x, options))) : q.op[0] === '>' ? Infinity : numeric.value(q.r, {}, options) - (q.op === '<' ? 1e-9 : 0));

  // ---- Точка входа ----

  // round: проверить и круглые a = 0, 1, −1 — известно, что при каком-то из них обычный ответ неполон
  function cases(row, options = {}, round = false) {
    options = { round, angle: options.angle === 'deg' ? 'deg' : 'rad' };
    const letters = A.freeVars(row).sort(equation.rank);
    if (letters.length < 2 || letters.length > 5 || row.op === '≠' || A.some(row, (n) => inequality.unfit(n) || n.t === 'fact')) return null;
    if (letters.some((key) => inequality.wavy(row, key))) return null;
    until = performance.now() + BUDGET;
    const node = symbol(row, letters[0]);
    const attempt = (f) => { try { return f(); } catch (e) { if (soft(e)) return null; throw e; } };
    const list = (letters.length > 2 && row.op !== '=' && attempt(() => linear(row, node, options, letters)))
      || (letters.length === 2 && attempt(() => parametric(row, node, symbol(row, letters[1]), options)))
      || (row.op === '=' && attempt(() => cubic(row, node, options, letters)));
    if (!list || !list.length) return null;
    if (list.length === 1) return list[0].result;
    return result('cases', { cases: list, variable: node });
  }

  Calc.engine.cases = cases;
})();
