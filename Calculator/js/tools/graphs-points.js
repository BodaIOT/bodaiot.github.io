'use strict';
// Особые точки раздела «Графики»: пересечения, нули, вершины, касательная и площадь. DOM нет.
//
//   roots(h, lo, hi, options)   нули h(t) на отрезке, h — AST от буквы options.name ('x')
//                               → { at: [числа], same: 'all' | 'part' | '', many }
//       same — h равна нулю на целом куске: линии совпадают там, а не пересекаются; many — нулей больше MANY
//   places(model)               для уравнений с одной буквой: { places(lo, hi), breaks(lo, hi) }, см. curve.draw
//   meet(a, b, box, size)       общие точки двух строк (модели после graphs.fix) → { points: [{ x, y, exact }], same, many }
//   AXIS.x, AXIS.y              оси как строки списка: нули — meet(линия, AXIS.x)
//   peaks(model, box)           вершины y = f(x): [{ x, y, type: 'min' | 'max', exact }]
//   holds(model, x, y, size)    лежит ли точка на линии: подстановка в исходную формулу
//   tangent(model, x)           { x, y, slope, shift, exact } или null   area(a, b, from, to)   { size, signed } или null
//   exactly(models, angle)      система для Calc.engine.solve;   match(points, result, models, …)   точные значения из её ответа
//   extent(models)              прямоугольник, где есть на что смотреть («Показать всё»)
//
// КАК ИЩЕМ. Одну линию подставляем в другую: y = f(x) в F(x, y) = 0 — получается уравнение с одной буквой. Корни ищем по
//   сетке, вместе с производной: между её нулями функция монотонна, поэтому два близких корня и касание не теряются.
//   Две неявные линии: идём вдоль первой, корень уточняем методом Ньютона, касание ищем там, где градиенты параллельны.
// НИ ОДНОЙ НЕПРОВЕРЕННОЙ ТОЧКИ: каждая подставляется в обе исходные формулы. Полюс не нуль: |h| у него растёт.
//   Линии почти касаются (y = x² + 10⁻⁹ и y = 0): это видно по оценке погрешности numeric.estimate.
(function () {
  const { ast: A, numeric, precise } = Calc.core;
  const G = Calc.tools.graphs;
  const { X, Y, put, literal } = G;
  const MANY = 100, GRID = 900, DENSE = 2500;

  // ---- Одна буква ----
  // Хвост из-за округления: 0,9999999999999996 → 1. size — единиц в пикселе
  const tidy = (v, size) => [...shorter(v)].find((s) => Math.abs(s - v) <= 1e-12 * Math.max(Math.abs(v), 50 * size)) ?? v;
  // Самая короткая запись числа рядом: 1,9999999999 → 2
  function* shorter(v) {
    for (let d = 0; d <= 9; d++) {
      const r = Number(v.toFixed(d)) || 0;
      if (Math.abs(r - v) <= 1e-9 * Math.max(Math.abs(v), 1e-3)) yield r;
    }
  }

  // У полюса числитель и знаменатель длиннее любого double: корень и частное считаем в целых
  function whole(v) { // целая часть корня, Ньютон сверху
    if (v < 2n) return v;
    let r = 1n << BigInt((v.toString(2).length + 1) >> 1);
    for (;;) { const next = (r + v / r) >> 1n; if (next >= r) return r; r = next; }
  }
  function quotient(p, q) {
    const long = (v) => (v < 0n ? -v : v).toString(2).length, spare = BigInt(Math.max(0, Math.min(long(p), long(q)) - 64));
    const [a, b] = [p, q].map((v) => (v < 0n ? -(-v >> spare) : v >> spare));
    return Number(a) / Number(b);
  }

  // Дробь, если значение точное; умеет то, чего нет в ast.rational: модуль и корень из полного квадрата
  function ratio(a) {
    const bare = (function go(n) {
      const out = A.map(n, go), r = out.t === 'abs' || out.t === 'root' ? A.rational(out.x) : null;
      const node = (p, q) => (q === 1n ? A.num(p) : A.div(p, q));
      if (r && out.t === 'abs') return node(r.p < 0n ? -r.p : r.p, r.q);
      if (r && r.p >= 0n && A.rational(out.n)?.p === 2n && A.rational(out.n).q === 1n) {
        const [p, q] = [r.p, r.q].map(whole);
        if (p * p === r.p && q * q === r.q) return node(p, q);
      }
      return out;
    })(a);
    return A.rational(bare);
  }

  // Уравнение h(t) = 0 как набор вопросов к нему. Обычно отвечает double, у самого нуля — дроби и precise
  function asker(h, name) {
    const env = {}, f0 = G.curve.quick(h), f = (t) => { env[name] = t; return f0(env); };
    const sums = A.some(h, (n) => n.t === 'int'); // интеграл — сумма: точных дробей у него нет, а погрешность мала
    const noise = (t) => { if (sums) return 1e-12 * Math.max(1, Math.abs(f(t)) || 0); const r = numeric.estimate(h, { [name]: t }); return r && Number.isFinite(r.e) ? 16 * r.e : r ? Infinity : 0; };
    const close = (t, v = f(t)) => v !== undefined && (v === 0 || Math.abs(v) <= noise(t)); // double не отличает от нуля
    function sharp(t) { // настоящее значение или null
      if (sums) return null;
      const r = ratio(put(h, { [name]: literal(t) }));
      if (r) { const v = quotient(r.p, r.q); return r.p === 0n ? 0 : v || (r.p < 0n ? -Number.MIN_VALUE : Number.MIN_VALUE); }
      const v = precise(h, { [name]: t }, { far: true });
      return v && !Number.isNaN(v.v) && (Math.abs(v.v) > v.e || v.e === 0) ? v.v : null;
    }
    const isZero = (t) => { const v = f(t); return v !== undefined && close(t, v) && !sharp(t); }; // null — доказать нельзя, double согласен
    // Нуль в пределах округления самой t: у sin x = 1 нет числа double, где равенство точное
    function nearly(t, ulp) {
      const v = f(t);
      if (v === undefined || !close(t, v)) return false;
      const own = sharp(t);
      if (!own) return true;
      return Math.abs(own) <= 8 * Math.max(...[-ulp, ulp].map((d) => { const u = sharp(t + d); return u === null ? 0 : Math.abs(u - own); }));
    }
    const sign = (t, v = f(t)) => (v === undefined ? undefined : close(t, v) ? Math.sign(sharp(t) ?? 0) : Math.sign(v));
    return { f, close, sharp, isZero, nearly, sign, sums };
  }
  const denominators = (a) => [...(a.t === 'div' ? [a.b] : []), ...A.children(a).flatMap(denominators)];
  const middle = (a, b) => { const m = a / 2 + b / 2; return m === a || m === b ? undefined : m; };

  function roots(h, lo, hi, { name = 'x', critical = false } = {}) {
    const { f, close, isZero, nearly, sign, sharp, sums } = asker(h, name);
    if (!A.freeVars(h).includes(name)) return { at: [], same: !critical && isZero(lo) ? 'all' : '', many: false, turns: [] };
    const slope = numeric.derivative(h, name), d = slope && ((g, env) => (t) => { env[name] = t; return g(env); })(G.curve.quick(slope), {});
    const step = (hi - lo) / GRID, found = [];
    const ulp = (t) => 64 * Number.EPSILON * Math.max(Math.abs(t), 1e-3 * step);
    // Знаменатель здесь нуль: функции нет, даже если double её вычислил
    const holes = denominators(h).filter((q) => A.freeVars(q).includes(name)).map((q) => asker(q, name));
    const gone = (t) => f(t) === undefined || holes.some((q) => { const v = q.f(t); return v === undefined || Math.abs(v) <= 4 * Math.max(...[-1, 1].map((k) => Math.abs((q.f(t + k * ulp(t)) ?? v) - v))); });
    const add = (t) => { if (t !== undefined && t >= lo && t <= hi && !gone(t)) found.push(t); };
    const round = (t) => { for (const r of shorter(t)) if (isZero(r)) return r; return undefined; };

    function cross(a, va, b, vb) { // знаки разные
      const from = a, to = b, least = Math.min(Math.abs(va), Math.abs(vb)), most = Math.max(Math.abs(va), Math.abs(vb));
      for (let i = 0; i < 1100; i++) {
        const m = middle(a, b);
        if (m === undefined || Math.abs(b - a) < 1e-300) break;
        const vm = f(m);
        if (vm === undefined) return hole(a, va, b, vb, m);
        if (vm === 0) { a = b = m; va = vb = 0; break; }
        if ((vm < 0) === (va < 0)) { a = m; va = vm; } else { b = m; vb = vm; }
      }
      const t = Math.abs(va) <= Math.abs(vb) ? a : b, wide = 1e-7 * step;
      const nice = round(t);
      if (sums && from <= 0 && to >= 0 && isZero(0)) return add(0); // ∫₀ˣ s² ds: у нуля пологое место, точных знаков нет
      if (!sums && (close(t - wide) || close(t + wide))) return slow(from, to); // пологое место: double видит нуль на целом отрезке
      if (nice !== undefined) return add(nice);
      if (va && vb && (Math.min(Math.abs(va), Math.abs(vb)) >= least || Math.max(Math.abs(va), Math.abs(vb)) > 1e-3 * most) && !close(t)) return undefined; // полюс или скачок
      return add(t);
    }
    function slow(a, b) { // то же по точным знакам
      const sa = sign(a), sb = sign(b);
      if (!sa || !sb || sa === sb) return undefined;
      for (let i = 0; i < 60; i++) {
        const m = middle(a, b);
        if (m === undefined) break;
        const s = sign(m);
        if (s === undefined) return undefined;
        if (s === 0) { a = b = m; break; }
        if (s === sa) a = m; else b = m;
      }
      const t = a / 2 + b / 2, nice = [...shorter(t), 0].find((r) => Math.abs(r - t) < 1e-9 * step && (gone(r) || isZero(r)));
      return add(nice ?? t); // gone(r) отсеет add
    }
    function hole(a, va, b, vb, m) { // внутри есть точка, где функции нет: корень ищем по обе стороны
      const [l, vl] = edge(a, va, m), [r, vr] = edge(b, vb, m);
      side(a, va, l, vl);
      side(b, vb, r, vr);
    }
    function edge(a, va, b) {
      for (let i = 0; i < 1100; i++) { const m = middle(a, b); if (m === undefined) break; const vm = f(m); if (vm === undefined) b = m; else { a = m; va = vm; } }
      return [a, va];
    }
    function side(a, va, e, ve) { // от внутренней точки a до края области e
      const whole = [...shorter(e), ...(Math.abs(e) < 1e-12 * step ? [0] : [])].find((r) => isZero(r));
      if (whole !== undefined) add(whole);
      if (va && ve && (va < 0) !== (ve < 0) && !close(e, ve)) { if (a < e) cross(a, va, e, ve); else cross(e, ve, a, va); } else if (whole === undefined && nearly(e, ulp(e))) add(e);
    }

    // ---- Сетка: доли шага сдвинуты, чтобы не попадать на круглые числа ----
    const at = [lo];
    for (let i = 0; i < GRID; i++) at.push(lo + step * (i + 0.4142135623));
    at.push(hi);
    let dense = false; // колебания чаще сетки: найдено заведомо не всё
    if (d && !critical) {
      const out = [lo];
      let extra = 0;
      const same = (a, b) => (a < 0) === (b < 0);
      // Между соседними точками производная меняет знак не больше раза, а функция идёт туда, куда она велит
      const go = (a, va, da, b, vb, db, depth, calm) => { // calm: один поворот уже видели, второй раз подряд — верим
        if (va === undefined || vb === undefined) return;
        const m = a + (b - a) * 0.4871, vm = f(m), dm = d(m), signs = [da, d(a + (b - a) * 0.2371), dm, d(a + (b - a) * 0.7713), db].filter((u) => u);
        const turned = signs.reduce((n, u, i) => n + (i && !same(u, signs[i - 1]) ? 1 : 0), 0), lost = !turned && va && vb && same(va, vb) && Math.abs(vb - va) > 1e-12 * Math.abs(va) && !same(vb - va, da);
        if ((vm !== undefined && turned < (calm ? 2 : 1) && !lost) || (close(a, va) && close(b, vb))) return;
        if (!depth || extra > DENSE) { dense = true; return; }
        extra++;
        go(a, va, da, m, vm, dm, depth - 1, turned === 1);
        out.push(m);
        go(m, vm, dm, b, vb, db, depth - 1, turned === 1);
      };
      let a = lo, va = f(a), da = d(a);
      for (const b of at.slice(1)) { const vb = f(b), db = d(b); go(a, va, da, b, vb, db, 7, false); out.push(b); a = b; va = vb; da = db; }
      at.splice(0, at.length, ...out);
    }
    const v = at.map(f);
    let size = 0;
    for (const u of v) if (u !== undefined && Number.isFinite(u)) size = Math.max(size, Math.abs(u));

    // Куски, где h неотличима от нуля: линии совпадают или очень пологое место
    const flat = at.map((t, i) => v[i] !== undefined && Math.abs(v[i]) <= 1e-9 * Math.max(1, size) && close(t, v[i])), skip = new Uint8Array(at.length);
    let same = '';
    for (let i = 0; i < at.length; i++) {
      if (!flat[i]) continue;
      let j = i;
      while (flat[j + 1]) j++;
      if (j - i >= 2) {
        const really = [0.31, 0.57, 0.83].every((k) => !sharp(at[i] + (at[j] - at[i]) * k)), a = Math.max(0, i - 1), b = Math.min(at.length - 1, j + 1);
        for (let k = a; k < b; k++) skip[k] = 1;
        if (really) same = i <= 1 && j >= at.length - 2 ? 'all' : 'part';
        else if (sign(at[a]) !== sign(at[b])) slow(at[a], at[b]);
        else if (d) { const c = turn(at[a], at[b]); if (c !== undefined) bottom(c); }
      }
      i = j;
    }

    function turn(a, b) { // нуль производной между a и b
      const da = d(a), db = d(b);
      if (!da || !db || (da < 0) === (db < 0)) return undefined;
      for (let i = 0; i < 1100; i++) {
        const m = middle(a, b);
        if (m === undefined || Math.abs(b - a) < 1e-300) break;
        const dm = d(m);
        if (dm === 0 || dm === undefined) return m;
        if ((dm < 0) === (da < 0)) a = m; else b = m;
      }
      return Math.abs(a) < Math.abs(b) ? a : b;
    }
    function lowest(a, b) { // производной нет: золотым сечением
      const q = 0.6180339887, g = (t) => { const u = f(t); return u === undefined ? Infinity : Math.abs(u); };
      for (let i = 0; i < 90; i++) { const l = b - q * (b - a), r = a + q * (b - a); if (g(l) < g(r)) b = r; else a = l; }
      return a / 2 + b / 2;
    }
    function bottom(c) { // касание в точке c?
      const nice = [...shorter(c), ...(Math.abs(c) < 1e-9 * step ? [0] : [])].find((r) => isZero(r));
      if (nice !== undefined) { add(nice); return true; }
      if (!nearly(c, ulp(c))) return false;
      add(c);
      return true;
    }

    v.forEach((u, i) => { if (u === 0 && !skip[i]) v[i] = sharp(at[i]) ?? 0; }); // x⁹ + 1 − 1 у double нуль уже при x = 0,01
    const turns = [];
    for (let i = 1; i < at.length && found.length <= MANY; i++) {
      const a = at[i - 1], b = at[i], va = v[i - 1], vb = v[i];
      if (skip[i - 1] || (va === undefined && vb === undefined)) continue;
      if (va === undefined || vb === undefined) {
        const inner = va === undefined ? [b, vb, a] : [a, va, b];
        side(inner[0], inner[1], ...edge(...inner));
        continue;
      }
      if (va === 0) add(a);
      const c = d ? turn(a, b) : i > 1 && v[i - 2] !== undefined && Math.abs(va) <= Math.abs(v[i - 2]) && Math.abs(va) <= Math.abs(vb) ? lowest(at[i - 2], b) : undefined;
      if (c !== undefined) {
        const vc = f(c);
        turns.push(c);
        if (vc === undefined || gone(c)) { // полюс или дырка: смотрим по обе стороны
          const near = Math.max(ulp(c), 1e-9 * step), l = Math.max(a, c - near), r = Math.min(b, c + near), vl = f(l), vr = f(r);
          if (va && vl && (va < 0) !== (vl < 0)) cross(a, va, l, vl);
          if (vb && vr && (vb < 0) !== (vr < 0)) cross(r, vr, b, vb);
          continue;
        }
        if (bottom(c)) continue;
        if (c > a && c < b) {
          if (va && vc && (va < 0) !== (vc < 0)) cross(a, va, c, vc);
          if (vb && vc && (vb < 0) !== (vc < 0)) cross(c, vc, b, vb);
          continue;
        }
      }
      if (va && vb && (va < 0) !== (vb < 0)) cross(a, va, b, vb);
    }
    if (v.at(-1) === 0 && !skip[at.length - 2]) add(hi);
    found.sort((a, b) => a - b);
    const clean = found.filter((t, i) => !i || t - found[i - 1] > 1e-9 * Math.max(step, Math.abs(t)));
    return { at: clean.slice(0, MANY), same, many: clean.length > MANY || dense, turns };
  }

  function places(model) {
    const name = model.kind === 'xs' ? 'x' : 'y', memo = new Map();
    const on = (a) => (lo, hi) => {
      const key = `${a === model.F} ${lo} ${hi}`;
      if (!memo.has(key)) { if (memo.size > 8) memo.clear(); memo.set(key, roots(a, lo, hi, { name })); }
      return memo.get(key).at;
    };
    const lines = on(model.zero);
    // Знак меняется и на разрывах: у 1/x < 1 граница и в x = 1, и в x = 0
    const poles = [];
    (function visit(a) { if (a.t === 'div' && A.freeVars(a.b).includes(name)) poles.push(a.b); if (a.t === 'fn' && ['tan', 'cot', 'sec', 'csc'].includes(a.name)) poles.push(A.fn(['tan', 'sec'].includes(a.name) ? 'cos' : 'sin', a.x)); if (a.t === 'pow' && A.freeVars(a.x).includes(name)) poles.push(a.x); if (a.t === 'fn' && a.name === 'sign') poles.push(a.x); if (a.t === 'root' || a.t === 'log' || (a.t === 'fn' && a.name === 'ln')) poles.push(a.x); A.children(a).forEach(visit); })(model.F);
    const other = poles.map((p) => (lo, hi) => roots(p, lo, hi, { name }).at);
    return { places: lines, breaks: (lo, hi) => [...lines(lo, hi), ...other.flatMap((f) => f(lo, hi))].sort((a, b) => a - b) };
  }

  // ---- Проверка подстановкой ----
  const compiled = new WeakMap();
  const tool = (m) => {
    if (!compiled.has(m)) {
      const d = (a, k) => a && numeric.derivative(a, k), { zero } = m, zx = d(zero, 'x'), zy = d(zero, 'y');
      const two = (a) => { if (!a) return () => undefined; const f = G.curve.quick(a), env = {}; return (x, y) => { env.x = x; env.y = y; return f(env); }; };
      compiled.set(m, { F: two(m.F), zero: two(zero), zx: two(zx), zy: two(zy), second: null, more: () => ({ zxx: two(d(zx, 'x')), zxy: two(d(zx, 'y')), zyy: two(d(zy, 'y')) }) });
    }
    return compiled.get(m);
  };
  // size — единиц в пикселе: точка должна лежать на линии намного точнее, чем видно
  function holds(m, x, y, size) {
    const t = tool(m), v = t.F(x, y), z = t.zero(x, y);
    if (v === undefined || z === undefined || !Number.isFinite(z)) return false;
    if (v === 0 || z === 0) return true;
    const e = numeric.estimate(m.zero, { x, y });
    if (e && Number.isFinite(e.e) && Math.abs(z) <= 32 * e.e) return true;
    const near = Math.max(1e-6 * size, 1e-13 * Math.max(Math.abs(x), Math.abs(y)));
    const grow = (dx, dy) => { const u = t.zero(x + dx, y + dy); return u === undefined ? 0 : Math.abs(u - z); };
    const reach = Math.max(grow(near, 0), grow(-near, 0), grow(0, near), grow(0, -near));
    // Скачок у полюса тоже «растёт», поэтому сдвиг вдесятеро меньше обязан менять значение намного слабее
    const tenth = Math.max(grow(near / 10, 0), grow(-near / 10, 0), grow(0, near / 10), grow(0, -near / 10));
    return Math.abs(z) <= reach && tenth <= 0.5 * reach;
  }
  // Точно ли: обе формулы обращаются в нуль на дробях
  function exact(list, x, y) {
    const at = { x: literal(x), y: literal(y) };
    return list.every((m) => { const r = ratio(put(m.F, at)); return !!r && r.p === 0n; });
  }

  // ---- Две линии ----
  const AXIS = {};
  for (const [name, kind, f] of [['x', 'fx', Y], ['y', 'gy', X]]) AXIS[name] = { state: 'ok', kind, F: f, zero: f, k: A.num(1), letters: [], rel: A.rel('=', f, A.num(0)), [kind === 'fx' ? 'f' : 'g']: A.num(0) };

  const inside = (b, x, y, size) => x >= b.x0 - size && x <= b.x1 + size && y >= b.y0 - size && y <= b.y1 + size;
  // Прямые x = c: каждая отдельной строкой
  function lines(m, b) {
    if (m.kind !== 'xs' && m.kind !== 'ys') return [m];
    const [name, lo, hi, kind, slot] = m.kind === 'xs' ? ['x', b.x0, b.x1, 'gy', 'g'] : ['y', b.y0, b.y1, 'fx', 'f'];
    return roots(m.zero, lo, hi, { name }).at.map((c) => ({ ...m, kind, [slot]: literal(c) }));
  }
  function meet(a, b, box, size) {
    const out = { points: [], same: '', many: false };
    for (const p of lines(a, box)) for (const q of lines(b, box)) {
      const r = one(p, q, box, size);
      out.points.push(...r.points);
      if (r.same && (r.same === 'part' || !out.same)) out.same = r.same;
      out.many ||= r.many || out.points.length > MANY;
      if (out.many) break;
    }
    const kept = [];
    for (const p of out.points.sort((p, q) => p.x - q.x || p.y - q.y)) {
      const [x, y] = [tidy(p.x, size), tidy(p.y, size)];
      if (exact([a, b], x, y)) Object.assign(p, { x, y });
      if (kept.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 1e-4 * size) || !holds(a, p.x, p.y, size) || !holds(b, p.x, p.y, size)) continue;
      kept.push({ ...p, exact: exact([a, b], p.x, p.y) });
    }
    return { ...out, points: kept.slice(0, MANY) };
  }
  function one(a, b, box, size) {
    if (a.kind === 'curve' && b.kind === 'curve') return along(a, b, box, size);
    if (a.kind === 'curve' || (a.kind === 'gy' && b.kind === 'fx')) [a, b] = [b, a];
    const byX = a.kind === 'fx', own = byX ? a.f : a.g, name = byX ? 'x' : 'y', other = byX ? 'y' : 'x';
    // y − f(x) = 0 подставляем как g(x) − f(x): без множителя k и лишних действий
    const h = b.kind === a.kind ? A.sub(own, byX ? b.f : b.g) : b.kind === 'curve' ? put(b.zero, { [other]: own }) : A.sub(X, put(b.g, { y: own }));
    const [lo, hi] = byX ? [box.x0, box.x1] : [box.y0, box.y1];
    const r = roots(b.kind === a.kind && A.equal(own, byX ? b.f : b.g) ? A.num(0) : h, lo, hi, { name });
    const value = G.curve.quick(own), points = [];
    for (const t of r.at) {
      let u = value({ [name]: t });
      if (u === undefined) continue;
      u = tidy(u, size);
      const [x, y] = byX ? [t, u] : [u, t];
      if (inside(box, x, y, size)) points.push({ x, y });
    }
    let { same } = r;
    if (same && !seen(own, name, lo, hi, box, byX)) same = ''; // совпадают там, где обеих не видно
    return { points, same, many: r.many };
  }
  function seen(own, name, lo, hi, box, byX) {
    const f = G.curve.quick(own), [a, b] = byX ? [box.y0, box.y1] : [box.x0, box.x1];
    for (let i = 0; i <= 200; i++) { const v = f({ [name]: lo + ((hi - lo) * i) / 200 }); if (v !== undefined && v >= a && v <= b) return true; }
    return false;
  }

  // Две неявные линии: идём вдоль первой
  function along(a, b, box, size) {
    const w = (box.x1 - box.x0) / size, ta = tool(a), tb = tool(b);
    if (A.equal(a.zero, b.zero)) return { points: [], same: 'all', many: false };
    const paths = G.curve.contour(ta.zero, box, w, w * (box.y1 - box.y0) / (box.x1 - box.x0), { cell: 2.5 });
    const points = [];
    let on = 0, all = 0;
    const put2 = (p) => {
      if (!p || !inside(box, ...p, size)) return;
      if (Math.abs(bend(ta, tb, ...p) ?? 1) < 1e-4 * Math.hypot(ta.zx(...p), ta.zy(...p)) * Math.hypot(tb.zx(...p), tb.zy(...p))) { // касание: обычный Ньютон сходится плохо
        const t = touch(ta, tb, ...p, size), z = t && tb.zero(...t);
        if (t && z !== undefined && Math.hypot(t[0] - p[0], t[1] - p[1]) < 1e-3 * size && Math.abs(z) <= 64 * (numeric.estimate(b.zero, { x: t[0], y: t[1] })?.e || 0)) p = t;
      }
      const nice = [p, ...[...shorter(p[0]), p[0]].flatMap((x) => [...shorter(p[1]), p[1]].map((y) => [x, y]))].reverse();
      const best = nice.find(([x, y]) => holds(a, x, y, 1e-3 * size) && holds(b, x, y, 1e-3 * size)) ?? p;
      if (!points.some((o) => Math.hypot(o.x - best[0], o.y - best[1]) < 1e-3 * size)) points.push({ x: best[0], y: best[1] });
    };
    for (const path of paths) {
      const v = path.map(([x, y]) => pull(ta, x, y)).map((p) => [...p, tb.zero(...p), bend(ta, tb, ...p)]);
      for (let i = 0; i < v.length; i++) {
        const [x, y, u, s] = v[i];
        all++;
        const gx = tb.zx(x, y), gy = tb.zy(x, y);
        if (u !== undefined && Math.abs(u) <= 1e-7 * size * Math.hypot(gx ?? 0, gy ?? 0)) on++;
        if (!i) continue;
        const [px, py, pu, ps] = v[i - 1];
        if (u === undefined || pu === undefined) continue;
        if ((u < 0) !== (pu < 0) || u === 0) put2(newton(ta, tb, (x + px) / 2, (y + py) / 2, size));
        else if (s !== undefined && ps !== undefined && (s < 0) !== (ps < 0)) { // градиенты параллельны: касание или два близких пересечения
          const t = touch(ta, tb, (x + px) / 2, (y + py) / 2, size);
          if (!t) continue;
          const z = tb.zero(...t), e = numeric.estimate(b.zero, { x: t[0], y: t[1] });
          if (z === undefined) continue;
          if (Math.abs(z) <= 64 * (e?.e || 0) + 1e-13 * size * Math.hypot(tb.zx(...t) ?? 0, tb.zy(...t) ?? 0)) put2(t);
          else if ((z < 0) !== (u < 0)) for (const q of [[x, y], [px, py]]) put2(newton(ta, tb, (q[0] + t[0]) / 2, (q[1] + t[1]) / 2, size));
        }
      }
      if (points.length > MANY) break;
    }
    if (all > 8 && on > 0.9 * all) return { points: [], same: 'all', many: false };
    if (on > 12 && on > 0.05 * all) return { points: [], same: 'part', many: false };
    return { points, same: '', many: points.length > MANY };
  }
  // На линию по градиенту
  function pull(t, x, y) {
    for (let i = 0; i < 3; i++) {
      const v = t.zero(x, y), gx = t.zx(x, y), gy = t.zy(x, y), g = gx * gx + gy * gy;
      if (!(g > 0) || !Number.isFinite(v / g)) break;
      x -= (v * gx) / g; y -= (v * gy) / g;
    }
    return [x, y];
  }
  const bend = (a, b, x, y) => { const v = a.zx(x, y) * b.zy(x, y) - a.zy(x, y) * b.zx(x, y); return Number.isNaN(v) ? undefined : v; };
  function solve2(x, y, size, step) {
    const [sx, sy] = [x, y];
    for (let i = 0; i < 60; i++) {
      const [u, v, a, b, c, d] = step(x, y), det = a * d - b * c;
      const dx = (u * d - v * b) / det, dy = (v * a - u * c) / det;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return u === 0 && v === 0 ? [x, y] : null;
      x -= dx; y -= dy;
      if (Math.hypot(x - sx, y - sy) > 25 * size) return null;
      if (Math.hypot(dx, dy) <= 4e-16 * Math.hypot(x, y) + 1e-15 * size) break;
    }
    return [x, y];
  }
  const newton = (a, b, x, y, size) => solve2(x, y, size, (p, q) => [a.zero(p, q), b.zero(p, q), a.zx(p, q), a.zy(p, q), b.zx(p, q), b.zy(p, q)]);
  function touch(a, b, x, y, size) {
    const A2 = a.second ??= a.more(), B2 = b.second ??= b.more();
    return solve2(x, y, size, (p, q) => {
      const ax = a.zx(p, q), ay = a.zy(p, q), bx = b.zx(p, q), by = b.zy(p, q);
      const axy = A2.zxy(p, q), bxy = B2.zxy(p, q);
      return [a.zero(p, q), ax * by - ay * bx, ax, ay, A2.zxx(p, q) * by + ax * bxy - axy * bx - ay * B2.zxx(p, q), axy * by + ax * B2.zyy(p, q) - A2.zyy(p, q) * bx - ay * bxy];
    });
  }

  // ---- Вершины ----
  function peaks(m, box, size) {
    if (m.kind !== 'fx' || !A.freeVars(m.f).includes('x')) return { points: [], many: false };
    const slope = numeric.derivative(m.f, 'x'), f = G.curve.quick(m.f), at = (x) => f({ x });
    if (!slope) return { points: [], many: false };
    const r = roots(slope, box.x0, box.x1, { critical: true }), base = roots(m.f, box.x0, box.x1, { critical: true });
    const out = [], reach = (box.x1 - box.x0) / GRID / 50;
    for (const t of [...r.at, ...(base.turns ?? [])]) { // turns — изломы: у │x│ производная меняет знак скачком
      const x = [...shorter(t)].find((s) => ratio(put(slope, { x: literal(s) }))?.p === 0n) ?? tidy(t, size), y = at(x);
      if (y === undefined || !Number.isFinite(y) || out.some((p) => Math.abs(p.x - x) < reach)) continue;
      const near = [-reach, reach, -reach / 100, reach / 100].map((d) => { const v = at(x + d); return v === undefined ? NaN : v - y; });
      const type = near.every((d) => d > 0) ? 'min' : near.every((d) => d < 0) ? 'max' : null;
      // Разрыв с изолированным значением — не вершина: рядом функция обязана стремиться к y
      if (!type || Math.abs(near[2]) > 0.5 * Math.abs(near[0]) || Math.abs(near[3]) > 0.5 * Math.abs(near[1]) || !inside(box, x, y, size)) continue;
      const values = { x: literal(x) }, zero = ratio(put(slope, values)), high = ratio(put(m.f, values)), cusp = !zero && !!high && slopeJumps(slope, x, reach);
      const whole = tidy(y, size);
      out.push({ x, y: whole, type, exact: !!high && Number(high.p) / Number(high.q) === whole && ((!!zero && zero.p === 0n) || cusp) });
    }
    return { points: out.sort((a, b) => a.x - b.x).slice(0, MANY), many: r.many };
  }
  const slopeJumps = (slope, x, d) => { const f = G.curve.quick(slope), a = f({ x: x - d * 1e-3 }), b = f({ x: x + d * 1e-3 }); return a !== undefined && b !== undefined && a * b < 0 && Math.abs(a - b) > 1e-2; };

  // ---- Касательная и площадь ----
  function tangent(m, x) {
    if (m.kind !== 'fx' || m.region) return null;
    const slope = numeric.derivative(m.f, 'x'), y = numeric.value(m.f, { x }), k = slope && numeric.value(slope, { x });
    return y === undefined || k === undefined || k === null || !Number.isFinite(y) || !Number.isFinite(k) ? null : { x, y, slope: k, shift: y - k * x, exact: [m.f, slope].every((a) => ratio(put(a, { x: literal(x) }))) };
  }
  const CALLS = 60000;
  function area(a, b, from, to) {
    if (from > to) [from, to] = [to, from];
    if (from === to) return { size: 0, signed: 0 };
    const h = b ? A.sub(a.f, b.f) : a.f, f = G.curve.quick(h), r = roots(h, from, to);
    if (r.same === 'all') return { size: 0, signed: 0 };
    let calls = 0, size = 0, signed = 0;
    const g = (x) => { const v = ++calls > CALLS ? undefined : f({ x }); return v === undefined ? NaN : v; };
    if (r.many) return null;
    const ends = [from, ...r.at.filter((x) => x > from && x < to), to];
    // У полюса квадратура может не заметить расходимость: проверяем сеткой
    for (let i = 0; i <= 400; i++) if (Number.isNaN(g(from + ((to - from) * (i + (i ? (i < 400 ? 0.37 : 0) : 0))) / 400))) return null;
    for (let i = 1; i < ends.length; i++) {
      const v = numeric.integral(g, ends[i - 1], ends[i]);
      if (v === undefined || calls > CALLS) return null;
      size += Math.abs(v);
      signed += v;
    }
    return { size, signed };
  }

  // Отрезок для площади: до w в обе стороны от x, но не дальше места, где функция кончается. snap округляет к сетке
  function span(a, x, w, snap = (v) => v) {
    const fits = (v) => area(a, null, x, v) !== null;
    return [-1, 1].map((side) => {
      const far = snap(x + side * w);
      if (fits(far)) return far;
      let [good, bad] = [x, far];
      for (let i = 0; i < 14; i++) { const m = (good + bad) / 2; if (fits(m)) good = m; else bad = m; }
      const near = snap(good);
      return fits(near) ? near : x + (good - x) * 0.8; // у полюса площадь безмерна, отступаем
    });
  }

  // ---- Точные значения из решателя ----
  // Уравнения берём как набраны (углы градусов не раскрыты), буквы заменены числами
  const exactly = (a, b, values) => A.system([a, b].map((m) => put(m.rel, Object.fromEntries(Object.entries(values).map(([k, v]) => [k, literal(v)])))));
  const plain = (a) => (a.approx ? { ...a, approx: false } : a);
  const SERIES = 60, LONG = 48;
  // → { points, extra, infinite }: у точек появились exactX, exactY (AST); extra — решения за краем поля
  function match(points, result, models, box, size, angle) {
    const out = { points: points.map((p) => ({ ...p })), extra: [], infinite: result.kind === 'endless' || (result.kind === 'solutions' && result.integer.length > 0) };
    if (result.kind !== 'solutions') return out;
    const names = (result.variables ?? [result.variable]).filter(Boolean).map(A.key);
    if (names.join() !== 'x,y') return out;
    for (const s of result.main) {
      if (s.t !== 'system') continue;
      const cells = ['x', 'y'].map((k) => s.rows.find((r) => r.op === '=' && r.l.t === 'sym' && A.key(r.l) === k));
      if (cells.some((r) => !r)) continue;
      const loose = new Set(cells.flatMap((r) => A.freeVars(r.r)));
      if (loose.size > 1 || [...loose].some((k) => !result.integer.includes(k))) continue;
      const k = [...loose][0], rough = cells.some((r) => r.approx || r.r.approx);
      for (let n = k ? -SERIES : 0; n <= (k ? SERIES : 0); n++) {
        const values = cells.map((r) => (k ? put(plain(r.r), { [k]: literal(n) }) : plain(r.r)));
        const [x, y] = values.map((v) => numeric.value(v, {}, { angle }));
        if (![x, y].every((v) => typeof v === 'number' && Number.isFinite(v)) || !models.every((m) => holds(m, x, y, size))) continue;
        const p = out.points.find((q) => Math.hypot(q.x - x, q.y - y) < 1e-4 * size);
        const known = rough ? {} : { exactX: k ? short(values[0], angle) : values[0], exactY: k ? short(values[1], angle) : values[1] };
        if (p) { if (known.exactX && known.exactY && Calc.core.print(known.exactX).length + Calc.core.print(known.exactY).length <= LONG) Object.assign(p, known); } else if (inside(box, x, y, 0)) out.points.push({ x, y, exact: false, ...known });
        else if (!k) out.extra.push({ x, y, exact: exact(models, x, y), ...known });
      }
    }
    out.points.sort((p, q) => p.x - q.x || p.y - q.y);
    return out;
  }
  // π/6 + 2π·1 → 13π/6
  function short(a, angle) {
    const r = Calc.engine.solve(a, { angle });
    return r.kind === 'value' && r.exact && !r.main[0].approx ? r.main[0] : undefined;
  }

  // ---- «Показать всё» ----
  const RANGES = [1000, 100, 30, 10, 3], ENOUGH = 26;
  function extent(models) {
    const shown = models.filter((m) => m.state === 'ok'), dots = shown.filter((m) => m.kind === 'point').map((m) => ({ x: numeric.value(m.px), y: numeric.value(m.py) })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    const curves = shown.filter((m) => m.kind !== 'point');
    let best = null;
    for (const R of RANGES) {
      const box = { x0: -R, x1: R, y0: -R, y1: R }, size = R / 400, points = [];
      let many = false;
      for (let i = 0; i < curves.length && points.length <= ENOUGH; i++) {
        const tall = { ...box, y0: -1e4 * R, y1: 1e4 * R }, space = (o) => (curves[i].kind === 'fx' && o.kind !== 'curve' ? tall : box); // y = 100·sin x
        const mine = [AXIS.x, AXIS.y, ...curves.slice(0, i)].map((o) => meet(curves[i], o, space(o), size));
        const tops = peaks(curves[i], space(curves[i]), size);
        many ||= mine.some((r) => r.many) || tops.many;
        points.push(...mine.flatMap((r) => r.points), ...tops.points);
        if (curves[i].kind === 'curve') { // замкнутая линия видна целиком
          for (const path of G.curve.contour(tool(curves[i]).zero, box, 400, 400, { cell: 4 })) {
            if (path.length > 6 && path.every(([x, y]) => Math.abs(x) < 0.98 * R && Math.abs(y) < 0.98 * R)) points.push(...[0, 1].flatMap((k) => { const s = [...path].sort((p, q) => p[k] - q[k]); return [s[0], s.at(-1)]; }).map(([x, y]) => ({ x, y, soft: true })));
          }
        }
      }
      if (many || points.length > ENOUGH) { best ??= null; continue; }
      if (points.length) { best = points; break; }
    }
    const all = [...(best ?? []), ...dots];
    if (!all.length) return null;
    const range = (k) => { const v = all.map((p) => p[k]); return [Math.min(...v), Math.max(...v)]; };
    let [x0, x1] = range('x'), [y0, y1] = range('y');
    const wide = Math.max(4, x1 - x0), high = Math.max(3, Math.min(y1 - y0, 1e6)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    if (x1 - x0 < wide) { x0 = cx - wide / 2; x1 = cx + wide / 2; }
    if (y1 - y0 < high) { y0 = cy - high / 2; y1 = cy + high / 2; }
    return { x0, x1, y0, y1 };
  }

  G.points = { roots, places, meet, peaks, holds, tangent, area, span, exactly, match, extent, AXIS, MANY };
})();
