'use strict';
// Неравенства и системы с одной неизвестной: метод интервалов.
//
//   inequality.solve(rel, { angle })          одно неравенство
//   inequality.axis(rows, node, options)      строки (уравнения и неравенства) с одной буквой node: пересечение решений.
//                                             Настройки должны быть открыты (equation.open). Hard, если не установлено
//   inequality.region(rows, node, options)    то же, но сразу ответ; понимает и периодические границы: sin x > 1/2
//   inequality.split(rel, { angle })         уравнение с одним параметром, у корней которого разные условия, или null
//   inequality.verdict(rel, put, options)     верно ли отношение, если буквы заменить узлами put[буква]: true, false, null
//   inequality.sets(main)                     части ответа → промежутки [{ lo, hi, left, right }] для записи (−∞; 2) ∪ [3; 5]
//
// Ось делят корни уравнения «левая = правая» и точки, где меняется область определения или знак модуля. Их ищет
// equation.items (точно, с проверкой и перебором), поэтому внутри каждого куска знак постоянен: его определяет
// независимый вычислитель в десятках точек, и если точки одного куска расходятся, ответ failed. Сами границы
// проверяются отдельно точной подстановкой: так получаются выколотые и изолированные точки.
//
// Периодические границы (sin x > 1/2): те же куски, но на окружности длиной в общий период, ответ серией с k ∈ ℤ.
// Если другие строки держат x на отрезке (sin x > 0, 0 < x < 10), границы разворачиваются в обычный список.
//
// x·sin x > 0 — границ бесконечно много, но общего периода нет: rays.js. Буквы-параметры — cases.js.
(function () {
  const { ast: A, numeric } = Calc.core;
  const X = Calc.engine.exact;
  const { evaluate, forms, equation } = Calc.engine;
  const { Hard, soft, number, tick } = equation;

  const result = (kind, extra) => ({ kind, main: [], alt: [], complex: [], integer: [], exact: true, ...extra });
  const UNFIT = (n) => ['diff', 'int', 'lim', 'system'].includes(n.t) || (n.t === 'const' && (n.name === 'i' || n.name === 'inf'));
  const compare = (op, s) => ({ '=': s === 0, '≠': s !== 0, '<': s < 0, '>': s > 0, '<=': s <= 0, '>=': s >= 0 }[op]);
  const strict = (op) => op === '<' || op === '>' || op === '≠';

  // ---- Проверка в точке ----

  const replace = (a, put) => (a.t === 'sym' ? put[A.key(a)] || a : A.children(a).length ? A.map(a, (c) => replace(c, put)) : a);

  function verdict(row, put, options) {
    const l = replace(row.l, put), r = replace(row.r, put);
    const a = numeric.estimate(l, {}, options), b = numeric.estimate(r, {}, options);
    if (!a || !b) return false;
    if (Number.isFinite(a.v) && Number.isFinite(b.v)) {
      const e = 4 * (a.e + b.e) + 1e-13 * Math.max(Math.abs(a.v), Math.abs(b.v));
      if (Math.abs(a.v - b.v) > e) return compare(row.op, a.v - b.v);
    }
    try {
      X.refresh();
      let d = X.sub(evaluate.toValue(l), evaluate.toValue(r));
      if (!X.isZero(d) && !X.ratOf(d)) d = evaluate.tidy(d);
      return compare(row.op, X.isZero(d) ? 0 : X.sign(d));
    } catch (e) {
      if (e instanceof X.Undefined) return false;
      if (soft(e)) return null;
      throw e;
    }
  }

  // Число double: true, false или null, если стороны неразличимы
  function test(row, sides, env, options) {
    const l = sides[0](env), r = sides[1](env);
    if (l === undefined || r === undefined) { // не определено или переполнение: 3^20000 − 3^10000
      const sure = numeric.estimate(row.l, env, options) && numeric.estimate(row.r, env, options);
      return sure ? null : false;
    }
    const plain = Object.values(env).every((x) => Math.abs(x) < 1e6); // при x = 10⁴⁰ в x − x + 5 остаётся одна погрешность
    if (plain && Number.isFinite(l) && Number.isFinite(r) && Math.abs(l - r) > 1e-6 * Math.max(Math.abs(l), Math.abs(r))) return compare(row.op, l - r);
    if (l === r && !Number.isFinite(l)) return null;
    const a = numeric.estimate(row.l, env, options), b = numeric.estimate(row.r, env, options);
    if (!a || !b) return false;
    const d = a.v - b.v;
    return Math.abs(d) > 4 * (a.e + b.e) ? compare(row.op, d) : null;
  }

  // ---- Ось ----

  const wavy = (row, key) => A.some(row, (n) => (n.t === 'fact' || (n.t === 'fn' && A.TRIG.includes(n.name))) && A.freeVars(n).includes(key));

  // Узлы, в нулях которых строка не определена (остальные края ОДЗ в неё входят)
  function holes(row) {
    const out = new Set();
    A.some(row, (n) => {
      if (n.t === 'div') out.add(n.b);
      if (n.t === 'log' || (n.t === 'fn' && n.name === 'ln')) out.add(n.x);
      if (n.t === 'pow') { const r = A.rational(n.n); if (r && r.p <= 0n) out.add(n.x); }
      return false;
    });
    return out;
  }

  const MANY = 60;
  function cuts(rows, node, options, range) { // range: [от, до], внутри которого разворачиваем серии
    const points = [];
    const flat = new Set(); // строки, где стороны совпадают на целых промежутках
    const push = (t, i, kind) => {
      if (t.p) {
        if (!range) throw new Hard('периодические границы');
        const x = number(t.v), p = number(t.p), from = Math.ceil((range[0] - x) / p - 1e-6), to = Math.floor((range[1] - x) / p + 1e-6);
        if (!(to - from <= MANY)) throw new Hard('слишком много границ');
        for (let k = from; k <= to; k++) push({ ...t, p: undefined, v: X.add(t.v, X.scale(t.p, X.Q(BigInt(k)))) }, i, kind);
        return;
      }
      const x = number(t.v);
      if (!Number.isFinite(x)) throw new Hard('граница');
      points.push({ v: t.v, approx: t.approx, alt: t.alt, poly: t.poly, x, marks: [i + kind] });
    };
    eachCut(rows, node, options, flat, push);
    return { points: merged(points), flat };
  }
  // Все границы строк: push(корень, номер строки, вид)
  function eachCut(rows, node, options, flat, push) {
    rows.forEach((row, i) => {
      const open = holes(row), known = [];
      for (const a of equation.breakpoints(row, node)) {
        if (known.some((b) => A.equal(a, b) && open.has(a) === open.has(b))) continue;
        known.push(a);
        tick();
        const s = equation.items(A.rel('=', a, 0), node, options);
        s.items.forEach((t) => push(t, i, open.has(a) ? 'hole' : 'edge'));
      }
      tick();
      const s = equation.items(A.rel('=', row.l, row.r), node, options);
      if (s.all) flat.add(i);
      s.items.forEach((t) => push(t, i, s.all ? 'edge' : 'zero'));
    });
  }
  function merged(points) {
    points.sort((a, b) => a.x - b.x);
    const out = [];
    for (const p of points) {
      const q = out[out.length - 1];
      if (q && equalPoints(q, p)) {
        const best = q.approx && !p.approx ? p : q;
        out[out.length - 1] = { ...best, marks: [...q.marks, ...p.marks] };
      } else out.push(p);
    }
    return out;
  }
  function equalPoints(a, b) {
    const d = Math.abs(a.x - b.x), top = Math.max(Math.abs(a.x), Math.abs(b.x));
    if (d > 1e-9 * top) return false;
    if (a.approx || b.approx) return true;
    return X.same(a.v, b.v) || X.sign(X.sub(a.v, b.v)) === 0;
  }

  const INNER = [0.5, 0.013, 0.91, 0.27, 0.73, 0.0007, 0.9993, 0.11, 0.39, 0.62, 0.83, 0.97, 0.05];
  const OUTER = [1.37, 0.0103, 12.31, 0.13, 3.77, 0.00071, 61.3, 733.1, 0.57, 25.9, 10007.3];
  function inside(points, i) {
    const lo = i ? points[i - 1].x : null, hi = i < points.length ? points[i].x : null;
    if (lo === null && hi === null) return [0.7312, -3.13, 11.71, -0.217, 103.7, -97.3, 2.031, -1.019, 5003.3, -4999.1];
    if (lo === null) return OUTER.map((k) => hi - k * Math.max(1, Math.abs(hi)));
    if (hi === null) return OUTER.map((k) => lo + k * Math.max(1, Math.abs(lo)));
    const list = INNER.map((k) => lo + (hi - lo) * k);
    if (hi - lo > 1e5) for (const k of [0.3, 7.1, 310.7, 12011.3]) list.push(lo + k, hi - k);
    return list.filter((x) => x > lo && x < hi);
  }

  function axis(rows, node, options, range) {
    const { points, flat } = cuts(rows, node, options, range);
    const { inner, edge } = judge(rows, node, options, flat);
    const open = [];
    for (let j = 0; j <= points.length; j++) open.push(inner(inside(points, j)));
    return { points, open, closed: points.map(edge) };
  }
  // Верны ли все строки: inner(точки одного куска), edge(граница)
  function judge(rows, node, options, flat) {
    const key = A.key(node);
    const order = rows.map((_, i) => i).sort((i, j) => wavy(rows[i], key) - wavy(rows[j], key)); // за отрезком, где x < 10 уже неверно, синус не проверяем
    const sides = rows.map((r) => [numeric.compile(r.l, options), numeric.compile(r.r, options)]);
    // Где double не различает стороны, смотрим на упрощённую разность: x − x + 5 − ln x при x = 10⁴⁰
    const short = rows.map((r) => { try { return forms.toAst(X.sub(evaluate.toValue(r.l), evaluate.toValue(r.r))); } catch (e) { if (soft(e)) return null; throw e; } });
    const at = (i, x) => {
      const v = test(rows[i], sides[i], { [key]: x }, options);
      if (v !== null || !short[i]) return v;
      const d = numeric.estimate(short[i], { [key]: x }, options);
      return d && Math.abs(d.v) > 4 * d.e ? compare(rows[i].op, d.v) : null;
    };
    const inner = (xs) => order.every((i) => {
      const list = xs.map((x) => at(i, x)), sure = list.filter((v) => v !== null);
      if (sure.some((v) => v !== sure[0])) throw new Hard('пропущена граница');
      if (sure.length) { // на промежутке, где стороны равны, вычислитель не должен видеть разницу нигде
        if (flat.has(i) && sure.length < list.length / 2) throw new Hard('знак');
        return sure[0];
      }
      if (!flat.has(i)) throw new Hard('знак');
      return !strict(rows[i].op);
    });
    const edge = (p) => rows.every((row, i) => {
      if (!p.approx) {
        const v = verdict(row, { [key]: forms.toAst(p.v) }, options);
        if (v !== null) return v;
        if (p.marks.includes(i + 'zero')) return !strict(row.op);
        throw new Hard('граница');
      }
      if (p.marks.includes(i + 'hole')) return false;
      if (p.marks.includes(i + 'zero')) return !strict(row.op);
      if (!p.marks.includes(i + 'edge')) { const v = at(i, p.x); if (v === null) throw new Hard('граница'); return v; }
      if (flat.has(i)) throw new Hard('граница');
      const h = 1e-12 * Math.max(1, Math.abs(p.x)), near = [p.x - h, p.x, p.x + h].filter((x) => sides[i].every((f) => f({ [key]: x }) !== undefined)).map((x) => at(i, x));
      if (!near.length || near.some((v) => v === null || v !== near[0])) throw new Hard('граница');
      return near[0];
    });
    return { inner, edge };
  }

  // ---- Окружность: все границы повторяются с общим периодом ----

  const HAS = (node) => ['k', 'n'].find((k) => k !== A.key(node));
  function circle(rows, node, options, common) { // common: период, если он виден не сразу: (x² + 1)·sin x > 0
    const flat = new Set(), found = [];
    let T = common || equation.period(rows, node);
    if (!T) throw new Hard('нет общего периода');
    eachCut(rows, node, options, flat, (t, i, kind) => { if (!t.p) throw new Hard('граница без периода'); found.push({ t, mark: i + kind }); });
    for (const { t } of found) { // период границ делит период строк; бывает и наоборот
      const q = X.ratOf(X.div(t.p, T));
      if (!q || q.p <= 0n) throw new Hard('несоизмеримые границы');
      T = X.scale(T, X.Q(q.p / X.gcd(q.p, q.q)));
    }
    const size = number(T), at = (v, k) => X.add(v, X.scale(T, X.Q(BigInt(k))));
    let points = [];
    for (const { t, mark } of found) {
      const steps = number(X.div(T, t.p));
      if (steps > MANY) throw new Hard('слишком много границ');
      for (let j = 0; j < Math.round(steps); j++) {
        const v = X.add(t.v, X.scale(t.p, X.Q(BigInt(j)))), w = at(v, -Math.floor(number(v) / size + 1e-9));
        points.push({ v: w, approx: t.approx, x: number(w), marks: [mark] });
      }
    }
    points = merged(points);
    const { inner, edge } = judge(rows, node, options, flat);
    const between = (a, b) => INNER.map((c) => a + (b - a) * c);
    let open = points.length ? points.map((p, j) => inner(between(p.x, j + 1 < points.length ? points[j + 1].x : points[0].x + size))) : [inner(between(0.1234 * size, 1.1234 * size))];
    let closed = points.map(edge);
    const n = () => points.length, before = (j) => open[(j + n() - 1) % n()];
    // границы, на которых ничего не меняется, не нужны
    const keep = points.map((_, j) => !(open[j] === before(j) && closed[j] === open[j]));
    if (!keep.includes(true)) return result(open[0] ? 'identity' : 'none');
    [points, open, closed] = [points, open, closed].map((list) => list.filter((_, j) => keep[j]));
    // sin²x ≥ 1/4 повторяется вдвое чаще, чем sin x
    for (let m = n(); m > 1; m--) {
      const d = n() / m, all = Array.from({ length: n() }, (_, j) => j);
      if (!Number.isInteger(d) || !all.every((j) => { const i = (j + d) % n(); return open[i] === open[j] && closed[i] === closed[j] && Math.abs(points[i].x + (j + d >= n() ? size : 0) - points[j].x - size / m) < 1e-9 * size; })) continue;
      T = X.scale(T, X.Q(1n, BigInt(m)));
      [points, open, closed] = [points, open, closed].map((list) => list.slice(0, d));
      break;
    }
    const letter = A.sym(HAS(node)), step = number(T), integer = [letter.name];
    const near = (x) => { const k = Math.ceil(x / step - 0.5 - 1e-9); return -k; }; // сдвиг середины в (−T/2; T/2]
    const term = (p, k, rough) => equation.series({ v: X.add(p.v, X.scale(T, X.Q(BigInt(k)))), p: T, approx: p.approx || rough }, letter);
    const single = (p) => equation.display(node, { v: X.add(p.v, X.scale(T, X.Q(BigInt(near(p.x))))), p: T, approx: p.approx }, { k: letter });
    if (open.every(Boolean)) {
      const main = points.map((p) => A.rel('≠', node, term(p, near(p.x))));
      return result('identity', { main, integer, exact: points.every((p) => !p.approx) });
    }
    if (!open.includes(true)) {
      const lines = points.map(single).sort((a, b) => equation.number(evaluate.toValue(replace(a[0][0].r, { [letter.name]: A.num(0) }))) - equation.number(evaluate.toValue(replace(b[0][0].r, { [letter.name]: A.num(0) }))));
      return result('solutions', { main: lines.flatMap((x) => x[0]), alt: lines.flatMap((x) => x[1]), integer, exact: points.every((p) => !p.approx) });
    }
    const parts = [];
    points.forEach((p, j) => {
      if (!open[j]) { if (closed[j] && !before(j)) parts.push({ x: p.x + near(p.x) * step, lo: p, shift: near(p.x) }); return; }
      const last = j + 1 === n(), q = points[last ? 0 : j + 1], end = q.x + (last ? step : 0), k = near((p.x + end) / 2);
      parts.push({ x: p.x + k * step, lo: p, hi: q, shift: k, over: k + (last ? 1 : 0), from: closed[j] ? '>=' : '>', to: closed[last ? 0 : j + 1] ? '<=' : '<' });
    });
    parts.sort((a, b) => a.x - b.x);
    const write = (rough) => parts.map((t) => (t.hi
      ? A.system([A.rel(t.from, node, term(t.lo, t.shift, rough)), A.rel(t.to, node, term(t.hi, t.over, rough))])
      : ((r) => (r.r.approx ? Object.assign(r, { approx: true }) : r))(A.rel('=', node, term(t.lo, t.shift, rough)))));
    const main = write(false), plain = points.every((p) => p.approx || equation.plainSeries({ v: p.v, p: T }));
    const sides = rows.map((q) => [numeric.compile(q.l, options), numeric.compile(q.r, options)]);
    for (let i = 0; i < 200; i++) { // ответ целиком сверяем с исходными строками
      const x = ((i + 0.3719) / 200 - 0.5) * 3 * step, got = main.some((q) => [-3, -2, -1, 0, 1, 2, 3].some((k) => numeric.holds(q, { [A.key(node)]: x, [letter.name]: k }, options)));
      const want = rows.map((q, j) => test(q, sides[j], { [A.key(node)]: x }, options));
      if (points.some((p) => Math.abs((x - p.x) / step - Math.round((x - p.x) / step)) < 1e-6)) continue;
      if (want.includes(null) ? want.includes(false) && got : want.every(Boolean) !== got) throw new Hard('сверка');
    }
    return result('intervals', { main, alt: plain ? [] : write(true), integer, exact: points.every((p) => !p.approx) });
  }

  // Строки с одной неизвестной → ответ
  function region(rows, node, options) {
    const key = A.key(node), waves = rows.filter((q) => wavy(q, key));
    if (waves.length && equation.period(rows, node)) return circle(rows, node, options);
    if (!waves.length) return answer(axis(rows, node, options), node);
    try { return bounded(rows, node, options, waves); } catch (e) {
      if (!soft(e)) throw e;
      return Calc.engine.rays(rows, node, options);
    }
  }
  // |sin x| = sin x: уравнение, которому подходят целые промежутки
  function bands(ast, options = {}) {
    options = { angle: options.angle === 'deg' ? 'deg' : 'rad' };
    const letters = A.freeVars(ast);
    if (letters.length !== 1 || A.some(ast, UNFIT) || !wavy(ast, letters[0])) return null;
    const node = symbol(ast, letters[0]);
    try {
      equation.open(ast, options, letters);
      return equation.period([ast], node) ? { ...circle([ast], node, options), variable: node } : null;
    } catch (e) { if (soft(e)) return null; throw e; }
  }
  function bounded(rows, node, options, waves) {
    let range = null;
    if (waves.length && waves.length < rows.length) { // sin x > 0, 0 < x < 10
      const base = axis(rows.filter((q) => !waves.includes(q)), node, options);
      if (!base.points.length || (!base.open.includes(true) && !base.closed.includes(true))) return answer(base, node);
      if (!base.open[0] && !base.open.at(-1)) range = [base.points[0].x, base.points.at(-1).x];
    }
    return answer(axis(rows, node, options, range), node);
  }

  // ---- Запись ----

  // Граница: главная запись и десятичная (или та же, если она целая)
  function bound(node, p) {
    const [[main], alt] = equation.display(node, p);
    const pick = (r) => (r.approx && !r.r.approx ? Object.assign({ ...r.r }, { approx: true }) : r.r);
    const plain = (a) => a.t === 'num' || (a.t === 'neg' && a.x.t === 'num') || !!a.approx;
    const other = alt.map(pick).find(plain);
    return { main: pick(main), alt: other || pick(main), other: !!other };
  }

  function answer({ points, open, closed }, node) {
    const count = open.length;
    if (!open.includes(true) && !closed.includes(true)) return result('none');
    const bounds = points.map((p) => ({ ...bound(node, p), approx: p.approx }));
    // Границы 0,99999999 и 1 в шести знаках неотличимы: вышло бы 1 < x ≤ 1
    const shown = bounds.map((b) => numeric.value(b.main));
    if (bounds.some((b, i) => i && (b.approx || bounds[i - 1].approx) && !(shown[i] > shown[i - 1]))) throw new Hard('границы сливаются');
    if (open.every(Boolean)) {
      const out = points.flatMap((_, i) => (closed[i] ? [] : [i]));
      return result('identity', { main: out.map((i) => A.rel('≠', node, bounds[i].main)), exact: out.every((i) => !bounds[i].main.approx) });
    }
    if (!open.includes(true)) { // только отдельные точки: (x − 1)² ≤ 0
      const list = points.filter((_, i) => closed[i]), rows = list.map((p) => equation.display(node, p, { only: list.length === 1 }));
      const main = rows.flatMap((r) => r[0]);
      return result('solutions', { main, alt: rows.flatMap((r) => r[1]), exact: main.every((r) => !r.approx) });
    }
    const used = new Set();
    const build = (which) => {
      const out = [];
      const put = (op, i) => { used.add(i); return A.rel(op, node, bounds[i][which]); };
      for (let i = 0; i < count; i++) {
        if (!open[i]) {
          if (i < points.length && closed[i] && !open[i + 1]) { const r = put('=', i); out.push(r.r.approx ? Object.assign(r, { approx: true }) : r); }
          continue;
        }
        const lo = i - 1;
        while (i < points.length && closed[i] && open[i + 1]) i++;
        const rows = [];
        if (lo >= 0) rows.push(put(closed[lo] ? '>=' : '>', lo));
        if (i < points.length) rows.push(put(closed[i] ? '<=' : '<', i));
        out.push(rows.length === 1 ? rows[0] : A.system(rows));
      }
      return out;
    };
    const main = build('main');
    return result('intervals', { main, alt: [...used].some((i) => bounds[i].other) ? build('alt') : [], exact: [...used].every((i) => !bounds[i].main.approx) });
  }

  // x < −2 или x > 2 → (−∞; −2) ∪ (2; +∞)
  function sets(main) {
    const minus = A.neg(A.constant('inf')), plus = A.constant('inf');
    return main.map((part) => {
      const r = { lo: minus, hi: plus, left: false, right: false };
      for (const row of part.t === 'system' ? part.rows : [part]) {
        if (row.op !== '<' && row.op !== '<=') { r.lo = row.r; r.left = row.op !== '>'; }
        if (row.op !== '>' && row.op !== '>=') { r.hi = row.r; r.right = row.op !== '<'; }
      }
      return r;
    });
  }

  // ---- Точка входа ----

  // Неравенство без букв
  function constant(row, options) {
    const a = numeric.estimate(row.l, {}, options), b = numeric.estimate(row.r, {}, options);
    if (!a || !b) return result('undefined');
    const v = verdict(row, {}, options);
    return v === null ? result('failed') : result(v ? 'identity' : 'none');
  }

  // 2x + a > b: коэффициент при x — число, и у всего выражения нет других ограничений на x
  function linear(row, node, options) {
    const F = X.sub(evaluate.toValue(row.l), evaluate.toValue(row.r));
    const g = X.symGen(node), has = (P) => X.gens({ n: P, d: X.ONE }).some((h) => h === g || (h.kind !== 's' && h.free && A.freeVars(forms.toAst(X.genPow(h))).includes(A.key(node))));
    if (has(F.d) || equation.breakpoints(row, node).length) return null;
    let a = X.ZERO, b = X.ZERO;
    for (const t of F.n.values()) {
      const f = t.m.find((x) => x.g === g), rest = X.fromPoly(X.poly(t.c, t.m.filter((x) => x !== f)));
      if (!f) { b = X.add(b, rest); if (has(new Map([['', t]]))) return null; continue; }
      if (!X.qeq(f.e, X.Q1) || has(rest.n)) return null;
      a = X.add(a, rest);
    }
    const d = X.fromPoly(F.d);
    a = X.div(a, d); b = X.div(b, d);
    if (X.isZero(a) || X.isFree(a)) return null;
    const flip = { '<': '>', '>': '<', '<=': '>=', '>=': '<=' };
    const main = A.rel(X.sign(a) > 0 ? row.op : flip[row.op], node, forms.toAst(X.div(X.neg(b), a)));
    const letters = A.freeVars(row), values = [2, 3.1, 1.5, -1.3, 0.7, 5.2, -2.6, 0.35, 7.1];
    let seen = 0;
    for (let i = 0; i < 40; i++) {
      const env = {};
      letters.forEach((k, j) => { env[k] = values[(i * (j + 1) + j * 5 + Math.floor(i / 9) * j) % values.length]; });
      if (numeric.value(A.sub(row.l, row.r), env, options) === undefined) continue;
      if (numeric.holds(row, env, options) !== numeric.holds(main, env, options)) return null;
      seen++;
    }
    return seen > 4 ? result('intervals', { main: [main] }) : null;
  }

  function solve(row, options = {}) {
    options = { angle: options.angle === 'deg' ? 'deg' : 'rad' };
    if (row.op === '≠' || A.some(row, UNFIT)) return result('failed');
    const letters = A.freeVars(row).sort(equation.rank);
    try {
      equation.open(row, options, letters);
      if (!letters.length) return constant(row, options);
      if (undefinedPart(row, options)) return result('undefined');
      for (const key of letters) {
        const node = symbol(row, key);
        const r = letters.length === 1 ? region([row], node, options) : linear(row, node, options);
        if (r) return { ...r, variable: node };
      }
    } catch (e) { if (!soft(e)) throw e; }
    return result('failed');
  }

  // √(x + a) = x: корни существуют при разных a, поэтому у каждого своё условие (поле when). Один параметр, без серий.
  function split(ast, options = {}) {
    options = { angle: options.angle === 'deg' ? 'deg' : 'rad' };
    const letters = A.freeVars(ast).sort(equation.rank);
    if (letters.length !== 2 || A.some(ast, UNFIT)) return null;
    const [node, other] = letters.map((key) => symbol(ast, key)), param = A.key(other);
    try {
      equation.open(ast, options, letters);
      const { items } = equation.items(ast, node, { ...options, apart: true });
      if (!items.length || items.length > 6 || items.some((t) => t.p || t.approx)) return null;
      const main = [], when = [];
      for (const t of items) {
        tick();
        const v = forms.toAst(t.v), row = replace(ast, { [A.key(node)]: v });
        const holds = (a) => numeric.holds(row, { [param]: a }, { ...options, tolerance: 1e-8 });
        const points = [];
        for (const e of [...equation.breakpoints(row, other), row.l, row.r].map(bare)) for (const u of equation.items(A.rel('=', e, 0), other, options).items) {
          if (u.p) return null;
          points.push({ v: u.v, approx: u.approx, x: number(u.v), marks: [] });
        }
        const cut = merged(points);
        if (cut.some((q) => q.approx)) return null;
        const open = Array.from({ length: cut.length + 1 }, (_, j) => {
          const check = (top) => inside(cut, j).filter((a) => Math.abs(a) < top).map(holds);
          let list = check(1e4);
          if (list.some((x) => x !== list[0])) list = check(100); // a + √(a² + 4) при a = −5000 теряет в double все знаки
          if (!list.length || list.some((x) => x !== list[0])) throw new Hard('пропущена граница');
          return list[0];
        });
        const closed = cut.map((q) => { const s = verdict(row, { [param]: forms.toAst(q.v) }, options); if (s === null) throw new Hard('граница'); return s; });
        const r = answer({ points: cut, open, closed }, other);
        if (r.kind === 'none') continue;
        if (r.kind !== 'identity' && r.main.length > 1) return null;
        // a ≥ −1/4 и так видно по корню в ответе
        const past = (q, d) => numeric.value(v, { [param]: numeric.value(q.r, {}, options) + (q.op[0] === '>' ? -d : d) }, options) === undefined;
        const seen = (q) => ['>=', '<='].includes(q.op) && [1e-6, 0.01, 0.3, 1, 2.1, 4.3, 9, 31, 1000].every((d) => past(q, d)); // √(a² − 4) есть и при a < −2
        main.push(A.rel('=', node, equation.rootNode(t.v)));
        when.push(r.main.flatMap((q) => (q.t === 'system' ? q.rows : [q])).filter((q) => !seen(q)));
      }
      if (!main.length) return null;
      for (const a of ['0', '1', '2.7', '10', '0.3', '0.1', '-0.1', '-0.2', '-0.25', '-1', '-3.3', '-20']) { // при числах вместо параметра корни обязаны совпасть
        const number1 = a[0] === '-' ? A.neg(A.num(a.slice(1))) : A.num(a), env = { [param]: Number(a) };
        const r = equation.solve(replace(ast, { [param]: number1 }), options);
        if (!['solutions', 'none'].includes(r.kind) || r.integer.length) return null;
        const want = r.main.map((q) => numeric.value(q.r, {}, options)).sort((x, y) => x - y);
        const got = main.filter((_, i) => when[i].every((q) => numeric.holds(q, env, options))).map((q) => numeric.value(q.r, env, options)).filter((x) => x !== undefined).sort((x, y) => x - y).filter((x, i, l) => !i || x - l[i - 1] > 1e-9);
        if (want.length !== got.length || want.some((x, i) => Math.abs(x - got[i]) > 2e-6 * Math.max(1, Math.abs(x)))) return null;
      }
      if (when.every((c) => c.length === 1 && c[0].op === '=')) { // |x| + |y| = 0: параметр не свободен, ответ это точки
        const points = main.map((q, i) => A.system([A.rel('=', node, forms.toAst(evaluate.tidy(evaluate.toValue(replace(q.r, { [param]: when[i][0].r }))))), when[i][0]]));
        return result('solutions', { main: points.filter((q, i) => points.findIndex((o) => JSON.stringify(o) === JSON.stringify(q)) === i), variables: [node, other] });
      }
      return result('solutions', { main, when, variable: node });
    } catch (e) { if (!soft(e)) throw e; }
    return null;
  }

  // Нули √f, |f| и −f те же, что у f, а найти их у f проще: √(a·x₁ + 1) вдали почти нуль, и перебор принимал это за сплошные корни
  function bare(e) {
    const index = e.t === 'root' ? A.rational(e.n) : null;
    return e.t === 'abs' || e.t === 'neg' || (index && index.q === 1n && index.p > 0n) ? bare(e.x) : e;
  }

  function symbol(ast, key) { let node = null; A.some(ast, (n) => { if (n.t === 'sym' && A.key(n) === key) node = n; return !!node; }); return node; }
  // x + 1/0 > 2
  const undefinedPart = (ast, options) => A.some(ast, (n) => !['rel', 'sym', 'system'].includes(n.t) && !A.freeVars(n).length && numeric.estimate(n, {}, options) === undefined);

  Calc.engine.inequality = { solve, linear, split, bands, circle, judge, holes, inside, merged, axis, answer, region, verdict, constant, sets, replace, wavy, symbol, undefinedPart, unfit: UNFIT, result };
})();
