'use strict';
// Корни без символьных преобразований: многочлены с целыми коэффициентами (точно, на BigInt) и функции JS (численно).
//
//   roots.primitive(c)         целые коэффициенты без общего множителя; c[i] — коэффициент при x^i, BigInt
//   roots.squareFree(c)        многочлен с теми же корнями, но без кратных
//   roots.real(c)              все действительные корни дробями { p, q } по возрастанию: метод Штурма, точность 2^−70;
//                              корни не теряются, рациональный корень найден точно
//   roots.factor(c)            неприводимые множители многочлена без кратных корней (проверены делением)
//   roots.complex(c)           все корни [{ re, im }], числа JS
//   roots.numeric(c)           действительные корни многочлена с коэффициентами JS, в том числе кратные
//   roots.scan(f, points, o)   корни функции по сетке: смена знака, касания, края области определения
(function () {
  const X = Calc.engine.exact;
  const { Q } = X;
  const abs = (a) => (a < 0n ? -a : a);
  const bits = (n) => abs(n).toString(2).length;
  const trim = (c) => { let n = c.length; while (n && c[n - 1] === 0n) n--; return c.slice(0, n); };
  function primitive(c) {
    c = trim(c);
    const g = c.reduce((s, x) => X.gcd(s, x), 0n);
    return g > 1n ? c.map((x) => x / g) : c;
  }
  const derivative = (c) => c.slice(1).map((x, i) => x * BigInt(i + 1));

  // Остаток, умноженный на положительное число.
  function remainder(a, b) {
    const lead = b[b.length - 1], m = abs(lead);
    let r = a;
    while (r.length >= b.length) {
      const k = r.length - b.length, top = r[r.length - 1] * (lead < 0n ? -1n : 1n);
      r = trim(r.map((x, i) => x * m - (i >= k ? b[i - k] * top : 0n)));
    }
    return primitive(r);
  }
  function gcd(a, b) {
    while (b.length) [a, b] = [b, remainder(a, b)];
    return primitive(a);
  }
  function divide(a, b) { // частное или null; b без общего множителя
    const q = [];
    let r = trim(a);
    while (r.length >= b.length) {
      const k = r.length - b.length, top = r[r.length - 1], lead = b[b.length - 1];
      if (top % lead !== 0n) return null;
      const c = top / lead;
      q[k] = c;
      r = trim(r.map((x, i) => (i >= k ? x - b[i - k] * c : x)));
    }
    return r.length ? null : Array.from({ length: a.length - b.length + 1 }, (_, i) => q[i] ?? 0n);
  }
  function squareFree(c) {
    c = primitive(c);
    if (c.length < 3) return c;
    const g = gcd(c, derivative(c));
    return g.length > 1 ? primitive(divide(c, g)) : c;
  }

  // Знак многочлена в точке m/2^k
  function signAt(c, m, k) {
    let v = 0n, scale = 1n;
    const step = 1n << k;
    for (let i = c.length - 1; i >= 0; i--) { v = v * m + c[i] * scale; scale *= step; }
    return v < 0n ? -1 : v > 0n ? 1 : 0;
  }
  function real(c) {
    c = squareFree(c);
    if (c.length < 2) return [];
    if (c.length === 2) return [Q(-c[0], c[1])];
    const chain = [c, primitive(derivative(c))];
    for (;;) {
      const r = remainder(chain.at(-2), chain.at(-1));
      if (!r.length) break;
      chain.push(r.map((x) => -x));
      if (r.length === 1) break;
    }
    const changes = (m, k) => {
      let n = 0, last = 0;
      for (const p of chain) { const s = signAt(p, m, k); if (s && last && s !== last) n++; if (s) last = s; }
      return n;
    };
    const lead = c[c.length - 1];
    let bound = 1n;
    for (const x of c) while (abs(x) >= bound * abs(lead)) bound *= 2n;
    bound *= 2n;
    const out = [];
    const goal = BigInt(bits(lead) + 70);
    // полуинтервал (a; b], концы делить на 2^k
    (function split(a, b, k, va, vb) {
      const n = va - vb;
      if (n === 0) return;
      if (n > 1) {
        const m = a + b;
        const vm = changes(m, k + 1n);
        split(2n * a, m, k + 1n, va, vm);
        split(m, 2n * b, k + 1n, vm, vb);
        return;
      }
      const sb = signAt(c, b, k);
      if (sb === 0) { out.push(Q(b, 1n << k)); return; }
      const small = () => k >= goal && (b - a) << 60n <= abs(a + b);
      while (!small()) {
        const m = a + b;
        k++; a *= 2n; b *= 2n;
        const s = signAt(c, m, k);
        if (s === 0) { out.push(Q(m, 1n << k)); return; }
        if (s === sb) b = m; else a = m;
        if (k > 4000n) break;
      }
      // рациональный корень имеет знаменатель, на который делится старший коэффициент
      const mid = Q(a + b, 1n << (k + 1n));
      const near = X.qfloor(X.qadd(X.qmul(mid, Q(lead)), X.HALF));
      const guess = Q(near, lead);
      out.push(isRoot(c, guess) ? guess : mid);
    })(-bound, bound, 0n, changes(-bound, 0n), changes(bound, 0n));
    return out;
  }
  function isRoot(c, { p, q }) {
    let v = 0n, scale = 1n;
    for (let i = c.length - 1; i >= 0; i--) { v = v * p + c[i] * scale; scale *= q; }
    return v === 0n;
  }

  // ---- Комплексные корни: одновременные итерации Аберта ----

  const C = (re, im = 0) => ({ re, im });
  const mul = (a, b) => C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
  const div = (a, b) => { const m = b.re * b.re + b.im * b.im; return C((a.re * b.re + a.im * b.im) / m, (a.im * b.re - a.re * b.im) / m); };
  const sub = (a, b) => C(a.re - b.re, a.im - b.im);
  const size = (z) => Math.hypot(z.re, z.im);
  function toNumbers(c) { // общий сдвиг, чтобы поместиться в double
    const shift = Math.max(0, ...c.map((x) => bits(x) - 900));
    return c.map((x) => Number(x >> BigInt(shift)));
  }
  function complex(ints) {
    const c = typeof ints[0] === 'bigint' ? toNumbers(ints) : ints;
    const n = c.length - 1;
    if (n < 1) return [];
    const at = (z) => {
      let v = C(0), d = C(0);
      for (let i = n; i >= 0; i--) { d = mul(d, z); d.re += v.re; d.im += v.im; v = mul(v, z); v.re += c[i]; }
      return [v, d];
    };
    const radius = Math.max(...c.slice(0, n).map((x, i) => Math.abs(x / c[n]) ** (1 / (n - i)))) || 1;
    let z = Array.from({ length: n }, (_, i) => C(radius * Math.cos((2 * Math.PI * i) / n + 0.4), radius * Math.sin((2 * Math.PI * i) / n + 0.4)));
    for (let round = 0; round < 300; round++) {
      let moved = 0;
      z = z.map((x, i) => {
        const [v, d] = at(x);
        if (size(v) === 0) return x;
        const w = div(v, d.re || d.im ? d : C(1e-300));
        let s = C(0);
        z.forEach((y, j) => { if (j !== i) { const t = sub(x, y); if (size(t)) { const r = div(C(1), t); s = C(s.re + r.re, s.im + r.im); } } });
        const step = div(w, sub(C(1), mul(w, s)));
        if (!Number.isFinite(step.re) || !Number.isFinite(step.im)) return x;
        moved = Math.max(moved, size(step) / Math.max(1e-300, size(x)));
        return sub(x, step);
      });
      if (moved < 1e-15) break;
    }
    return z.map((x) => (Math.abs(x.im) < 1e-11 * size(x) ? C(x.re) : Math.abs(x.re) < 1e-11 * size(x) ? C(0, x.im) : x));
  }

  // ---- Разложение на множители над целыми числами ----

  function factor(c) {
    c = primitive(c);
    const out = [];
    for (const r of real(c)) {
      if (!isRoot(c, r)) continue;
      out.push([-r.p, r.q]);
      c = divide(c, [-r.p, r.q]);
    }
    if (c.length < 2) return out;
    (function split(p) {
      const n = p.length - 1;
      if (n < 4 || n > 10) { out.push(p); return; }
      const z = complex(p), lead = Number(p[n]);
      for (let k = 2; k <= n / 2; k++) {
        const found = subset(z, k, (chosen) => {
          let m = [C(lead)]; // Π (x − zᵢ), старший коэффициент первым
          for (const r of chosen) { const next = [...m, C(0)]; m.forEach((x, i) => { next[i + 1] = sub(next[i + 1], mul(x, r)); }); m = next; }
          if (!m.every((x) => Number.isFinite(x.re) && Math.abs(x.re) < 1e14 && Math.abs(x.im) < 1e-3 && Math.abs(x.re - Math.round(x.re)) < 1e-3)) return null;
          const d = primitive(m.map((x) => BigInt(Math.round(x.re))).reverse());
          const q = d.length === k + 1 ? divide(p, d) : null;
          return q && [d, primitive(q)];
        });
        if (found) { out.push(found[0]); split(found[1]); return; }
      }
      out.push(p);
    })(c);
    return out.sort((a, b) => a.length - b.length);
  }
  function subset(list, k, test) {
    const chosen = [];
    return (function go(from) {
      if (chosen.length === k) return test(chosen);
      for (let i = from; i <= list.length - (k - chosen.length); i++) {
        chosen.push(list[i]);
        const r = go(i + 1);
        chosen.pop();
        if (r) return r;
      }
      return null;
    })(0);
  }

  // ---- Многочлен с приближёнными коэффициентами ----

  // Между соседними корнями производной функция монотонна, поэтому корни не теряются; касания ловит допуск.
  function numeric(c) {
    let n = c.length;
    while (n && c[n - 1] === 0) n--;
    c = c.slice(0, n);
    if (n < 2) return [];
    if (n === 2) return [-c[0] / c[1]];
    const value = (x) => { let v = 0, e = 0; for (let i = n - 1; i >= 0; i--) { v = v * x + c[i]; e = e * Math.abs(x) + Math.abs(c[i]); } return Math.abs(v) <= 1e-14 * n * e ? 0 : v; };
    const bound = 1 + Math.max(...c.slice(0, -1).map((x) => Math.abs(x / c[n - 1])));
    const points = [-bound, ...numeric(c.slice(1).map((x, i) => x * (i + 1))).filter((x) => Math.abs(x) < bound), bound];
    const out = [];
    const push = (x) => { if (!out.some((y) => Math.abs(x - y) <= 1e-7 * Math.max(1e-3, Math.abs(x)))) out.push(x); };
    points.forEach((x, i) => {
      if (value(x) === 0) push(x);
      else if (i && value(points[i - 1]) * value(x) < 0) push(bisect(value, points[i - 1], x));
    });
    return out.sort((a, b) => a - b);
  }
  function bisect(f, a, b) {
    const s = Math.sign(f(a));
    for (let i = 0; i < 2100; i++) {
      const m = a / 2 + b / 2;
      if (m === a || m === b) return Math.abs(f(a)) < Math.abs(f(b)) ? a : b;
      const v = f(m);
      if (v === 0) return m;
      if (Math.sign(v) === s) a = m; else b = m;
    }
    return a / 2 + b / 2;
  }

  // ---- Перебор по сетке ----

  // Точки: равномерно вокруг нуля и всё реже к большим числам. unit — масштаб (в градусах 57).
  function grid({ from = -20, to = 20, step = 0.01, far = 1e9, near = 1e-9 } = {}) {
    const out = [];
    const shift = step * 0.38196601; // чтобы не попадать ровно в «круглые» корни
    for (let x = from + shift; x < to; x += step) out.push(x);
    if (far) for (let x = Math.max(Math.abs(from), Math.abs(to)); x < far; x *= 1.01) out.push(x, -x);
    if (near) for (let x = step; x > near; x /= x > 1e-9 ? 1.3 : 3) out.push(x, -x);
    return out.sort((a, b) => a - b);
  }

  // f(x) → число, undefined вне области определения. safe(x) → { v, e }: значение с погрешностью.
  // Возвращает [{ x, kind }]: cross — смена знака, touch — касание, edge — корень на краю области.
  function scan(f, points, safe, { limit = 400, tick = null } = {}) { // tick зовётся по ходу и может прервать перебор исключением
    const out = [];
    const ok = (v) => v !== undefined && Number.isFinite(v);
    const sure = (x) => { const r = safe(x); return !!r && Number.isFinite(r.v) && Math.abs(r.v) > 4 * r.e; };
    const push = (x, kind) => { if (out.length < limit) out.push({ x, kind }); };
    const cross = (a, fa, b, fb) => {
      if (!sure(a) || !sure(b)) return;
      const s = Math.sign(fa), top = Math.max(Math.abs(fa), Math.abs(fb));
      let lo = a, hi = b, vl = fa, vh = fb;
      for (let i = 0; i < 200; i++) {
        const m = lo / 2 + hi / 2;
        if (m === lo || m === hi) break;
        const v = f(m);
        if (!ok(v)) return;
        if (v === 0) { push(m, 'cross'); return; }
        if (Math.sign(v) === s) { lo = m; vl = v; } else { hi = m; vh = v; }
      }
      const best = Math.abs(vl) < Math.abs(vh) ? lo : hi, v = Math.min(Math.abs(vl), Math.abs(vh));
      if (v <= 1e-6 * top && Math.max(Math.abs(vl), Math.abs(vh)) <= 1e-3 * top) push(best, 'cross'); // иначе разрыв
    };
    // Подальше от настоящего корня функция много больше погрешности; у (⁵√x + x) − x при x ~ 10¹⁷ погрешность больше самой функции
    const stands = (x, width, e) => [-6, 6].every((k) => { const y = f(x + k * width); return !ok(y) || Math.abs(y) > 50 * e; });
    const touch = (a, b, c) => { // f одного знака в a, b и c: касание между ними или два близких корня
      const s = Math.sign(f(b)), g = (x) => { const v = f(x); return ok(v) ? s * v : Infinity; };
      const R = (Math.sqrt(5) - 1) / 2;
      let lo = a, hi = c, x1 = hi - R * (hi - lo), x2 = lo + R * (hi - lo), g1 = g(x1), g2 = g(x2);
      for (let i = 0; i < 90 && hi - lo > 1e-16 * Math.abs(b); i++) {
        if (Math.min(g1, g2) < 0 && sure(g1 <= g2 ? x1 : x2)) break;
        if (g1 <= g2) { hi = x2; x2 = x1; g2 = g1; x1 = hi - R * (hi - lo); g1 = g(x1); } else { lo = x1; x1 = x2; g1 = g2; x2 = lo + R * (hi - lo); g2 = g(x2); }
      }
      const x = g1 <= g2 ? x1 : x2, v = Math.min(g1, g2), r = safe(x);
      if (v < 0 && sure(x)) { // |ln x|^(2/3) = 0,01: оба корня уместились в один шаг сетки
        cross(a, f(a), x, f(x));
        cross(x, f(x), c, f(c));
        return;
      }
      if (r && Number.isFinite(r.v) && Math.abs(v) <= Math.max(4 * r.e, 1e-13 * Math.min(g(a), g(c))) && sure(a) && sure(c) && stands(x, c - a, r.e)) push(x, 'touch');
    };
    const edge = (inside, outside) => { // край области определения
      let a = inside, b = outside;
      for (let i = 0; i < 200; i++) { const m = a / 2 + b / 2; if (m === a || m === b) break; if (ok(f(m))) a = m; else b = m; }
      const start = f(inside), h = inside - a;
      for (const x of [a, b]) { const v = f(x); if (ok(v) && Math.abs(v) <= 1e-7 * Math.max(1e-6, Math.abs(start))) { push(x, 'edge'); return; } }
      let p = inside, vp = start; // сгущаем точки к краю
      for (let q = 0.5; q > 1e-13; q /= 2) {
        const x = a + h * q, v = f(x);
        if (x === p || !ok(v)) break;
        if (v === 0) push(x, 'cross'); else if (vp * v < 0) cross(...(p < x ? [p, vp, x, v] : [x, v, p, vp]));
        p = x; vp = v;
      }
    };
    // Около корня функция тонет в округлении: ln(x + 1) − x при |x| < 10⁻⁷. Такой участок — корень, только если с обеих
    // сторон недалеко функция достоверно не ноль. У |x| = x + 2 при x > 10¹⁶ участок тянется до конца сетки.
    let done = -1; // до какой точки участок уже разобран
    const blur = (i) => {
      if (i <= done) return;
      let l = i, r = i;
      while (l >= 0 && i - l < 400 && !sure(points[l])) l--;
      while (r < points.length && r - i < 400 && !sure(points[r])) r++;
      done = r;
      if (l < 0 || i - l >= 400 || r >= points.length || r - i >= 400) return;
      const a = points[l], b = points[r];
      if (b - a > 0.05 * Math.max(1, Math.abs(a))) return;
      if (f(a) * f(b) < 0) {
        const x = bisect(f, a, b), v = f(x);
        if (ok(v) && Math.abs(v) <= 1e-3 * Math.max(Math.abs(f(a)), Math.abs(f(b)))) push(x, 'touch');
        return;
      }
      const x = points[l + 1] / 2 + points[r - 1] / 2, v = safe(x);
      if (v && Math.abs(v.v) <= 4 * v.e && stands(x, b - a, v.e)) push(x, 'touch');
    };
    let v0, v1 = f(points[0]);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], v2 = f(b);
      if (tick && i % 256 === 0) tick();
      if (ok(v1) && ok(v2)) {
        if (v2 === 0) { if (v1 !== 0) blur(i); } else if (v1 * v2 < 0) { if (sure(a) && sure(b)) cross(a, v1, b, v2); else blur(sure(a) ? i : i - 1); }
        else if (i > 1 && ok(v0) && Math.abs(v1) < Math.abs(v0) && Math.abs(v1) <= Math.abs(v2) && v0 * v1 > 0 && v1 * v2 > 0) { if (sure(a)) touch(points[i - 2], a, b); else blur(i - 1); }
      } else if (ok(v1) !== ok(v2)) edge(ok(v1) ? a : b, ok(v1) ? b : a);
      v0 = v1; v1 = v2;
    }
    return out;
  }

  Calc.engine.roots = { primitive, squareFree, real, factor, complex, numeric, bisect, grid, scan, isRoot, divide };
})();
