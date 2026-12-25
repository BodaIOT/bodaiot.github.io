'use strict';
// Неравенства, где границ бесконечно много, а общего периода нет: x·sin x > 0, sin x/x > 0, √x·cos x < 0.
//
//   rays(rows, node, options) → результат. Настройки уже открыты (equation.open). Hard, если не установлено
//
// Берёмся, только если «левая − правая» раскладывается на множители, и каждый из них либо периодический (x только под
// тригонометрией, периоды соизмеримы), либо без тригонометрии. Нулей у вторых конечное число: левее и правее их всех
// знак повторяется с общим периодом T. Поэтому ответ это несколько обычных промежутков посередине, серия вправо
// (lo + T·k; hi + T·k) и серия влево (lo − T·k; hi − T·k), у обеих k ≥ 0.
//
// Знак внутри каждого куска и сами границы проверяет inequality.judge, готовый ответ сверяется с исходными строками
// в сотнях точек рядом с нулём и далеко от него.
(function () {
  const { ast: A, numeric } = Calc.core;
  const X = Calc.engine.exact;
  const { evaluate, forms, equation, inequality } = Calc.engine;
  const { Hard, number, tick } = equation;
  const LIMIT = 160; // границ в окне, где проверяется повторение

  const node0 = (P) => forms.toAst(X.fromPoly(P));
  const turns = (n) => A.some(n, (a) => a.t === 'fn' && A.TRIG.includes(a.name));

  // Множители строки и выражения, в нулях которых меняется её область определения
  function pieces(row, node) {
    const F = X.sub(evaluate.toValue(row.l), evaluate.toValue(row.r)), out = [];
    for (const P of [F.n, F.d]) {
      const { m, sums } = forms.factorPoly(P);
      out.push(...m.map(({ g }) => forms.toAst(X.genPow(g))), ...sums.map(([S]) => node0(S)));
    }
    return [...out, ...equation.breakpoints(row, node)].filter((n) => A.freeVars(n).includes(A.key(node)));
  }

  function rays(rows, node, options) {
    const key = A.key(node), list = [];
    for (const n of rows.flatMap((row) => pieces(row, node))) if (!list.some((m) => A.equal(m, n))) list.push(n);
    const zero = (n) => A.rel('=', n, 0), waves = list.filter(turns);
    if (!waves.length || !waves.every((n) => equation.period([zero(n)], node))) throw new Hard('множитель без периода');
    const T = equation.period(waves.map(zero), node);
    if (!T) throw new Hard('несоизмеримые периоды');

    const fixed = [], wave = [];
    for (const n of list) {
      tick();
      const s = equation.items(zero(n), node, options);
      if (s.all) throw new Hard('множитель равен нулю на промежутке');
      for (const t of s.items) {
        if (t.approx) throw new Hard('приближённая граница');
        if (!t.p) { fixed.push({ v: t.v, x: number(t.v), marks: [] }); continue; }
        const steps = X.ratOf(X.div(T, t.p));
        if (!steps || steps.q !== 1n) throw new Hard('период границ');
        for (let j = 0n; j < steps.p; j++) { const v = X.add(t.v, X.scale(t.p, X.Q(j))); wave.push({ v, x: number(v), marks: [] }); }
      }
    }
    if (!fixed.length) return inequality.circle(rows, node, options, T);

    // Все границы в окне: по три периода в обе стороны от крайних неподвижных
    const size = number(T), low = Math.min(...fixed.map((p) => p.x)), high = Math.max(...fixed.map((p) => p.x));
    const from = low - 3.3 * size, to = high + 3.3 * size, points = fixed.slice();
    for (const w of wave) {
      const start = Math.ceil((from - w.x) / size), end = Math.floor((to - w.x) / size);
      if ((end - start) * wave.length > LIMIT) throw new Hard('слишком много границ');
      for (let k = start; k <= end; k++) { const v = X.add(w.v, X.scale(T, X.Q(BigInt(k)))); points.push({ v, x: number(v), marks: [] }); }
    }
    const edges = inequality.merged(points).filter((p) => p.x > from && p.x < to), n = edges.length;
    const { inner, edge } = inequality.judge(rows, node, options, new Set());
    const open = [];
    for (let j = 0; j <= n; j++) { tick(); open.push(inner(j && j < n ? inequality.inside(edges, j) : [0.31, 0.77].map((q) => (j ? edges[n - 1].x + (to - edges[n - 1].x) * q : from + (edges[0].x - from) * q)))); }
    const closed = edges.map(edge);

    // Куски ответа: { lo, hi, left, right }, отдельная точка: lo === hi; lo или hi null — уходит за окно.
    // split: рвать кусок в крайних неподвижных точках. [−π; π] у x·sin x ≥ 0 удобнее записать двумя сериями
    const cut = (split) => {
      const parts = [], stop = (j) => split && [low, high].some((x) => Math.abs(edges[j].x - x) < 1e-9 * size);
      for (let j = 0; j <= n; j++) {
        if (!open[j]) { if (j < n && closed[j] && !open[j + 1]) parts.push({ lo: edges[j], hi: edges[j], left: true, right: true }); continue; }
        const lo = j ? edges[j - 1] : null, left = !!j && closed[j - 1];
        while (j < n && closed[j] && open[j + 1] && !stop(j)) j++;
        parts.push({ lo, hi: j < n ? edges[j] : null, left, right: j < n && closed[j] });
      }
      return parts;
    };

    const eps = 1e-9 * size, shifted = (a, b, d) => a.left === b.left && a.right === b.right && Math.abs(b.lo.x - a.lo.x - d) < eps && Math.abs(b.hi.x - a.hi.x - d) < eps;
    // side = 1: куски правее всех неподвижных границ. Первые на длине периода — это серия, остальные обязаны быть их сдвигами.
    // Кусок, который уходит за окно: длиннее двух периодов — бесконечный промежуток, короче — обрезанный кусок серии
    const series = (parts, side) => {
      const tail = parts.find((p) => (side > 0 ? !p.hi : !p.lo)), start = tail && (side > 0 ? tail.lo : tail.hi), none = { first: [], used: new Set(), step: T };
      if (tail && (!start || (side > 0 ? to - start.x : start.x - from) > 2 * size)) return none;
      const own = parts.filter((p) => p.lo && p.hi && (side > 0 ? p.lo.x >= high - eps : p.hi.x <= low + eps));
      if (!own.length) { if (tail) throw new Hard('край окна'); return none; }
      if (side < 0) own.reverse();
      const place = (p) => (side > 0 ? p.lo.x : p.hi.x), begin = () => own.filter((p) => Math.abs(place(p) - place(own[0])) < size - eps);
      const repeats = () => own.every((p) => {
        if (!first.includes(p) && !own.some((q) => shifted(q, p, side * size))) return false;
        return !(side > 0 ? p.hi.x + size < to - eps : p.lo.x - size > from + eps) || own.some((q) => shifted(p, q, side * size));
      });
      let first = begin();
      while (!repeats()) { own.shift(); if (!own.length) { if (tail) throw new Hard('знак не повторяется'); return none; } first = begin(); } // первый кусок обрезан неподвижной границей: (−π/2; 0) у x·cos x < 0
      for (let m = first.length; m > 1; m--) { // sin²x повторяется вдвое чаще, чем sin x
        const count = first.length / m, step = size / m;
        if (Number.isInteger(count) && first.every((p, i) => i + count >= first.length || shifted(p, first[i + count], side * step))) return { first: first.slice(0, count), used: new Set([...own, tail]), step: X.scale(T, X.Q(1n, BigInt(m))) };
      }
      return { first, used: new Set([...own, tail]), step: T };
    };
    const read = (split) => {
      const parts = cut(split), right = series(parts, 1), left = series(parts, -1), middle = parts.filter((p) => !right.used.has(p) && !left.used.has(p));
      return { parts, right, left, middle, size: middle.length + right.first.length + left.first.length };
    };
    const [one, two] = [read(false), read(true)], { parts, right, left, middle } = two.size < one.size || (two.size === one.size && two.middle.length < one.middle.length) ? two : one;
    if (!parts.length) return inequality.result('none');
    const letter = A.sym(['k', 'n'].find((k) => k !== key));
    // x²·sin²x ≤ 0: серии влево и вправо продолжают друг друга, это одна серия с любым целым k
    const own = number(right.step), whole = !middle.length && right.first.length > 0 && right.first.length === left.first.length && Math.abs(number(left.step) - own) < eps
      && right.first.every((p) => left.first.some((q) => shifted(p, q, 0) || shifted(p, q, -own)));
    if (whole) left.first = [];

    const write = (rough) => {
      const bound = (p, step) => (step ? equation.series({ v: p.v, p: step, approx: rough }, letter) : equation.point(p.v, rough));
      const make = (p, step) => {
        if (p.lo === p.hi) return A.rel('=', node, bound(p.lo, step));
        const own = [];
        if (p.lo) own.push(A.rel(p.left ? '>=' : '>', node, bound(p.lo, step)));
        if (p.hi) own.push(A.rel(p.right ? '<=' : '<', node, bound(p.hi, step)));
        return own.length === 1 ? own[0] : A.system(own);
      };
      const back = left.first.slice().reverse();
      return [...back.map((p) => make(p, X.neg(left.step))), ...middle.map((p) => make(p)), ...right.first.map((p) => make(p, right.step))];
    };
    if (middle.some((p) => !p.lo && !p.hi)) return inequality.result('identity');
    const main = write(false), infinite = right.first.length + left.first.length > 0;
    verify(rows, main, { key, letter: letter.name, size, low, high, options, whole, edges: [...fixed, ...wave].map((p) => p.x) });
    const tail = { ...(infinite ? { integer: [letter.name], ...(whole ? {} : { conditions: [A.rel('>=', letter, 0)] }) } : {}) };
    if (main.every((r) => r.t === 'rel' && r.op === '=')) return inequality.result('solutions', { main, ...tail });
    const plain = [...right.first, ...left.first, ...middle].every((p) => [p.lo, p.hi].every((e) => !e || equation.plainSeries({ v: e.v })));
    return inequality.result('intervals', { main, alt: plain ? [] : write(true), ...tail });
  }

  // Готовый ответ и исходные строки: одно и то же множество рядом с нулём, на нескольких периодах и далеко
  function verify(rows, main, { key, letter, size, low, high, options, whole, edges }) {
    const parts = main.map((q) => (q.t === 'system' ? q.rows : [q]).map((r) => ({ op: r.op, a: numeric.value(r.r, { [letter]: 0 }, options), d: numeric.value(r.r, { [letter]: 1 }, options) - numeric.value(r.r, { [letter]: 0 }, options) })));
    const test = (rel, x, k) => { const b = rel.a + rel.d * k; return rel.op === '>' || rel.op === '>=' ? x > b : rel.op === '=' ? false : x < b; };
    const has = (x) => parts.some((p) => {
      const moving = p.find((r) => r.d);
      if (!moving) return p.every((r) => test(r, x, 0));
      const k = Math.round((x - moving.a) / moving.d);
      return [k - 2, k - 1, k, k + 1, k + 2].some((j) => (whole || j >= 0) && p.every((r) => test(r, x, j)));
    });
    const xs = [];
    for (let i = 0; i < 700; i++) xs.push(low - 5 * size + ((i + 0.3719) / 700) * (high - low + 10 * size));
    for (const far of [37, 400, 5003]) for (let i = 0; i < 40; i++) xs.push(high + size * (far + (i + 0.4137) / 40), low - size * (far + (i + 0.4137) / 40));
    for (const e of edges) for (const d of [1e-4, 1e-3]) xs.push(e - d * size, e + d * size);
    let seen = 0;
    for (const x of xs) {
      if (edges.some((e) => Math.abs(x - e) < 1e-6 * size || Math.abs((x - e) / size - Math.round((x - e) / size)) < 1e-6)) continue;
      const env = { [key]: x };
      if (rows.some((r) => { const a = numeric.estimate(r.l, env, options), b = numeric.estimate(r.r, env, options); return a && b && !(Math.abs(a.v - b.v) > 4 * (a.e + b.e)); })) continue; // стороны неразличимы
      if (rows.every((r) => { const a = numeric.value(r.l, env, options), b = numeric.value(r.r, env, options); return a !== undefined && b !== undefined && (r.op[0] === '>' ? a > b : r.op[0] === '<' ? a < b : false); }) !== has(x)) throw new Hard('сверка');
      seen++;
    }
    if (seen < 300) throw new Hard('сверить не удалось');
  }

  Calc.engine.rays = rays;
})();
