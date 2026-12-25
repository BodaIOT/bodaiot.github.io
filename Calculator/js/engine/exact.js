'use strict';
// Точная алгебра на BigInt: дроби, корни, многочлены и рациональные выражения. nerdamer не использует.
//
// Значение V это дробь { n, d } из двух многочленов, всегда сокращённая и приведённая к одному виду:
//   - многочлен (Map: ключ одночлена → { c, m }): c — дробь { p, q }, m — множители [{ g, e }], e — тоже дробь;
//   - g — образующая (см. gen): простое число под корнем, буква, π, e, sin(…), степень с буквами и т. п.;
//   - √8 хранится как 2·2^(1/2), 4^x как (2^x)^2, поэтому равные числа с корнями совпадают буквально;
//   - корней в знаменателе нет, если это число: 1/(√3 − √2) сразу становится √3 + √2.
// Равенство: X.key(a) === X.key(b). Разные ключи равенства не исключают (вложенные корни, ln от суммы).
//
// Сокращение может расширить область определения ((x²−1)/(x−1) → x+1), но никогда её не сужает,
// и √(x²) это |x|, а не x.
//
// Исключения: Undefined — выражение не определено (1/0, √(−4)); TooBig — превышен предел размера;
// Unsure — не удалось установить знак числа или решить, определено ли оно.
(function () {
  const A = Calc.core.ast;
  class Undefined extends Error {}
  class TooBig extends Error {}
  class Unsure extends Error {}

  const MAX_BITS = 40000; // около 12 тысяч цифр; у более длинных медленно сокращаются дроби
  const MAX_WORK = 400000; // умножений одночленов на одну задачу
  const MAX_TERMS = 28; // столько слагаемых можно получить раскрытием степени суммы
  const MAX_GCD_TERMS = 60; // больше не сокращаем
  let work = 0;
  const spend = (n) => { work += n; if (work > MAX_WORK) throw new TooBig('объём вычислений'); };

  // Настройки текущего расчёта. unit — основание, через которое записаны логарифмы ('e' или целое число).
  // decimalArgs — писать дроби под функциями десятичными: arcsin(0,3), если так было во вводе.
  const DEFAULTS = { angle: 'rad', complex: false, unit: 'e', decimalArgs: false };
  const context = { ...DEFAULTS };

  // ---- Целые и дроби ----

  const bigAbs = (a) => (a < 0n ? -a : a);
  const gcd = (a, b) => { a = bigAbs(a); b = bigAbs(b); while (b) [a, b] = [b, a % b]; return a; };
  const lcm = (a, b) => (a / gcd(a, b)) * b;
  const bits = (n) => bigAbs(n).toString(16).length * 4;
  function Q(p, q = 1n) {
    if (q === 0n) throw new Undefined('деление на ноль');
    if (q < 0n) { p = -p; q = -q; }
    if (q === 1n) return { p, q };
    const g = gcd(p, q);
    return g === 1n ? { p, q } : { p: p / g, q: q / g };
  }
  const Q0 = Q(0n), Q1 = Q(1n), HALF = Q(1n, 2n);
  const qadd = (a, b) => (a.q === b.q ? Q(a.p + b.p, a.q) : Q(a.p * b.q + b.p * a.q, a.q * b.q));
  const qneg = (a) => ({ p: -a.p, q: a.q });
  const qsub = (a, b) => qadd(a, qneg(b));
  const qmul = (a, b) => Q(a.p * b.p, a.q * b.q);
  const qdiv = (a, b) => Q(a.p * b.q, a.q * b.p);
  const qcmp = (a, b) => { const d = a.p * b.q - b.p * a.q; return d < 0n ? -1 : d > 0n ? 1 : 0; };
  const qeq = (a, b) => a.p === b.p && a.q === b.q;
  const qfloor = (a) => { const r = a.p / a.q; return a.p % a.q < 0n ? r - 1n : r; };
  const isOdd = (n) => n % 2n !== 0n;

  function isqrt(n) {
    if (n < 2n) return n;
    let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
    for (;;) { const y = (x + n / x) >> 1n; if (y >= x) return x; x = y; }
  }

  // Разложение |n| > 0: [[множитель, показатель], …]. Большой остаток без малых делителей считается простым.
  const TRIAL = 100000n;
  function factorInt(n) {
    n = bigAbs(n);
    const out = [];
    const take = (p) => { let k = 0n; while (n % p === 0n) { n /= p; k++; } if (k) out.push([p, k]); };
    if (n < 2n ** 53n) { // быстрый путь на обычных числах
      let m = Number(n);
      for (let p = 2; p * p <= m && p <= 1000000; p += p === 2 ? 1 : 2) {
        let k = 0n;
        while (m % p === 0) { m /= p; k++; }
        if (k) out.push([BigInt(p), k]);
      }
      if (m > 1) out.push([BigInt(m), 1n]);
      return out;
    }
    const limit = bits(n) > 4000 ? 2000n : TRIAL;
    take(2n);
    for (let p = 3n; p <= limit && p * p <= n; p += 2n) if (n % p === 0n) take(p);
    if (n > 1n) { const r = isqrt(n); out.push(r * r === n ? [r, 2n] : [n, 1n]); }
    return out;
  }

  // ---- Образующие ----
  // kind: p — простое число (−1 в комплексном режиме), c — π, e, s — буква, f — функция name(args),
  //       w — степень base^exp с буквенным или иррациональным показателем, r — основание корня (многочлен),
  //       a — модуль многочлена, u — сумма в большой степени, которую не раскрываем.
  // free: содержит ли буквы.

  const registry = new Map();
  let resets = [];
  function gen(kind, tag, data, free) {
    const k = kind + ':' + tag;
    let g = registry.get(k);
    if (!g) {
      const long = k.length > 24;
      g = { kind, id: long ? kind + '#' + registry.size : k, free, ...data };
      registry.set(k, g);
    }
    return g;
  }
  const prime = (p) => gen('p', String(p), { p }, false);
  const constGen = (name) => gen('c', name, { name }, false);
  const symGen = (a) => gen('s', A.key(a), { node: a }, true);
  const fnGen = (name, ...args) => gen('f', name + '(' + args.map(key).join(',') + ')', { name, args }, args.some(isFree));
  const powGen = (base, exp) => gen('w', key(base) + '^' + key(exp), { base, exp }, isFree(base) || isFree(exp));
  const polyGen = (kind, base) => gen(kind, pkey(base), { base }, pfree(base));

  const refresh = () => { work = 0; }; // новый запас работы для следующего шага той же задачи
  // hold(f): пока f работает, вложенные задачи (begin) не очищают таблицу образующих, и прежние значения остаются годными
  let held = 0;
  function hold(f) {
    const before = { ...context };
    held++;
    try { return f(); } finally { held--; Object.assign(context, before); }
  }
  function begin(options = {}) {
    work = 0;
    Object.assign(context, DEFAULTS, options);
    if (registry.size > 20000 && !held) { registry.clear(); resets.forEach((f) => f()); }
  }

  // ---- Многочлены ----

  const mkey = (m) => m.map(({ g, e }) => g.id + '^' + e.p + '/' + e.q).join(' ');
  const pkey = (P) => [...P.entries()].map(([k, t]) => t.c.p + '/' + t.c.q + '*' + k).sort().join('+');
  const pfree = (P) => [...P.values()].some((t) => t.m.some(({ g }) => g.free));
  const key = (v) => (v.k ??= pkey(v.n) + '|' + pkey(v.d));
  const isFree = (v) => pfree(v.n) || pfree(v.d);

  function put(P, c, m) {
    if (c.p === 0n) return;
    if (bits(c.p) > MAX_BITS || bits(c.q) > MAX_BITS) throw new TooBig('длина числа');
    const k = mkey(m), old = P.get(k);
    const s = old ? qadd(old.c, c) : c;
    if (s.p === 0n) P.delete(k); else P.set(k, { c: s, m });
  }
  function qpowInt(b, k) { // b^k для дроби
    if (k < 0n) { if (b.p === 0n) throw new Undefined('0 в отрицательной степени'); return qpowInt(Q(b.q, b.p), -k); }
    if (bigAbs(b.p) > 1n || b.q > 1n) if (k > MAX_BITS || BigInt(Math.max(bits(b.p), bits(b.q)) - 3) * k > MAX_BITS) throw new TooBig('степень');
    if (b.q === 1n && bigAbs(b.p) <= 1n) return b.p === -1n && !isOdd(k) ? Q1 : k === 0n ? Q1 : b;
    return { p: b.p ** k, q: b.q ** k };
  }

  // Добавляет одночлен, приводя показатели: 2^(3/2) → 2·√2, (√(x+1))² → x+1, |x|² → x².
  function putReduced(P, c, m) {
    let extra = null;
    let out = m;
    for (const f of m) {
      const { g, e } = f;
      let rest = e;
      if (e.p === 0n) rest = null;
      else if (g.kind === 'p') {
        const k = qfloor(e);
        if (k !== 0n) { c = qmul(c, qpowInt(Q(g.p), k)); rest = qsub(e, Q(k)); }
      } else if ((g.kind === 'r' && e.p >= e.q) || (g.kind === 'a' && e.p >= 2n * e.q)) {
        let k = qfloor(e);
        if (g.kind === 'a' && isOdd(k)) k--;
        const b = polyPow(g.base, k);
        extra = extra ? pmul(extra, b) : b;
        rest = qsub(e, Q(k));
      }
      if (rest === e) continue;
      if (out === m) out = m.slice();
      const i = out.findIndex((x) => x.g === g);
      if (!rest || rest.p === 0n) out.splice(i, 1); else out[i] = { g, e: rest };
    }
    if (!extra) put(P, c, out);
    else for (const t of extra.values()) { spend(1); putReduced(P, qmul(c, t.c), mmul(out, t.m)); }
  }
  function mmul(a, b) {
    if (!a.length) return b;
    if (!b.length) return a;
    const out = [];
    let i = 0, j = 0;
    while (i < a.length || j < b.length) {
      if (j >= b.length || (i < a.length && a[i].g.id < b[j].g.id)) out.push(a[i++]);
      else if (i >= a.length || b[j].g.id < a[i].g.id) out.push(b[j++]);
      else { const e = qadd(a[i].e, b[j].e); if (e.p) out.push({ g: a[i].g, e }); i++; j++; }
    }
    return out;
  }
  const poly = (c, m = []) => { const P = new Map(); putReduced(P, c, m); return P; };
  const genPoly = (g, e = Q1) => poly(Q1, [{ g, e }]);
  function padd(a, b, k = Q1) {
    const P = new Map(a);
    for (const t of b.values()) put(P, k === Q1 ? t.c : qmul(t.c, k), t.m);
    return P;
  }
  function pmul(a, b) {
    const P = new Map();
    spend(a.size * b.size);
    for (const s of a.values()) for (const t of b.values()) putReduced(P, qmul(s.c, t.c), mmul(s.m, t.m));
    return P;
  }
  const pscale = (a, k, m = []) => { const P = new Map(); for (const t of a.values()) putReduced(P, qmul(t.c, k), mmul(t.m, m)); return P; };
  const pconst = (P) => (P.size === 0 ? Q0 : P.size === 1 && P.has('') ? P.get('').c : null); // дробь или null
  const isNumeric = (P) => [...P.values()].every((t) => t.m.every(({ g }) => g.kind === 'p')); // только корни из чисел
  const ONE = poly(Q1);

  function expansion(P, k) { // число слагаемых в P^k
    let r = 1;
    for (let i = 1; i < P.size; i++) r = (r * (Number(k) + i)) / i;
    return r;
  }
  function polyPow(P, k) {
    if (k === 0n) return ONE;
    if (P.size === 1) {
      const [t] = P.values();
      return poly(qpowInt(t.c, k), t.m.map(({ g, e }) => ({ g, e: qmul(e, Q(k)) })));
    }
    if (!isNumeric(P) && expansion(P, k) > MAX_TERMS) return genPoly(polyGen('u', P), Q(k));
    if (k > 5000n) throw new TooBig('степень');
    let r = ONE;
    for (let b = P; ;) { if (isOdd(k)) r = pmul(r, b); k /= 2n; if (!k) return r; b = pmul(b, b); }
  }

  // Общий множитель слагаемых: положительная дробь и одночлен (наименьшие показатели).
  function content(P) {
    let p = 0n, q = 1n, m = null;
    for (const t of P.values()) {
      p = gcd(p, t.c.p); q = lcm(q, t.c.q);
      if (!m) m = t.m;
      else m = m.flatMap((f) => { const o = t.m.find((x) => x.g === f.g); return o ? [{ g: f.g, e: qcmp(o.e, f.e) < 0 ? o.e : f.e }] : []; });
    }
    return { c: Q(p || 1n, q), m: m || [] };
  }
  const minv = (m) => m.map(({ g, e }) => ({ g, e: qneg(e) }));

  // ---- Порядок слагаемых для показа; по нему же выбирается знак знаменателя ----

  const NAMES = [...A.TRIG, ...A.ARC, ...A.HYP, ...A.ARH];
  const genName = (g) => (g.kind === 's' ? g.node.name + (g.node.sub || '') : g.kind === 'f' ? (NAMES.includes(g.name) ? String(NAMES.indexOf(g.name)).padStart(2, '0') : g.name) + g.id : g.id);
  // Старшинство вида: буквы, степени, функции от букв, π и ln 2, корни из чисел.
  const order = (g) => (g.kind === 's' ? 0 : g.free ? (g.kind === 'w' ? 1 : 2) : g.kind === 'p' ? 4 : 3);
  function profile(t) {
    if (t.profile) return t.profile;
    const r = { degree: 0, vars: [], best: 9, rest: [] };
    for (const { g, e } of t.m) {
      const x = Number(e.p) / Number(e.q), o = order(g);
      if (o === 0) { r.degree += x; r.vars.push([genName(g), x]); } else r.rest.push([o, genName(g), x, g]);
      r.best = Math.min(r.best, o);
    }
    r.vars.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    r.rest.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
    r.radicand = t.m.reduce((s, { g, e }) => (g.kind === 'p' ? s * Number(g.p) ** (Number(e.p) / Number(e.q)) : s), 1);
    return (t.profile = r);
  }
  function cmpTerm(s, t) {
    const a = profile(s), b = profile(t);
    if (a.degree !== b.degree) return b.degree - a.degree;
    for (let i = 0; i < Math.max(a.vars.length, b.vars.length); i++) {
      if (!a.vars[i]) return 1;
      if (!b.vars[i]) return -1;
      if (a.vars[i][0] !== b.vars[i][0]) return a.vars[i][0] < b.vars[i][0] ? -1 : 1;
      if (a.vars[i][1] !== b.vars[i][1]) return b.vars[i][1] - a.vars[i][1];
    }
    const ra = a.rest.filter((x) => x[0] < 4), rb = b.rest.filter((x) => x[0] < 4);
    if (!ra.length !== !rb.length) return ra.length ? -1 : 1;
    for (let i = 0; i < Math.max(ra.length, rb.length); i++) {
      if (!ra[i]) return 1;
      if (!rb[i]) return -1;
      if (ra[i][0] !== rb[i][0]) return ra[i][0] - rb[i][0];
      if (ra[i][1] !== rb[i][1]) return ra[i][1] < rb[i][1] ? -1 : 1;
      if (ra[i][2] !== rb[i][2]) return rb[i][2] - ra[i][2];
    }
    if ((a.radicand === 1) !== (b.radicand === 1)) return a.radicand === 1 ? -1 : 1; // 2 + √3
    return b.radicand - a.radicand; // √3 + √2
  }
  const sorted = (P) => [...P.values()].sort(cmpTerm);
  const leadSign = (P) => (sorted(P)[0].c.p < 0n ? -1n : 1n);

  // ---- Наибольший общий делитель: многочлены от нескольких букв с целыми коэффициентами ----
  // Плотная рекурсивная запись: уровень 0 — BigInt, уровень L — массив коэффициентов уровня L−1 по степеням буквы L.

  class Hard extends Error {}
  let hard = 0;
  const step = (n = 1) => { hard += n; if (hard > 60000) throw new Hard(); };
  const zeroR = (a, L) => (L === 0 ? a === 0n : a.length === 0);
  const trim = (a, L) => { while (a.length && zeroR(a[a.length - 1], L - 1)) a.pop(); return a; };
  const oneR = (L) => (L === 0 ? 1n : [oneR(L - 1)]);
  const zeroOf = (L) => (L === 0 ? 0n : []);
  function subR(a, b, L) {
    if (L === 0) return a - b;
    return trim(Array.from({ length: Math.max(a.length, b.length) }, (_, i) => subR(a[i] ?? zeroOf(L - 1), b[i] ?? zeroOf(L - 1), L - 1)), L);
  }
  function mulR(a, b, L) {
    step();
    if (L === 0) { if (a > 1n << 4000n) throw new Hard(); return a * b; }
    if (!a.length || !b.length) return [];
    const r = Array.from({ length: a.length + b.length - 1 }, () => zeroOf(L - 1));
    const minus = zeroOf(L - 1);
    a.forEach((x, i) => { if (!zeroR(x, L - 1)) b.forEach((y, j) => { r[i + j] = subR(r[i + j], subR(minus, mulR(x, y, L - 1), L - 1), L - 1); }); });
    return trim(r, L);
  }
  function divR(a, b, L) { // точное деление или null
    step();
    if (L === 0) return b !== 0n && a % b === 0n ? a / b : null;
    if (!a.length) return [];
    const q = [];
    let r = a;
    while (r.length) {
      const k = r.length - b.length;
      if (k < 0) return null;
      const c = divR(r[r.length - 1], b[b.length - 1], L - 1);
      if (c === null) return null;
      const shifted = Array.from({ length: k }, () => zeroOf(L - 1)).concat(b.map((x) => mulR(x, c, L - 1)));
      while (q.length <= k) q.push(zeroOf(L - 1));
      q[k] = c;
      r = subR(r, shifted, L);
    }
    return trim(q, L);
  }
  const contentR = (a, L) => a.reduce((g, c) => gcdR(g, c, L - 1), zeroOf(L - 1));
  const scaleR = (a, c, L) => a.map((x) => mulR(x, c, L - 1));
  const divideR = (a, c, L) => a.map((x) => divR(x, c, L - 1));
  function gcdR(a, b, L) {
    step();
    if (L === 0) return gcd(a, b);
    if (!a.length) return b;
    if (!b.length) return a;
    const ca = contentR(a, L), cb = contentR(b, L), g = gcdR(ca, cb, L - 1);
    a = divideR(a, ca, L); b = divideR(b, cb, L);
    if (a.length < b.length) [a, b] = [b, a];
    while (b.length) {
      if (b.length === 1) { a = oneR(L); break; }
      let r = a;
      while (r.length >= b.length) { // псевдоостаток
        const k = r.length - b.length, lead = r[r.length - 1];
        const shifted = Array.from({ length: k }, () => zeroOf(L - 1)).concat(scaleR(b, lead, L));
        r = subR(scaleR(r, b[b.length - 1], L), shifted, L);
      }
      a = b;
      b = r.length ? divideR(r, contentR(r, L), L) : r;
    }
    return scaleR(a, g, L);
  }

  // Перевод многочленов в общую плотную запись: каждой образующей буква t = g^(1/L), корни из чисел тоже буквы.
  function toDense(list) {
    const info = new Map();
    for (const P of list) for (const t of P.values()) for (const { g, e } of t.m) info.set(g, lcm(info.get(g) || 1n, e.q));
    const gens = [...info.keys()];
    const L = gens.length;
    if (L > 6) throw new Hard();
    let size = 1;
    for (const g of gens) {
      let top = 0;
      for (const P of list) for (const t of P.values()) { const f = t.m.find((x) => x.g === g); if (f) top = Math.max(top, Number(f.e.p * (info.get(g) / f.e.q))); }
      size *= top + 1;
    }
    if (size > 3000) throw new Hard();
    const dense = list.map((P) => {
      const den = [...P.values()].reduce((q, t) => lcm(q, t.c.q), 1n);
      const root = zeroOf(L);
      let value = root;
      for (const t of P.values()) {
        const at = gens.map((g) => { const f = t.m.find((x) => x.g === g); return f ? Number(f.e.p * (info.get(g) / f.e.q)) : 0; });
        const c = t.c.p * (den / t.c.q);
        if (L === 0) { value = c; continue; }
        let a = value;
        for (let l = L; l >= 1; l--) {
          const i = at[l - 1];
          while (a.length <= i) a.push(zeroOf(l - 1));
          if (l === 1) a[i] += c; else a = a[i];
        }
      }
      return value;
    });
    const back = (a) => {
      const P = new Map();
      (function walk(x, l, m) {
        if (l === 0) { if (x !== 0n) putReduced(P, Q(x), m); return; }
        x.forEach((y, i) => walk(y, l - 1, i ? mmul(m, [{ g: gens[l - 1], e: Q(BigInt(i), info.get(gens[l - 1])) }]) : m));
      })(a, L, []);
      return P;
    };
    return { dense, back, L };
  }

  // Делит n и d на их наибольший общий делитель. При слишком большой задаче возвращает их как есть.
  function reduceFraction(n, d) {
    if (n.size > MAX_GCD_TERMS || d.size > MAX_GCD_TERMS) return [n, d];
    const gens = new Set();
    for (const P of [n, d]) for (const t of P.values()) for (const f of t.m) gens.add(f.g);
    const free = [...gens].filter((g) => g.kind !== 'p');
    hard = 0;
    try {
      if (free.length === 1 && gens.size > 1) return reduceOverRoots(n, d, free[0]);
      const { dense: [a, b], back, L } = toDense([n, d]);
      const g = gcdR(a, b, L);
      const ratio = (P, D) => { // множитель, потерянный при переходе к целым коэффициентам
        const q = back(divR(D, g, L));
        return pscale(q, Q(1n, [...P.values()].reduce((s, t) => lcm(s, t.c.q), 1n)));
      };
      return [ratio(n, a), ratio(d, b)];
    } catch (e) {
      if (e instanceof Hard) return [n, d];
      throw e;
    }
  }

  // Одна буква, а в коэффициентах корни: алгоритм Евклида над полем чисел с корнями.
  function reduceOverRoots(n, d, g) {
    const L = [n, d].reduce((l, P) => [...P.values()].reduce((s, t) => { const f = t.m.find((x) => x.g === g); return f ? lcm(s, f.e.q) : s; }, l), 1n);
    const dense = (P) => {
      const r = [];
      for (const t of P.values()) {
        const f = t.m.find((x) => x.g === g), i = f ? Number(f.e.p * (L / f.e.q)) : 0;
        if (i > 60) throw new Hard();
        while (r.length <= i) r.push(new Map());
        put(r[i], t.c, t.m.filter((x) => x.g !== g));
      }
      return r;
    };
    const divide = (a, b) => {
      const inv = inverseNumeric(b[b.length - 1]);
      if (!inv) throw new Hard();
      const q = [];
      const r = a.slice();
      while (r.length >= b.length) {
        const k = r.length - b.length, c = pmul(r[r.length - 1], inv);
        while (q.length <= k) q.push(new Map());
        q[k] = c;
        b.forEach((x, i) => { r[i + k] = padd(r[i + k], pmul(x, c), Q(-1n)); });
        while (r.length && r[r.length - 1].size === 0) r.pop();
      }
      return [q, r];
    };
    const back = (a) => a.reduce((P, c, i) => padd(P, i ? pscale(c, Q1, [{ g, e: Q(BigInt(i), L) }]) : c), new Map());
    const [a, b] = [dense(n), dense(d)];
    let [u, v] = [a, b];
    while (v.length) [u, v] = [v, divide(u, v)[1]];
    return u.length <= 1 ? [n, d] : [back(divide(a, u)[0]), back(divide(b, u)[0])];
  }

  // 1/P, где P — сумма корней из чисел: решаем P·X = 1 в базисе из произведений этих корней.
  const MAX_BASIS = 16; // больше — ответ длиннее задачи, корни остаются в знаменателе
  function inverseNumeric(P) {
    if (P.size === 0) throw new Undefined('деление на ноль');
    if (P.size === 1) { const [t] = P.values(); return poly(Q(t.c.q, t.c.p), minv(t.m)); }
    const basis = [[]];
    const index = new Map([['', 0]]);
    for (let i = 0; i < basis.length; i++) {
      for (const t of P.values()) {
        const m = [...poly(Q1, mmul(basis[i], t.m)).values()][0].m;
        if (!index.has(mkey(m))) { index.set(mkey(m), basis.length); basis.push(m); }
      }
      if (basis.length > MAX_BASIS) return null;
    }
    const size = basis.length;
    const rows = basis.map(() => Array(size + 1).fill(Q0));
    basis.forEach((m, j) => { for (const t of pscale(P, Q1, m).values()) rows[index.get(mkey(t.m))][j] = t.c; });
    rows[0][size] = Q1;
    for (let j = 0; j < size; j++) {
      const at = rows.findIndex((r, i) => i >= j && r[j].p !== 0n);
      if (at < 0) throw new Undefined('деление на ноль');
      [rows[j], rows[at]] = [rows[at], rows[j]];
      const lead = rows[j][j];
      rows[j] = rows[j].map((x) => qdiv(x, lead));
      rows.forEach((r, i) => {
        if (i === j || r[j].p === 0n) return;
        spend(size);
        const k = r[j];
        rows[i] = r.map((x, c) => (rows[j][c].p === 0n ? x : qsub(x, qmul(k, rows[j][c]))));
      });
    }
    const X = new Map();
    basis.forEach((m, j) => put(X, rows[j][size], m));
    return X;
  }

  // ---- Значения ----

  function make(n, d = ONE) {
    if (d.size === 0) throw new Undefined('деление на ноль');
    if (n.size === 0) return { n, d: ONE };
    for (let round = 0; round < 3; round++) {
      // общий одночлен
      const cn = content(n), cd = content(d);
      const common = cn.m.flatMap((f) => { const o = cd.m.find((x) => x.g === f.g); return o ? [{ g: f.g, e: qcmp(o.e, f.e) < 0 ? o.e : f.e }] : []; });
      if (common.length) { n = pscale(n, Q1, minv(common)); d = pscale(d, Q1, minv(common)); }
      if (d.size > 1 && isNumeric(d)) {
        const inv = inverseNumeric(d);
        if (inv) { n = pmul(n, inv); d = ONE; }
      }
      if (d.size > 1 && (n.size > 1 || !pconst(n))) [n, d] = reduceFraction(n, d);
      // корень в знаменателе: 1/√x → √x/x
      const roots = content(d).m.filter(({ g, e }) => e.q !== 1n && g.kind !== 'w').map(({ g, e }) => ({ g, e: qsub(Q(qfloor(e) + 1n), e) }));
      if (!roots.length) break;
      n = pscale(n, Q1, roots); d = pscale(d, Q1, roots);
    }
    const cn = content(n).c, cd = content(d).c, c = qdiv(cn, cd);
    const s = leadSign(d);
    n = pscale(n, qdiv(Q(c.p * s), cn));
    d = pscale(d, qdiv(Q(c.q * s), cd));
    return { n, d: d.size === 1 && pconst(d)?.p === 1n && pconst(d).q === 1n ? ONE : d };
  }
  const rat = (q) => ({ n: poly(Q(q.p)), d: q.q === 1n ? ONE : poly(Q(q.q)) });
  const int = (k) => rat(Q(BigInt(k)));
  const ZERO = int(0), UNIT = int(1);
  const fromPoly = (P) => make(P);
  const isZero = (v) => v.n.size === 0;
  const isOne = (v) => { const q = ratOf(v); return !!q && q.p === 1n && q.q === 1n; };
  function ratOf(v) { // дробь или null
    const n = pconst(v.n), d = pconst(v.d);
    return n && d ? qdiv(n, d) : null;
  }
  const same = (a, b) => key(a) === key(b);
  const add = (a, b) => (isZero(a) ? b : isZero(b) ? a : pkey(a.d) === pkey(b.d) ? make(padd(a.n, b.n), a.d) : make(padd(pmul(a.n, b.d), pmul(b.n, a.d)), pmul(a.d, b.d)));
  const neg = (a) => ({ n: pscale(a.n, Q(-1n)), d: a.d });
  const sub = (a, b) => add(a, neg(b));
  const mul = (a, b) => (isZero(a) || isZero(b) ? ZERO : a.d === ONE && b.d === ONE ? make(pmul(a.n, b.n)) : make(pmul(a.n, b.n), pmul(a.d, b.d)));
  const inverse = (a) => { if (isZero(a)) throw new Undefined('деление на ноль'); return make(a.d, a.n); };
  const div = (a, b) => mul(a, inverse(b));
  const scale = (a, q) => mul(a, rat(q));
  // g^e при любом рациональном e
  const genPow = (g, e = Q1) => (e.p >= 0n ? make(genPoly(g, e)) : make(ONE, genPoly(g, qneg(e))));

  function powInt(v, k) {
    if (k === 0n) { if (isZero(v)) throw new Undefined('0 в нулевой степени'); return UNIT; }
    if (k < 0n) return powInt(inverse(v), -k);
    const wide = (P) => P.size > 1 && !isNumeric(P) && expansion(P, k) > MAX_TERMS;
    const power = (P) => {
      if (!wide(P)) return polyPow(P, k);
      const { c, m } = content(P);
      const s = leadSign(P);
      const base = pscale(P, qdiv(Q(s), c), minv(m));
      return pmul(polyPow(poly(qmul(c, Q(s)), m), k), genPoly(polyGen('u', base), Q(k)));
    };
    return make(power(v.n), power(v.d));
  }

  // ---- Знаки ----

  // Знак числа: 1, −1, 0; Unsure, если не хватает точности. Для выражений с буквами undefined.
  // Число, у которого double теряет все цифры: 10⁷ − √(10¹⁴ + 1). Считаем на целых с большим запасом разрядов.
  // Возвращает double или null: есть буквы, тригонометрия, иррациональный показатель либо значение неотличимо от нуля.
  function precise(v) {
    if (isFree(v)) return null;
    const need = [v.n, v.d].flatMap((P) => [...P.values()]).reduce((s, t) => Math.max(s, bits(t.c.p), bits(t.c.q)), 0);
    if (need > 3000) return null;
    const B = BigInt(300 + 2 * need), one = 1n << B, mult = (a, b) => (a * b) >> B, constants = new Map();
    const lost = () => { throw new Unsure('точность'); };
    const root = (x, n) => { // ⁿ√x для неотрицательного фиксированного x
      const y = x << (B * (n - 1n));
      if (!y) return 0n;
      let r = 1n << (BigInt(bits(y)) / n + 1n);
      for (;;) { const t = ((n - 1n) * r + y / r ** (n - 1n)) / n; if (t >= r) return r; r = t; }
    };
    const series = (x) => { // artanh x = x + x³/3 + …
      let sum = 0n, t = x;
      const q = mult(x, x);
      for (let k = 1n; t; k += 2n) { sum += t / k; t = mult(t, q); }
      return sum;
    };
    const memo = (name, f) => { if (!constants.has(name)) constants.set(name, f()); return constants.get(name); };
    const ln2 = () => memo('ln2', () => 2n * series(one / 3n));
    const ln = (x) => {
      if (x <= 0n) lost();
      const k = BigInt(x.toString(2).length - 1) - B, m = k >= 0n ? x >> k : x << -k;
      return 2n * series(((m - one) << B) / (m + one)) + k * ln2();
    };
    const arctan = (n) => { let sum = 0n, t = one / n; for (let k = 1n, s = 1n; t; k += 2n, s = -s) { sum += (s * t) / k; t /= n * n; } return sum; };
    const constant = (name) => memo(name, () => {
      if (name === 'pi') return 16n * arctan(5n) - 4n * arctan(239n); // формула Мэчина
      let sum = 0n;
      for (let t = one, k = 1n; t; t /= k, k++) sum += t;
      return sum;
    });
    const value = (g) => {
      switch (g.kind) {
        case 'p': return g.p < 0n ? lost() : g.p << B;
        case 'c': return ['pi', 'e'].includes(g.name) ? constant(g.name) : lost();
        case 'r': return total(g.base);
        case 'a': { const x = total(g.base); return x < 0n ? -x : x; }
        case 'f': return g.name === 'log' ? (ln(whole(g.args[0])) << B) / (context.unit === 'e' ? one : ln(BigInt(context.unit) << B)) : lost();
        default: return lost();
      }
    };
    const total = (P) => [...P.values()].reduce((s, t) => {
      let x = (t.c.p << B) / t.c.q;
      for (const { g, e } of t.m) {
        if (e.p < 0n || e.p > 200n || e.q > 40n) lost();
        const base = value(g), minus = base < 0n;
        if (minus && !isOdd(e.q)) lost();
        let y = one;
        const r = e.q === 1n ? base : root(minus ? -base : base, e.q) * (minus ? -1n : 1n);
        for (let k = 0n; k < e.p; k++) y = mult(y, r);
        x = mult(x, y);
      }
      return s + x;
    }, 0n);
    const whole = (u) => { const d = total(u.d); return Math.min(bits(d), 1e9) < 80 ? lost() : (total(u.n) << B) / d; };
    try {
      const x = whole(v);
      if (bits(x) < 90) return null;
      const down = BigInt(Math.max(0, bits(x) - 64));
      return Number(x >> down) * 2 ** Number(down - B);
    } catch (e) { if (e instanceof Unsure) return null; throw e; }
  }

  function sign(v) {
    if (isZero(v)) return 0;
    const q = ratOf(v);
    if (q) return q.p < 0n ? -1 : 1;
    if (isFree(v)) return undefined;
    const r = Calc.core.numeric.estimate(Calc.engine.forms.toAst(v), {}, { angle: context.angle });
    if (r && Math.abs(r.v) > 4 * r.e) return Math.sign(r.v);
    const p = precise(v);
    if (p) return Math.sign(p);
    const s = Calc.core.precise(Calc.engine.forms.toAst(v), {}, { angle: context.angle, far: true }); // e^(π√163) − 262537412640768744
    if (s && s.e < Math.abs(s.v)) return Math.sign(s.v);
    const n = termsSign(v.n), d = termsSign(v.d); // e^800 в double не помещается, но положительно
    if (!n || !d) throw new Unsure('знак числа');
    return n * d;
  }
  function termsSign(P) { // все слагаемые одного знака
    const signs = [...P.values()].map((t) => (t.m.every(({ g, e }) => evenPower(e) || genNonneg(g)) ? (t.c.p < 0n ? -1 : 1) : 0));
    return signs.every((s) => s === signs[0]) ? signs[0] : 0;
  }
  const polySign = (P) => sign({ n: P, d: ONE });

  const POSITIVE_FN = ['cosh', 'sech', 'arccos', 'arccot', 'arcsec', 'arcosh', 'arsech', 'fact'];
  function genNonneg(g) {
    switch (g.kind) {
      case 'p': return g.p > 0n;
      case 'c': case 'a': return true;
      case 's': return false;
      case 'w': return valueNonneg(g.base);
      case 'f': return POSITIVE_FN.includes(g.name) || (!g.free && polySign(genPoly(g)) > 0);
      default: return polyNonneg(g.base);
    }
  }
  const evenPower = (e) => !isOdd(e.p); // x^(2/3) ≥ 0
  function polyNonneg(P) { // заведомо не отрицателен
    const g = onlyGen(P);
    if (g && g.kind === 'p') return g.p > 0n;
    if (!pfree(P)) return polySign(P) > 0;
    return [...P.values()].every((t) => t.c.p > 0n && t.m.every(({ g, e }) => evenPower(e) || e.q % 2n === 0n || genNonneg(g)));
  }
  const valueNonneg = (v) => polyNonneg(v.n) && polyNonneg(v.d);

  // ---- Разложение на множители для корней, модулей и логарифмов ----

  // P = Π Sᵢ^i, где Sᵢ без кратных множителей; [[S, i], …]. Не вышло — [[P, 1]].
  function squareFree(P) {
    const plain = P.size > 1 && P.size <= 30 && [...P.values()].every((t) => t.m.every(({ g, e }) => g.kind !== 'p' && e.q === 1n));
    if (!plain) return [[P, 1n]];
    hard = 0;
    try {
      const { dense: [a], back, L } = toDense([P]);
      const derivative = (x) => trim(x.slice(1).map((c, i) => scaleTo(c, BigInt(i + 1), L - 1)), L);
      const scaleTo = (c, k, l) => (l === 0 ? c * k : c.map((x) => scaleTo(x, k, l - 1)));
      if (contentR(a, L).length > 1 || a.length < 2) return [[P, 1n]]; // старшая буква не во всех множителях
      const out = [];
      let g = gcdR(a, derivative(a), L);
      let w = divR(a, g, L);
      for (let i = 1n; w.length > 1; i++) {
        const y = gcdR(w, g, L), s = divR(w, y, L);
        if (s.length > 1) out.push([back(s), i]);
        w = y; g = divR(g, y, L);
      }
      // проверка: произведение с точностью до множителя равно P
      let product = ONE;
      for (const [s, i] of out) product = pmul(product, polyPow(s, i));
      const [x, y] = [content(product).c, content(P).c];
      const k = leadSign(product) === leadSign(P) ? 1n : -1n;
      if (pkey(pscale(product, qdiv(Q(k), x))) !== pkey(pscale(P, qdiv(Q1, y)))) return [[P, 1n]];
      return out.map(([s, i]) => { const c = content(s).c; return [pscale(s, qdiv(Q(leadSign(s)), c)), i]; });
    } catch (e) {
      if (e instanceof Hard) return [[P, 1n]];
      throw e;
    }
  }

  // v = c · Π baseᵢ^eᵢ. base — многочлен (одна образующая или сумма); знак чисел вынесен в c.
  function factors(v) {
    const list = new Map();
    let c = Q1;
    const push = (base, e) => {
      if (onlyGen(base)?.kind !== 'p' && !pfree(base) && polySign(base) < 0) {
        base = pscale(base, Q(-1n));
        if (e.q % 2n === 0n) throw new Undefined('корень из отрицательного');
        if (isOdd(e.p)) c = qneg(c);
      }
      const k = pkey(base), old = list.get(k);
      const s = old ? qadd(old.e, e) : e;
      if (s.p === 0n) list.delete(k); else list.set(k, { base, e: s });
    };
    for (const [P, side] of [[v.n, 1n], [v.d, -1n]]) {
      const { c: k, m } = content(P);
      c = side > 0n ? qmul(c, k) : qdiv(c, k);
      for (const { g, e } of m) {
        if (g.kind === 'p' && g.p < 0n) throw new Unsure('корень из комплексного числа');
        const base = g.kind === 'r' || g.kind === 'u' ? g.base : new Map([[mkey([{ g, e: Q1 }]), { c: Q1, m: [{ g, e: Q1 }] }]]); // простое число в первой степени стало бы коэффициентом
        push(base, qmul(e, Q(side)));
      }
      const S = pscale(P, qdiv(Q1, k), minv(m));
      if (S.size === 1) { if ([...S.values()][0].c.p < 0n) c = qneg(c); continue; }
      const s = leadSign(S);
      if (s < 0n) c = qneg(c);
      const parts = squareFree(pscale(S, Q(s)));
      for (const [T, i] of parts) push(T, Q(i * side));
    }
    return { c, list: [...list.values()] };
  }
  const onlyGen = (P) => { // многочлен из одной образующей g в первой степени
    if (P.size !== 1) return null;
    const [t] = P.values();
    return t.c.p === 1n && t.c.q === 1n && t.m.length === 1 && qeq(t.m[0].e, Q1) ? t.m[0].g : null;
  };
  // base^e без вопросов о знаке: вызывающий отвечает за область определения.
  function basePow(P, e) {
    const g = onlyGen(P);
    if (g) return genPow(g, e);
    if (e.q === 1n) return powInt(fromPoly(P), e.p);
    return genPow(polyGen('r', P), e);
  }
  function absPoly(P) {
    if (polyNonneg(P)) return fromPoly(P);
    return genPow(polyGen('a', P));
  }

  function abs(v) {
    if (isZero(v)) return ZERO;
    const { c, list } = factors(v);
    let r = rat(Q(bigAbs(c.p), c.q));
    for (const { base, e } of list) {
      const plain = polyNonneg(base) || evenPower(e) || e.q % 2n === 0n;
      r = mul(r, plain ? basePow(base, e) : absPow(base, e));
    }
    return r;
  }
  const absPow = (P, e) => { const a = absPoly(P); const g = onlyGen(a.n); return g ? genPow(g, e) : basePow(a.n, e); };

  // c^e для дроби c > 0
  function ratPow(c, e) {
    let r = UNIT;
    for (const [p, k] of factorInt(c.p === 0n ? 1n : c.p)) r = mul(r, genPow(prime(p), qmul(Q(k), e)));
    for (const [p, k] of factorInt(c.q)) r = mul(r, genPow(prime(p), qmul(Q(-k), e)));
    return r;
  }

  // √(a ± b√c) = √x ± √y, если a² − b²c — квадрат дроби
  function denest(v) {
    if (v.n.size !== 2 || !isNumeric(v.n) || !pconst(v.d)) return null;
    const terms = [...v.n.values()];
    const a = terms.find((t) => !t.m.length), b = terms.find((t) => t.m.length);
    if (!a || !b || !b.m.every(({ e }) => qeq(e, HALF)) || b.m.some(({ g }) => g.p < 0n)) return null;
    const d = pconst(v.d), x = qdiv(a.c, d), y = qdiv(b.c, d);
    const c = Q(b.m.reduce((s, { g }) => s * g.p, 1n));
    const D = qsub(qmul(x, x), qmul(qmul(y, y), c));
    if (D.p <= 0n || x.p < 0n) return null;
    const [s, t] = [isqrt(D.p), isqrt(D.q)];
    if (s * s !== D.p || t * t !== D.q) return null;
    const root = Q(s, t), half = (q) => ratPow(qmul(q, HALF), HALF);
    const one = half(qadd(x, root)), two = half(qsub(x, root));
    return y.p > 0n ? add(one, two) : sub(one, two);
  }

  // ∛(a + b√c) = p + q√c: норма n = ∛(a² − b²c) должна быть дробью, тогда 4p³ − 3np = a и q = b/(4p² − n)
  function denestCube(v) {
    if (v.n.size !== 2 || !isNumeric(v.n) || !pconst(v.d)) return null;
    const terms = [...v.n.values()];
    const a = terms.find((t) => !t.m.length), b = terms.find((t) => t.m.length);
    if (!a || !b || !b.m.every(({ e }) => qeq(e, HALF)) || b.m.some(({ g }) => g.p < 0n)) return null;
    const d = pconst(v.d), x = qdiv(a.c, d), y = qdiv(b.c, d);
    const c = Q(b.m.reduce((s, { g }) => s * g.p, 1n));
    if (bits(x.p) > 200 || bits(y.p) > 200 || bits(x.q) > 60) return null;
    const N = qsub(qmul(x, x), qmul(qmul(y, y), c)), root = ratOf(ratPow(Q(bigAbs(N.p), N.q), Q(1n, 3n)));
    if (!root) return null;
    const n = N.p < 0n ? qneg(root) : root;
    // p = m/(2·знаменатель): приближение берём из самих корней, равенство проверяем точно
    const [X0, Y0] = [Number(x.p) / Number(x.q), (Number(y.p) / Number(y.q)) * Math.sqrt(Number(c.p))];
    const near = (Math.cbrt(X0 + Y0) + Math.cbrt(X0 - Y0)) / 2, den = 2n * x.q * y.q, m = near * Number(den);
    if (!(Math.abs(m) < 1e14)) return null;
    for (const shift of [0n, 1n, -1n]) {
      const p = Q(BigInt(Math.round(m)) + shift, den), p2 = qmul(p, p);
      if (!qeq(qmul(p, qsub(qmul(Q(4n), p2), qmul(Q(3n), n))), x)) continue;
      const under = qsub(qmul(Q(4n), p2), n);
      if (!under.p) return null;
      const r = add(rat(p), scale(ratPow(c, HALF), qdiv(y, under)));
      return same(powInt(r, 3n), v) ? r : null;
    }
    return null;
  }

  // v^(p/q) в действительном поле: нечётный q определён для всех чисел, чётный — для неотрицательных.
  function powRat(v, r) {
    if (r.q === 1n) return powInt(v, r.p);
    if (isZero(v)) { if (r.p <= 0n) throw new Undefined('0 в отрицательной степени'); return ZERO; }
    if (r.q === 2n) { const d = denest(v); if (d) return powInt(d, r.p); }
    if (r.q === 3n) { const d = denestCube(v); if (d) return powInt(d, r.p); }
    let { c, list } = factors(v);
    let out = UNIT;
    if (r.q % 2n === 1n) {
      out = ratPow(Q(bigAbs(c.p), c.q), r);
      if (c.p < 0n && isOdd(r.p)) out = neg(out);
      for (const { base, e } of list) out = mul(out, basePow(base, qmul(e, r)));
      return out;
    }
    out = ratPow(Q(bigAbs(c.p), c.q), r);
    const rest = []; // множители неизвестного знака, которые остаются под корнем
    const pulled = []; // модули, вынесенные из-под корня
    for (const { base, e } of list) {
      const f = qmul(e, r);
      if (e.q % 2n === 0n || polyNonneg(base)) out = mul(out, basePow(base, f));
      else if (evenPower(e)) out = mul(out, evenPower(f) && f.q % 2n === 1n ? basePow(base, f) : absPow(base, f));
      else { rest.push(base); if (!qeq(e, Q1)) pulled.push([base, qmul(qsub(e, Q1), r)]); }
    }
    const negative = c.p < 0n;
    if (!rest.length) {
      if (!negative) return out;
      if (context.complex && r.q === 2n) return mul(out, genPow(prime(-1n), r));
      if (isFree(v)) throw new Unsure('корень из неположительного выражения');
      throw new Undefined('корень чётной степени из отрицательного числа');
    }
    if (rest.length === 1) { // под корнем один множитель, значит его знак известен
      const base = negative ? pscale(rest[0], Q(-1n)) : rest[0];
      for (const [, f] of pulled) {
        if (f.q % 2n === 0n) out = mul(out, basePow(base, f));
        else { out = mul(out, basePow(rest[0], f)); if (negative && isOdd(f.p)) out = neg(out); }
      }
      return mul(out, basePow(base, r));
    }
    for (const [base, f] of pulled) out = mul(out, evenPower(f) && f.q % 2n === 1n ? basePow(base, f) : absPow(base, f));
    const product = rest.reduce((a, b) => pmul(a, b), poly(negative ? Q(-1n) : Q1));
    return mul(out, basePow(product, r));
  }

  // Замена образующих: f(g) возвращает значение или undefined.
  function mapGens(v, f) {
    const one = (P) => {
      let s = ZERO;
      for (const t of P.values()) {
        let x = rat(t.c);
        for (const { g, e } of t.m) { const y = f(g); x = mul(x, y ? powRat(y, e) : genPow(g, e)); }
        s = add(s, x);
      }
      return s;
    };
    return div(one(v.n), one(v.d));
  }
  const gens = (v) => { const s = new Set(); for (const P of [v.n, v.d]) for (const t of P.values()) for (const f of t.m) s.add(f.g); return [...s]; };

  Calc.engine.exact = {
    Undefined, TooBig, Unsure, context, begin, hold, refresh, onReset: (f) => { resets.push(f); }, spend, MAX_BITS,
    Q, Q0, Q1, HALF, qadd, qsub, qneg, qmul, qdiv, qcmp, qeq, qfloor, qpowInt, gcd, lcm, bits, isOdd, isqrt, factorInt,
    prime, constGen, symGen, fnGen, powGen, genPow, genNonneg, gens,
    poly, genPoly, padd, pmul, pscale, polyPow, pconst, pkey, pfree, isNumeric, content, minv, mmul, sorted, cmpTerm, leadSign, onlyGen, ONE,
    make, rat, int, ZERO, UNIT, fromPoly, isZero, isOne, isFree, ratOf, key, same,
    add, sub, neg, mul, div, inverse, scale, powInt, powRat, ratPow, abs, sign, precise, valueNonneg, polyNonneg, factors, basePow, absPow, mapGens,
  };
})();
