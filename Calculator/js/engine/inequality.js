'use strict';
// Неравенства и системы с одной неизвестной: метод интервалов.
//
//   inequality.solve(rel, { angle })          одно неравенство
//   inequality.axis(rows, node, options)      строки (уравнения и неравенства) с одной буквой node: пересечение решений.
//                                             Настройки должны быть открыты (equation.open). Hard, если не установлено
//   inequality.verdict(rel, put, options)     верно ли отношение, если буквы заменить узлами put[буква]: true, false, null
//   inequality.sets(main)                     части ответа → промежутки [{ lo, hi, left, right }] для записи (−∞; 2) ∪ [3; 5]
//
// Ось делят корни уравнения «левая = правая» и точки, где меняется область определения или знак модуля. Их ищет
// equation.items (точно, с проверкой и перебором), поэтому внутри каждого куска знак постоянен: его определяет
// независимый вычислитель в десятках точек, и если точки одного куска расходятся, ответ failed. Сами границы
// проверяются отдельно точной подстановкой: так получаются выколотые и изолированные точки.
//
// Не решаем (failed): неизвестная под знаком тригонометрии или факториала; параметры, кроме линейного случая.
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

  function cuts(rows, node, options) {
    const points = [];
    const flat = new Set(); // строки, где стороны совпадают на целых промежутках
    const push = (t, i, kind) => {
      if (t.p) throw new Hard('периодические границы');
      const x = number(t.v);
      if (!Number.isFinite(x)) throw new Hard('граница');
      points.push({ v: t.v, approx: t.approx, alt: t.alt, poly: t.poly, x, marks: [i + kind] });
    };
    rows.forEach((row, i) => {
      if (wavy(row, A.key(node))) throw new Hard('тригонометрия');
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
    points.sort((a, b) => a.x - b.x);
    const out = [];
    for (const p of points) {
      const q = out[out.length - 1];
      if (q && equalPoints(q, p)) {
        const best = q.approx && !p.approx ? p : q;
        out[out.length - 1] = { ...best, marks: [...q.marks, ...p.marks] };
      } else out.push(p);
    }
    return { points: out, flat };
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

  function axis(rows, node, options) {
    const key = A.key(node);
    const { points, flat } = cuts(rows, node, options);
    const sides = rows.map((r) => [numeric.compile(r.l, options), numeric.compile(r.r, options)]);
    // Где double не различает стороны, смотрим на упрощённую разность: x − x + 5 − ln x при x = 10⁴⁰
    const short = rows.map((r) => { try { return forms.toAst(X.sub(evaluate.toValue(r.l), evaluate.toValue(r.r))); } catch (e) { if (soft(e)) return null; throw e; } });
    const at = (i, x) => {
      const v = test(rows[i], sides[i], { [key]: x }, options);
      if (v !== null || !short[i]) return v;
      const d = numeric.estimate(short[i], { [key]: x }, options);
      return d && Math.abs(d.v) > 4 * d.e ? compare(rows[i].op, d.v) : null;
    };
    const open = [];
    for (let j = 0; j <= points.length; j++) {
      open.push(rows.map((row, i) => {
        const list = inside(points, j).map((x) => at(i, x)), sure = list.filter((v) => v !== null);
        if (sure.some((v) => v !== sure[0])) throw new Hard('пропущена граница');
        if (sure.length) { // на промежутке, где стороны равны, вычислитель не должен видеть разницу нигде
          if (flat.has(i) && sure.length < list.length / 2) throw new Hard('знак');
          return sure[0];
        }
        if (!flat.has(i)) throw new Hard('знак');
        return !strict(row.op);
      }).every(Boolean));
    }
    const closed = points.map((p, j) => rows.every((row, i) => {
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
    }));
    return { points, open, closed };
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
        const r = letters.length === 1 ? answer(axis([row], node, options), node) : linear(row, node, options);
        if (r) return { ...r, variable: node };
      }
    } catch (e) { if (!soft(e)) throw e; }
    return result('failed');
  }

  function symbol(ast, key) { let node = null; A.some(ast, (n) => { if (n.t === 'sym' && A.key(n) === key) node = n; return !!node; }); return node; }
  // x + 1/0 > 2
  const undefinedPart = (ast, options) => A.some(ast, (n) => !['rel', 'sym', 'system'].includes(n.t) && !A.freeVars(n).length && numeric.estimate(n, {}, options) === undefined);

  Calc.engine.inequality = { solve, axis, answer, verdict, constant, sets, replace, wavy, symbol, undefinedPart, unfit: UNFIT, result };
})();
