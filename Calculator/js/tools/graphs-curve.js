'use strict';
// Линии раздела «Графики»: точки, по которым их рисовать. DOM нет. Числа — px экрана и единицы осей, w и h — размер поля.
//
//   compile(model, angle?)            модель после graphs.fix → функции: { kind, f(x), g(y), F(x, y), zero(x, y) }
//   quick(ast)                        как numeric.compile, но ∫ с переменным пределом копится от соседней точки
//   trace(f, from, to, options)       график функции одной переменной: { t: [], v: [] }, NaN разделяет куски
//       options { step, lo, hi, scale }   шаг по t; видимые значения; px в единице значений
//   contour(F, box, w, h, options)    линия F = 0: список ломаных [[x, y], …]
//       options { cell, inside }      размер клетки в px; inside(v) — вместо линии замкнутые контуры области, где inside(F)
//   dots(F, box)                      отдельные точки F = 0, рядом с которыми знак не меняется: x² + y² = 0
//   draw(curve, box, w, h, options)   всё, что нарисовать для строки: { lines: [ломаные], fill: [контуры], dots: [[x, y]] }
//
// РАЗРЫВЫ И КРАЯ. Соседние точки соединяем, только если между ними нет скачка: отрезок с большим перепадом делим пополам,
//   выбирая половину с большим перепадом. У крутой, но непрерывной линии перепад тает, у полюса и у знака нет — там линия рвётся.
//   Край области определения находим делением пополам, поэтому √x начинается точно в нуле, а ln x уходит вниз за край поля.
//   У неявной линии знак меняется и на полюсе: 1/(x − y) = 1. Там |F| у границы растёт, а не убывает, такую сторону пропускаем.
(function () {
  const { ast: A, numeric } = Calc.core;
  const G = Calc.tools.graphs;
  const DEPTH = 8, JUMPS = 250, OUT = 3; // деления пополам; сколько скачков разбирать; запас за краем поля, в его высотах
  const BLOCK = 4; // клеток в блоке: блок без перемены знака дальше не делится

  // ∫ₐˣ f(t) dt в каждой точке заново — это тысячи квадратур на кадр. Считаем от ближайшей уже известной точки.
  // Интеграл не сошёлся — дальше от постоянного предела он тоже не сойдётся: границу ищем делением пополам и за ней не считаем
  // Короткий шаг: Гаусс по 8 узлам целиком и по неравным частям: у 1/t на [−h; h] половины взаимно гасятся, будто полюса нет.
  // Разошлись — берём общую квадратуру
  const GAUSS = [[0.1834346424956498, 0.3626837833783620], [0.5255324099163290, 0.3137066458778873], [0.7966664774136267, 0.2223810344533745], [0.9602898564975363, 0.1012285362903763]];
  const eight = (f, a, b) => { const m = (a + b) / 2, h = (b - a) / 2; return h * GAUSS.reduce((s, [x, w]) => s + w * (f(m - h * x) + f(m + h * x)), 0); };
  function piece(f, a, b) {
    const m = a + 0.37 * (b - a), one = eight(f, a, b), two = eight(f, a, m) + eight(f, m, b);
    return Math.abs(one - two) <= 1e-15 + 1e-13 * Math.abs(two) ? two : numeric.integral(f, a, b);
  }
  function running(node) {
    const v = A.key(node.v), body = numeric.compile(node.x), moves = [node.lo, node.hi].map((e) => A.freeVars(e).length > 0);
    if (moves[0] === moves[1] || A.freeVars(node.x).some((k) => k !== v)) return null;
    const inner = {}, f = (t) => { inner[v] = t; return body(inner) ?? NaN; };
    const fixed = numeric.value(moves[0] ? node.hi : node.lo), end = numeric.compile(moves[0] ? node.lo : node.hi), sign = moves[0] ? -1 : 1;
    if (fixed === undefined) return () => undefined;
    let xs = [], sums = [], left = -Infinity, right = Infinity; // известные точки по порядку; за left и right интеграла нет
    const place = (u) => { let lo = 0, hi = xs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (xs[m] < u) lo = m + 1; else hi = m; } return lo; };
    function sum(u) {
      if (u === fixed) return 0;
      if (u <= left || u >= right) return undefined;
      const i = place(u);
      if (xs[i] === u) return sums[i];
      const j = i === xs.length || (i > 0 && u - xs[i - 1] < xs[i] - u) ? i - 1 : i;
      const step = j < 0 ? undefined : piece(f, xs[j], u), r = step === undefined ? numeric.integral(f, fixed, u) : sums[j] + step;
      if (r === undefined) { // ближе уже известных точек сбой ничего не значит; вплотную к пределу сперва смотрим подальше
        if (Math.abs(u - fixed) < 1e-3) sum(fixed + Math.sign(u - fixed) * 2e-3);
        if (u < fixed) { if (!(xs[0] < u)) left = Math.max(left, u); } else if (!(xs.at(-1) > u)) right = Math.min(right, u);
        return undefined;
      }
      if (xs.length > 20000) { xs = []; sums = []; }
      const k = place(u);
      xs.splice(k, 0, u); sums.splice(k, 0, r);
      return r;
    }
    return (env) => {
      const u = end(env);
      if (u === undefined || !Number.isFinite(u)) return undefined;
      const known = u > left && u < right, r = sum(u);
      if (r === undefined && known && Number.isFinite(fixed)) for (let near = fixed, far = u, i = 0; i < 12; i++) { const m = (near + far) / 2; if (sum(m) === undefined) far = m; else near = m; }
      return r === undefined ? undefined : sign * r;
    };
  }
  // Поле двигают кадр за кадром, а формула та же: посчитанное не выбрасываем
  const sumsOf = new Map();
  function kept(node) {
    const k = Calc.core.print(node), f = sumsOf.has(k) ? sumsOf.get(k) : running(node);
    sumsOf.delete(k);
    sumsOf.set(k, f);
    if (sumsOf.size > 24) sumsOf.delete(sumsOf.keys().next().value);
    return f;
  }
  // То же, что numeric.compile, но интегралы с переменным пределом накапливаются
  function quick(ast) {
    const sums = [];
    const plain = (function swap(a) {
      if (a.t === 'int' && a.lo !== undefined) { const f = kept(a); if (f) { sums.push(f); return A.sym(`∫${sums.length}`); } }
      return ['int', 'lim', 'diff'].includes(a.t) || !A.children(a).length ? a : A.map(a, swap);
    })(ast);
    if (!sums.length) return numeric.compile(ast);
    const f = numeric.compile(plain);
    return (env) => {
      const own = { ...env };
      for (let i = 0; i < sums.length; i++) { const v = sums[i](env); if (v === undefined) return undefined; own[`∫${i + 1}`] = v; }
      return f(own);
    };
  }

  function compile(m) {
    const env = { x: 0, y: 0 }, out = { kind: m.kind, region: m.region };
    const two = (a) => { const f = quick(a); return (x, y) => { env.x = x; env.y = y; return f(env); }; };
    if (m.kind === 'point') return { ...out, at: [numeric.value(m.px), numeric.value(m.py)] };
    out.F = two(m.F);
    out.zero = m.region ? out.F : two(m.zero);
    if (m.kind === 'fx') { const f = quick(m.f); out.f = (x) => { env.x = x; return f(env); }; }
    if (m.kind === 'gy') { const g = quick(m.g); out.g = (y) => { env.y = y; return g(env); }; }
    if (m.k) out.k = numeric.value(m.k);
    return out;
  }

  // ---- Функция одной переменной ----
  function trace(f, from, to, { step, lo, hi, scale }) {
    const t = [], v = [], span = hi - lo, bottom = lo - OUT * span, top = hi + OUT * span;
    const cap = (y) => (y > top ? top : y < bottom ? bottom : y);
    let jumps = 0;
    const put = (x, y) => { t.push(x); v.push(cap(y)); };
    const gap = () => { if (v.length && !Number.isNaN(v.at(-1))) { t.push(NaN); v.push(NaN); } };

    function isolate(a, va, b, vb) {
      const first = Math.abs(vb - va);
      for (let i = 0; i < 80; i++) {
        const m = a / 2 + b / 2;
        if (m <= a || m >= b) break;
        const vm = f(m);
        if (vm === undefined) return { a, va, b, vb };
        if (Math.abs(vm - va) >= Math.abs(vb - vm)) { b = m; vb = vm; } else { a = m; va = vm; }
      }
      return Math.abs(vb - va) >= 0.3 * first ? { a, va, b, vb } : null;
    }
    // Последняя точка, где функция ещё есть
    function edge(a, va, b) {
      for (let i = 0; i < 200; i++) {
        const m = a / 2 + b / 2;
        if (m === a || m === b) break;
        const vm = f(m);
        if (vm === undefined) b = m; else { a = m; va = vm; }
      }
      return [a, va];
    }
    function join(a, va, b, vb, depth) { // точка a уже поставлена
      if ((va > hi && vb > hi) || (va < lo && vb < lo)) return put(b, vb);
      const rise = Math.abs(cap(vb) - cap(va)) * scale;
      if (rise < 1 && depth < DEPTH) return put(b, vb);
      if (depth > 0) {
        const m = a + (b - a) * 0.47, vm = f(m);
        if (vm === undefined) return split(a, va, m, b, vb);
        if (Math.abs(cap(vm) - cap(va) - (cap(vb) - cap(va)) * 0.47) * scale < 0.2 && (rise < 40 || depth < DEPTH - 3)) return put(b, vb);
        join(a, va, m, vm, depth - 1);
        return join(m, vm, b, vb, depth - 1);
      }
      if (rise < 3) return put(b, vb);
      if (jumps++ > JUMPS) { if (Math.sign(va) !== Math.sign(vb) && Math.max(Math.abs(va), Math.abs(vb)) > top - bottom) gap(); return put(b, vb); }
      const j = isolate(a, va, b, vb);
      if (j) { put(j.a, j.va); gap(); put(j.b, j.vb); }
      return put(b, vb);
    }
    function split(a, va, m, b, vb) { // посередине функции нет
      const [l, vl] = edge(a, va, m), [r, vr] = edge(b, vb, m);
      if (l !== a) join(a, va, l, vl, DEPTH);
      gap();
      put(r, vr);
      if (r !== b) join(r, vr, b, vb, DEPTH);
    }

    const n = Math.max(2, Math.ceil((to - from) / step)), at = (i) => (i === n ? to : from + ((to - from) * i) / n);
    let a = from, va = f(a);
    if (va !== undefined) put(a, va);
    for (let i = 1; i <= n; i++) {
      const b = at(i), vb = f(b);
      if (va !== undefined && vb !== undefined) join(a, va, b, vb, DEPTH);
      else if (va !== undefined) { const [l, vl] = edge(a, va, b); if (l !== a) join(a, va, l, vl, DEPTH); gap(); } else if (vb !== undefined) {
        const [r, vr] = edge(b, vb, a);
        gap();
        put(r, vr);
        if (r !== b) join(r, vr, b, vb, DEPTH);
      }
      a = b; va = vb;
    }
    return { t, v };
  }

  // ---- Неявная линия: клетки с переменой знака ----
  function contour(F, { x0, y0, x1, y1 }, w, h, { cell = 2.5, inside } = {}) {
    const bw = Math.max(1, Math.ceil(w / cell / BLOCK)), bh = Math.max(1, Math.ceil(h / cell / BLOCK));
    const n = bw * BLOCK, m = bh * BLOCK, dx = (x1 - x0) / n, dy = (y1 - y0) / m;
    const X = (i) => x0 + i * dx, Y = (j) => y0 + j * dy, W = n + 1;
    const value = new Float64Array(W * (m + 1)), known = new Uint8Array(W * (m + 1));
    // 0 — внутри (F < 0), 1 — снаружи, 2 — не определено; у области всё, что не внутри, и край поля — снаружи
    const sort = (v) => (inside ? (v !== undefined && inside(v) ? 0 : 1) : v === undefined || Number.isNaN(v) ? 2 : v < 0 ? 0 : 1);
    const real = (i, j) => { const k = j * W + i; if (!known[k]) { const v = F(X(i), Y(j)); value[k] = v === undefined ? NaN : v; known[k] = 1 + sort(v); } return k; };
    const side = (i, j) => (inside && (i < 0 || j < 0 || i > n || j > m) ? 1 : known[real(i, j)] - 1);
    const val = (i, j) => value[real(i, j)];

    // Где сторона клетки пересекает линию: [x, y] или null (полюс)
    const cuts = new Map();
    function cut(i, j, across) {
      const key = ((j + 1) * (W + 2) + i + 1) * 2 + (across ? 1 : 0);
      if (cuts.has(key)) return key;
      const i2 = across ? i + 1 : i, j2 = across ? j : j + 1;
      const point = (s) => [across ? X(i + s) : X(i), across ? Y(j) : Y(j + s)];
      let a = 0, b = 1, found = 0.5;
      if (inside) {
        const out = (p, q) => p < 0 || q < 0 || p > n || q > m;
        if (out(i, j)) found = 1; else if (out(i2, j2)) found = 0; else { // бинарный поиск верен и на полюсе, и у края области определения
          const first = side(i, j);
          for (let s = 0; s < 8; s++) { const c = (a + b) / 2; if (sort(F(...point(c))) === first) a = c; else b = c; }
          found = (a + b) / 2;
        }
      } else {
        let va = val(i, j), vb = val(i2, j2);
        const least = Math.min(Math.abs(va), Math.abs(vb)), most = Math.max(Math.abs(va), Math.abs(vb));
        for (let s = 0; s < 6; s++) {
          let c = Number.isFinite(va) && Number.isFinite(vb) && vb !== va ? a - (va * (b - a)) / (vb - va) : (a + b) / 2;
          if (s % 3 === 2 || !(c > a && c < b)) c = (a + b) / 2;
          const vc = F(...point(c));
          if (vc === undefined || Number.isNaN(vc)) { found = null; break; }
          found = c;
          if (vc === 0) { va = vb = 0; break; }
          if ((vc < 0) === (va < 0)) { a = c; va = vc; } else { b = c; vb = vc; }
        }
        const now = Math.min(Math.abs(va), Math.abs(vb));
        if (found !== null && (now > least || (now === least && least > 0.05 * most))) found = null; // не убывает: полюс или скачок
        else if (found !== null && va !== 0) found = Number.isFinite(va) && Number.isFinite(vb) ? a - (va * (b - a)) / (vb - va) : (a + b) / 2;
      }
      cuts.set(key, found === null ? null : point(found));
      return key;
    }

    const lines = new Map(); // начало → [конец, …], направлены так, что F < 0 слева
    const link = (p, q) => { if (!cuts.get(p) || !cuts.get(q)) return; if (!lines.has(p)) lines.set(p, []); lines.get(p).push(q); };
    function square(i, j) {
      const c = [side(i, j), side(i + 1, j), side(i + 1, j + 1), side(i, j + 1)];
      if (c.includes(2)) return 0;
      const code = c.reduce((s, v, k) => s | (v === 0 ? 1 << k : 0), 0);
      if (code === 0 || code === 15) return 0;
      const E = [() => cut(i, j, true), () => cut(i + 1, j, false), () => cut(i, j + 1, true), () => cut(i, j, false)]; // низ, право, верх, лево
      const go = (p, q) => link(E[p](), E[q]());
      if (code === 5 || code === 10) {
        const mid = sort(F(X(i + 0.5), Y(j + 0.5))) === 0;
        if (code === 5) { if (mid) { go(0, 1); go(2, 3); } else { go(0, 3); go(2, 1); } } else if (mid) { go(3, 0); go(1, 2); } else { go(1, 0); go(3, 2); }
      } else go(...{ 1: [0, 3], 2: [1, 0], 3: [1, 3], 4: [2, 1], 6: [2, 0], 7: [2, 3], 8: [3, 2], 9: [0, 2], 11: [1, 2], 12: [3, 1], 13: [0, 1], 14: [3, 0] }[code]);
      return code;
    }

    const done = new Set(), queue = [];
    const ask = (p, q) => { const lo = inside ? -1 : 0; if (p < lo || q < lo || p > (inside ? bw : bw - 1) || q > (inside ? bh : bh - 1)) return; const k = (q + 1) * (bw + 2) + p + 1; if (!done.has(k)) { done.add(k); queue.push([p, q]); } };
    for (let q = 0; q < bh; q++) for (let p = 0; p < bw; p++) {
      const i = p * BLOCK, j = q * BLOCK, half = BLOCK / 2, first = side(i, j);
      if (first !== side(i + BLOCK, j) || first !== side(i, j + BLOCK) || first !== side(i + BLOCK, j + BLOCK) || first !== side(i + half, j + half)) ask(p, q);
    }
    if (inside) { // кайма вокруг поля: по ней контуры замыкаются
      for (let p = -1; p <= bw; p++) { ask(p, -1); ask(p, bh); }
      for (let q = 0; q < bh; q++) { ask(-1, q); ask(bw, q); }
    }
    while (queue.length) {
      const [p, q] = queue.pop();
      // У каймы нужен только ряд клеток, примыкающий к полю
      const range = (k, count, size) => (k < 0 ? [-1, 0] : k === count ? [size, size + 1] : [k * BLOCK, (k + 1) * BLOCK]);
      const [i0, i1] = range(p, bw, n), [j0, j1] = range(q, bh, m);
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const code = square(i, j);
        if (!code) continue;
        const bit = (k) => (code >> k) & 1;
        if (i === i0 && bit(0) !== bit(3)) ask(p - 1, q);
        if (i === i1 - 1 && bit(1) !== bit(2)) ask(p + 1, q);
        if (j === j0 && bit(0) !== bit(1)) ask(p, q - 1);
        if (j === j1 - 1 && bit(3) !== bit(2)) ask(p, q + 1);
      }
    }

    // Отрезки в ломаные: сначала от свободных концов, потом замкнутые
    const income = new Map();
    for (const list of lines.values()) for (const q of list) income.set(q, (income.get(q) ?? 0) + 1);
    const out = [];
    const walk = (start) => {
      const path = [cuts.get(start)];
      for (let at = start; ;) {
        const next = lines.get(at)?.pop();
        if (next === undefined) break;
        path.push(cuts.get(next));
        at = next;
      }
      if (path.length > 1) out.push(path);
    };
    for (const k of [...lines.keys()]) if ((income.get(k) ?? 0) < lines.get(k).length) walk(k);
    for (const k of [...lines.keys()]) while (lines.get(k).length) walk(k);
    return out;
  }

  // Изолированные нули: самые малые |F| на грубой сетке, дальше спуск со сжатием шага
  function dots(F, { x0, y0, x1, y1 }) {
    const n = 40, at = [], dx = (x1 - x0) / n, dy = (y1 - y0) / n;
    let sign = 0;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const x = x0 + (i + 0.13) * dx, y = y0 + (j + 0.29) * dy, v = F(x, y);
      if (v === undefined) continue;
      if (v && sign && Math.sign(v) !== sign) return [];
      sign = Math.sign(v) || sign;
      at.push([Math.abs(v), x, y]);
    }
    const found = [];
    for (const [first, sx, sy] of at.sort((a, b) => a[0] - b[0]).slice(0, 12)) {
      let v = first, x = sx, y = sy, hx = dx, hy = dy;
      for (let k = 0; k < 400 && v > 0 && hx > 1e-13 * dx; k++) {
        const near = [[x + hx, y], [x - hx, y], [x, y + hy], [x, y - hy], [x + hx, y + hy], [x - hx, y - hy], [x + hx, y - hy], [x - hx, y + hy]]
          .map(([p, q]) => { const u = F(p, q); return [u === undefined ? Infinity : Math.abs(u), p, q]; }).sort((a, b) => a[0] - b[0])[0];
        if (near[0] < v) [v, x, y] = near; else { hx /= 2; hy /= 2; }
      }
      const tidy = [x, y].map((c) => Number(c.toFixed(6)) || 0), exact = F(...tidy) === 0;
      if (!exact && v > 0) continue; // только точный нуль: малое число — ещё не нуль
      const p = exact ? tidy : [x, y];
      if (!found.some((o) => Math.hypot((o[0] - p[0]) / dx, (o[1] - p[1]) / dy) < 0.5)) found.push(p);
      if (found.length > 5) return []; // это не точки, а линия без перемены знака
    }
    return found;
  }

  // ---- Что рисовать для строки ----
  const pieces = ({ t, v }, turn) => {
    const out = [];
    let now = [];
    for (let i = 0; i <= t.length; i++) {
      if (i < t.length && !Number.isNaN(v[i])) { now.push(turn ? [v[i], t[i]] : [t[i], v[i]]); continue; }
      if (now.length) out.push(now);
      now = [];
    }
    return out;
  };
  const opposite = (op) => ({ '<': '>', '>': '<', '<=': '>=', '>=': '<=' })[op];

  function draw(c, box, w, h, { step = 1.5, cell = 2.5 } = {}) {
    const { x0, x1, y0, y1 } = box, sx = w / (x1 - x0), sy = h / (y1 - y0);
    const out = { lines: [], fill: [], dots: [] };
    if (c.kind === 'point') return out;
    const op = c.region?.op, holds = op && { '<': (v) => v < 0, '<=': (v) => v <= 0, '>': (v) => v > 0, '>=': (v) => v >= 0 }[op];
    if (c.kind === 'fx' || c.kind === 'gy') {
      const turn = c.kind === 'gy';
      out.lines = pieces(turn ? trace(c.g, y0, y1, { step: step / sy, lo: x0, hi: x1, scale: sx }) : trace(c.f, x0, x1, { step: step / sx, lo: y0, hi: y1, scale: sy }), turn);
      if (!op) return out;
      // F = k·(y − f(x)): при k < 0 знак наоборот
      const below = (c.k > 0 ? op : opposite(op))[0] === '<', far = turn ? (below ? x0 - 2 * (x1 - x0) : x1 + 2 * (x1 - x0)) : (below ? y0 - 2 * (y1 - y0) : y1 + 2 * (y1 - y0));
      out.fill = out.lines.filter((l) => l.length > 1).map((l) => (turn ? [[far, l[0][1]], ...l, [far, l.at(-1)[1]]] : [[l[0][0], far], ...l, [l.at(-1)[0], far]]));
      return out;
    }
    if (c.kind === 'xs' || c.kind === 'ys') {
      const [lo, hi] = c.kind === 'xs' ? [x0, x1] : [y0, y1], at = c.places(lo, hi), one = c.kind === 'xs' ? (x) => c.F(x, 0) : (y) => c.F(0, y);
      const bar = (a, b) => (c.kind === 'xs' ? [[a, y0], [b, y0], [b, y1], [a, y1]] : [[x0, a], [x1, a], [x1, b], [x0, b]]);
      out.lines = at.map((v) => (c.kind === 'xs' ? [[v, y0], [v, y1]] : [[x0, v], [x1, v]]));
      if (op) {
        const ends = [lo, ...c.breaks(lo, hi), hi].filter((v, i, all) => !i || v > all[i - 1]);
        for (let i = 1; i < ends.length; i++) { const v = one((ends[i - 1] + ends[i]) / 2); if (v !== undefined && holds(v)) out.fill.push(bar(ends[i - 1], ends[i])); }
      }
      return out;
    }
    out.lines = contour(c.zero, box, w, h, { cell });
    if (op) out.fill = contour(c.F, box, w, h, { cell, inside: holds });
    return out;
  }

  Calc.tools.graphs.curve = { compile, quick, trace, contour, dots, draw };
})();
