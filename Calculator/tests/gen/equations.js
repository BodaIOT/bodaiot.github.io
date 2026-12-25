'use strict';
// Случайные уравнения с известными корнями. Каждый построитель идёт от ответа: сначала корни, потом уравнение.
//
//   makers[вид](r) → { text, roots, period?, angle?, extra? }
//     roots   числа, которые обязаны быть корнями (кратные один раз)
//     only    true: других действительных корней нет, лишний корень в ответе — ошибка и без подстановки
//     period  корни повторяются с этим периодом
//     env     значения параметров, при которых проверяется ответ с буквами
// Ядро не используется: корни известны из построения.

const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
const frac = (p, q) => { const g = gcd(p, q) * (q < 0 ? -1 : 1) || 1; return [p / g, q / g]; };
const text = ([p, q]) => (q === 1 ? `(${p})` : `(${p}/${q})`);
const value = ([p, q]) => p / q;
const unique = (list) => [...new Map(list.map((x) => [x.toPrecision(10), x])).values()];
const plus = (n) => (n < 0 ? `-${-n}` : `+${n}`);
const integer = (r, top, zero = true) => { for (;;) { const n = r.int(-top, top); if (n || zero) return n; } };
const rational = (r, top = 9) => (r.chance(0.55) ? [integer(r, top), 1] : frac(integer(r, top), r.int(2, 7)));

// Целый многочлен строкой, коэффициенты по возрастанию степеней
const multiply = (a, b) => { const c = Array(a.length + b.length - 1).fill(0); a.forEach((x, i) => b.forEach((y, j) => { c[i + j] += x * y; })); return c; };
function polynomial(c, x = 'x') {
  const s = c.map((k, i) => (k ? `${k < 0 ? '-' : '+'}${Math.abs(k)}${i ? `*${x}^${i}` : ''}` : '')).reverse().join('');
  return s.replace(/^\+/, '') || '0';
}
const linearOf = ([p, q]) => [-p, q];
// Перенос части слагаемых вправо
function moved(r, c, x) {
  const right = c.map(() => (r.chance(0.3) ? integer(r, 6) : 0));
  return `${polynomial(c.map((k, i) => k + right[i]), x)}=${polynomial(right, x)}`;
}
const realQuadratic = ([c, b, a]) => { const D = b * b - 4 * a * c; return D < 0 ? [] : unique([(-b - Math.sqrt(D)) / (2 * a), (-b + Math.sqrt(D)) / (2 * a)]); };

const makers = {
  linear(r) {
    const x = rational(r, 40), a = rational(r, 9), b = rational(r, 9), k = rational(r, 9);
    if (value(a) === value(k)) return makers.linear(r);
    const [p, q] = x, right = frac(((a[0] * k[1] - k[0] * a[1]) * p * b[1] + b[0] * a[1] * k[1] * q), a[1] * k[1] * q * b[1]);
    return { text: `${text(a)}*x+${text(b)}=${text(k)}*x+${text(right)}`, roots: [p / q], only: true };
  },
  quadratic(r) {
    if (r.chance(0.5)) {
      const x = rational(r, 12), y = r.chance(0.2) ? x : rational(r, 12);
      return { text: moved(r, multiply(multiply(linearOf(x), linearOf(y)), [integer(r, 4, false)])), roots: unique([value(x), value(y)]), only: true };
    }
    const c = [integer(r, 20), integer(r, 12), integer(r, 6, false)];
    return { text: moved(r, c), roots: realQuadratic(c), only: true };
  },
  polynomial(r) { // степень 3–5, есть кратные корни и множители без действительных корней
    let c = [integer(r, 3, false)];
    const roots = [], degree = r.int(3, 5);
    while (c.length <= degree) {
      if (degree - c.length >= 1 && r.chance(0.35)) {
        const f = [integer(r, 6), integer(r, 5), r.int(1, 2)];
        c = multiply(c, f); roots.push(...realQuadratic(f));
      } else {
        const x = roots.length && r.chance(0.25) ? null : rational(r, 6), f = linearOf(x || [r.int(-4, 4), 1]);
        c = multiply(c, f); roots.push(-f[0] / f[1]);
      }
    }
    return { text: moved(r, c), roots: unique(roots), only: true };
  },
  rational(r) { // корни числителя, часть из них запрещена знаменателем
    const x = rational(r, 7), y = rational(r, 7), a = r.chance(0.35) ? x : rational(r, 7), b = rational(r, 7);
    const top = multiply(linearOf(x), linearOf(y)), low = multiply(linearOf(a), linearOf(b));
    const k = integer(r, 5); // добавляем k слева и справа
    const bad = [value(a), value(b)];
    const roots = unique([value(x), value(y)]).filter((v) => !bad.some((w) => Math.abs(v - w) < 1e-12));
    const left = r.chance(0.5) ? `(${polynomial(top)})/(${polynomial(low)})${plus(k)}` : `(${polynomial(top.map((c, i) => c + k * low[i]))})/((${polynomial(linearOf(a))})*(${polynomial(linearOf(b))}))`;
    return { text: `${left}=${k}`, roots, only: true };
  },
  fractions(r) { // A/(x−a) + B/(x−b) = C с заданным корнем
    const x = integer(r, 9), a = integer(r, 9), b = integer(r, 9), A = integer(r, 6, false), B = integer(r, 6);
    if (x === a || x === b || a === b) return makers.fractions(r);
    const c = frac(A * (x - b) + B * (x - a), (x - a) * (x - b));
    // C(x−a)(x−b) − A(x−b) − B(x−a) = 0
    const [p, q] = c, f = [p * a * b + q * (A * b + B * a), -p * (a + b) - q * (A + B), p];
    const roots = f[2] ? realQuadratic(f) : f[1] ? [-f[0] / f[1]] : null;
    if (!roots) return makers.fractions(r);
    return { text: `${A}/(x${plus(-a)})${B ? `${plus(B)}/(x${plus(-b)})` : ''}=${text(c)}`, roots: roots.filter((v) => ![a, b].some((w) => Math.abs(v - w) < 1e-9)), only: true };
  },
  radical(r) {
    const x = integer(r, 9), m = r.int(0, 6);
    switch (r.int(0, 4)) {
      case 0: { // √(ax+b) = x + c
        const a = integer(r, 5, false), c = m - x, b = m * m - a * x; // (x+c)² = ax+b
        const f = [c * c - b, 2 * c - a, 1];
        return { text: `sqrt(${a}*x${plus(b)})=x${plus(c)}`, roots: realQuadratic(f).filter((v) => v + c >= -1e-9), only: true };
      }
      case 1: { // √(ax+b) ± √(cx+d) = e
        const a = r.int(1, 5), c = r.int(1, 5), n = r.int(0, 5), s = r.pick(['+', '-']);
        if (s === '-' && a === c && m === n) return makers.radical(r); // тождество на полуоси
        return { text: `sqrt(${a}*x${plus(m * m - a * x)})${s}sqrt(${c}*x${plus(n * n - c * x)})=${s === '+' ? m + n : m - n}`, roots: [x] };
      }
      case 2: { // √(x²+px+q) = m
        const y = integer(r, 9), k = m * m;
        return { text: `sqrt(x^2${plus(-(x + y))}*x${plus(x * y + k)})=${m}`, roots: unique([x, y]), only: true };
      }
      case 3: { // кубический корень и степени
        const n = r.pick([3, 5]);
        return { text: `root(${n},x${plus(m ** n - x)})=${m}`, roots: [x], only: true };
      }
      default: { // замена t = √x
        const s = r.int(0, 6), t = r.pick([r.int(0, 6), -r.int(1, 6)]);
        return { text: `x${plus(-(s + t))}*sqrt(x)${plus(s * t)}=0`, roots: unique([s, t].filter((v) => v >= 0).map((v) => v * v)), only: true };
      }
    }
  },
  modulus(r) {
    const a = r.int(1, 4), b = integer(r, 9), c = integer(r, 9);
    switch (r.int(0, 3)) {
      case 0: return { text: `abs(${a}*x${plus(b)})=${c}`, roots: c < 0 ? [] : unique([(c - b) / a, (-c - b) / a]), only: true };
      case 1: { // |ax+b| = kx + c
        const k = integer(r, 5);
        if (Math.abs(k) === a) return makers.modulus(r);
        return { text: `abs(${a}*x${plus(b)})=${k}*x${plus(c)}`, roots: unique([(c - b) / (a - k), (-c - b) / (a + k)].filter((x) => k * x + c >= -1e-9)), only: true };
      }
      case 2: { // |x−p| + |x−q| = s, s > |p−q|
        const p = integer(r, 6), q = integer(r, 6), s = Math.abs(p - q) + r.int(1, 8);
        return { text: `abs(x${plus(-p)})+abs(x${plus(-q)})=${s}`, roots: [(p + q - s) / 2, (p + q + s) / 2], only: true };
      }
      default: { // |x²+px+q| = s
        const s = r.int(0, 8), p = integer(r, 5);
        return { text: `abs(x^2${plus(p)}*x${plus(c)})=${s}`, roots: unique([...realQuadratic([c - s, p, 1]), ...realQuadratic([c + s, p, 1])]), only: true };
      }
    }
  },
  exponential(r) {
    const b = r.pick([2, 3, 5]), x = r.int(-3, 4), y = r.int(-3, 4);
    switch (r.int(0, 5)) {
      case 0: { const a = integer(r, 3, false), c = integer(r, 4); return { text: `${b}^(${a}*x${plus(c)})=${b}^(${a * x + c})`, roots: [x], only: true }; }
      case 1: { // a² − (p+q)a + pq = 0, a = b^x
        const [p, q] = [b ** x, b ** y], [m, n] = [frac(p * b ** 6 + q * b ** 6, b ** 6), frac(p * q * b ** 8, b ** 8)];
        return { text: `${r.chance(0.5) ? `${b * b}^x` : `${b}^(2x)`}-${text(m)}*${b}^x+${text(n)}=0`, roots: unique([x, y]), only: true };
      }
      case 2: { const c = r.int(2, 40); return { text: `${b}^x=${c}`, roots: [Math.log(c) / Math.log(b)], only: true }; }
      case 3: { const c = r.pick([2, 3, 5, 7].filter((k) => k !== b)), d = integer(r, 4); return { text: `${b}^x=${c}^(x${plus(d)})`, roots: [(d * Math.log(c)) / Math.log(b / c)], only: true }; }
      case 4: { // e^(2x) + pe^x + q = 0
        const p = integer(r, 6), q = integer(r, 6);
        return { text: `e^(2x)${plus(p)}*e^x${plus(q)}=0`, roots: realQuadratic([q, p, 1]).filter((t) => t > 1e-12).map(Math.log), only: true };
      }
      default: { const f = [-x * y, x + y, -1].map((k) => -k); return { text: `${b}^(${polynomial([f[0], f[1], f[2]])})=1`, roots: unique(realQuadratic([f[0], f[1], f[2]])), only: true }; }
    }
  },
  logarithmic(r) {
    const b = r.pick([2, 3, 5, 10]), name = b === 10 ? 'log(' : `log(${b},`;
    const x = r.int(1, 12), k = integer(r, 8);
    switch (r.int(0, 4)) {
      case 0: { const a = integer(r, 4, false), n = r.int(-1, 3); return { text: `${name}${a}*x${plus(k)})=${n}`, roots: [(b ** n - k) / a], only: true }; }
      case 1: { // log(x−p) + log(x−q) = log(c)
        const p = x - r.int(1, 6), q = x - r.int(1, 6), c = (x - p) * (x - q);
        return { text: `ln(x${plus(-p)})+ln(x${plus(-q)})=ln(${c})`, roots: [x], only: true };
      }
      case 2: { // log²x + p·log x + q = 0
        const p = integer(r, 5), q = integer(r, 5);
        return { text: `ln(x)^2${plus(p)}*ln(x)${plus(q)}=0`, roots: realQuadratic([q, p, 1]).map(Math.exp), only: true };
      }
      case 3: { const n = r.int(1, 3); return { text: `${name}x)+log(${b ** 2},x)=${text(frac(3 * n, 2))}`, roots: [b ** n], only: true }; }
      default: { // ln(ax+b) = ln(cx+d): бывает вне ОДЗ
        const a = integer(r, 5, false), c = integer(r, 5, false), d = integer(r, 9);
        if (a === c) return makers.logarithmic(r);
        const z = (d - k) / (a - c);
        return { text: `ln(${a}*x${plus(k)})=ln(${c}*x${plus(d)})`, roots: a * z + k > 1e-9 ? [z] : [], only: true };
      }
    }
  },
  trigonometric(r) {
    const angle = r.pick(['rad', 'rad', 'deg']), H = angle === 'deg' ? 180 : Math.PI, unit = angle === 'deg' ? 1 : Math.PI / 180;
    const f = r.pick(['sin', 'cos']), fn = (t) => Math[f](t / H * Math.PI);
    const turn = (d) => (angle === 'deg' ? String(d) : `${d}*pi/180`);
    const all = (test, period = 2 * H) => ({ test, period, angle });
    const from = (g, period = 2 * H) => { // все корни g на периоде, найденные по сетке в 1/48 оборота, то есть только «табличные»
      const roots = [];
      for (let i = 0; i < 96; i++) { const x = (i / 48) * H; if (Math.abs(g((x / H) * Math.PI)) < 1e-12) roots.push(x); }
      return { ...all(null, period), roots };
    };
    const { sin, cos } = Math;
    switch (r.int(0, 7)) {
      case 0: { const [v, w] = r.pick([['1/2', 0.5], ['-1/2', -0.5], ['sqrt(2)/2', Math.SQRT1_2], ['-sqrt(3)/2', -Math.sqrt(3) / 2], ['1', 1], ['0', 0], ['-1', -1]]); return { text: `${f}(x)=${v}`, ...from((t) => Math[f](t) - w) }; }
      case 1: { // af² + bf + c = 0 с корнями из {0, ±1/2, ±1} и посторонними
        const p = r.pick([[0, 1], [1, 2], [-1, 2], [1, 1], [-1, 1]]), q = r.pick([[0, 1], [1, 2], [-1, 2], [1, 1], [-1, 1], [2, 1], [-3, 1], [1, 3]]);
        const c = multiply(linearOf(p), linearOf(q));
        const g = `${f}(x)`;
        return { text: `${polynomial(c, g).replace(/\^1(?!\d)/g, '')}=0`, ...from((t) => c[0] + c[1] * Math[f](t) + c[2] * Math[f](t) ** 2) };
      }
      case 2: { const m = r.int(1, 5), n = r.int(1, 5); if (m === n) return makers.trigonometric(r); const h = r.pick(['sin', 'cos']); return { text: `${f}(${m}x)=${h}(${n}x)`, ...from((t) => Math[f](m * t) - Math[h](n * t)) }; }
      case 3: { const a = r.int(1, 4), d = 15 * r.int(-6, 6), v = r.pick([0, 0.5, -1]); const base = (Math.asin(v) / Math.PI) * H; return { text: `sin(${a}x${d < 0 ? '-' : '+'}${turn(Math.abs(d))})=${v < 0 ? '-1' : v ? '1/2' : '0'}`, roots: [(base - d * unit) / a, (H - base - d * unit) / a], period: (2 * H) / a, angle }; }
      case 4: { const a = integer(r, 5, false), b = integer(r, 5, false), x = r.pick([30, 45, 90, 120, 180, -60]) * unit, t = (x / H) * Math.PI; const q = { 30: ['1/2', 'sqrt(3)/2'], 45: ['sqrt(2)/2', 'sqrt(2)/2'], 90: ['1', '0'], 120: ['sqrt(3)/2', '-1/2'], 180: ['0', '-1'], '-60': ['-sqrt(3)/2', '1/2'] }[Math.round(x / unit)];
        return { text: `${a}*sin(x)${plus(b)}*cos(x)=${a}*(${q[0]})${plus(b)}*(${q[1]})`, roots: [x], period: 2 * H, angle, t }; }
      case 5: { const v = r.int(-9, 9) / 10; return { text: `${f}(x)=${v}`, roots: f === 'sin' ? [(Math.asin(v) / Math.PI) * H, H - (Math.asin(v) / Math.PI) * H] : [(Math.acos(v) / Math.PI) * H, (-Math.acos(v) / Math.PI) * H], period: 2 * H, angle }; }
      case 6: { const v = integer(r, 5), g = r.pick(['tan', 'cot']); if (g === 'cot' && !v) return makers.trigonometric(r); return { text: `${g}(x)=${v}`, roots: [((g === 'tan' ? Math.atan(v) : Math.atan(1 / v)) / Math.PI) * H], period: H, angle }; }
      default: { // разложение на множители и ОДЗ
        const [s, g] = r.pick([
          ['sin(2x)=sin(x)', (t) => sin(2 * t) - sin(t)], ['sin(x)*cos(x)=0', (t) => sin(t) * cos(t)], ['cos(x)^2-sin(x)^2=1/2', (t) => cos(2 * t) - 0.5], ['sin(x)+sin(3x)=sin(2x)', (t) => sin(t) + sin(3 * t) - sin(2 * t)],
          ['cos(2x)+3cos(x)+2=0', (t) => cos(2 * t) + 3 * cos(t) + 2], ['sin(2x)/cos(x)=0', (t) => (Math.abs(cos(t)) < 1e-9 ? 1 : sin(t))], ['tan(x)*sin(x)=0', (t) => (Math.abs(cos(t)) < 1e-9 ? 1 : sin(t))], ['(2sin(x)-1)*(cos(x)-1)=0', (t) => (2 * sin(t) - 1) * (cos(t) - 1)],
          ['sin(x)-cos(x)=1', (t) => sin(t) - cos(t) - 1], ['cos(2x)=1-sin(x)', (t) => cos(2 * t) - 1 + sin(t)], ['tan(x)^2=3', (t) => (Math.abs(cos(t)) < 1e-9 ? 1 : Math.tan(t) ** 2 - 3)], ['sin(x)^2+3sin(x)*cos(x)-4cos(x)^2=0', (t) => sin(t) ** 2 + 3 * sin(t) * cos(t) - 4 * cos(t) ** 2],
        ]);
        return { text: s, ...from(g) };
      }
    }
  },
  parametric(r) { // ответ с буквами проверяется подстановкой чисел
    const env = { a: r.pick([2, 3, 5, -2, 1.5]), b: r.pick([1, -3, 4, 0.5, 7]), c: r.pick([-1, -2.5, -6, 3]) }, { a, b, c } = env, m = r.int(2, 6), n = integer(r, 6, false);
    const quad = realQuadratic([c, b, a]);
    return { env, ...r.pick([
      () => ({ text: `a*x${plus(n)}=b`, roots: [(b - n) / a] }), () => ({ text: `(x${plus(n)})/a=b`, roots: [a * b - n] }), () => ({ text: 'a*x+b=c', roots: [(c - b) / a] }), () => ({ text: `${m}a*x-b=c*x`, roots: m * a === c ? null : [b / (m * a - c)] }),
      () => ({ text: 'a*x^2+b*x+c=0', roots: quad }), () => ({ text: `x^2${plus(n)}a*x${plus(-m)}a^2=0`, roots: realQuadratic([-m * a * a, n * a, 1]) }), () => ({ text: `x^2-(a${plus(n)})*x${plus(n)}a=0`, roots: unique([a, n]) }),
      () => ({ text: `sqrt(x${plus(n)})=a`, roots: a < 0 ? null : [a * a - n] }), () => ({ text: `1/x+1/a=${m}/b`, roots: Math.abs(m / b - 1 / a) < 1e-9 ? [] : [1 / (m / b - 1 / a)] }), () => ({ text: `e^(${m}x)=a`, roots: a > 0 ? [Math.log(a) / m] : [] }),
      () => ({ text: `ln(x${plus(n)})=b`, roots: [Math.exp(b) - n] }), () => ({ text: `x^3=${m}a`, roots: [Math.cbrt(m * a)] }), () => ({ text: `(a*x+b)/(x${plus(n)})=c`, roots: Math.abs(a - c) < 1e-9 || Math.abs(a * n - b) < 1e-9 ? null : [(c * n - b) / (a - c)] }),
    ])() };
  },
  mixed(r) { // решается только численно; корень подобран
    const x = r.int(1, 3), n = integer(r, 5, false), m = r.int(1, 4);
    return r.pick([
      () => ({ text: `2^x+${m}x=${2 ** x + m * x}`, roots: [x], only: true }), () => ({ text: `ln(x)+${m}x=${m}`, roots: [1], only: true }), () => ({ text: `x*e^x=${m}*e^${m}`, roots: [m], only: true }), () => ({ text: `x+sin(x)=0`, roots: [0], only: true }),
      () => ({ text: `e^x=${m + 1}x+1`, roots: [0] }), () => ({ text: `x^3+2^x=${x ** 3 + 2 ** x}`, roots: [x], only: true }), () => ({ text: `sqrt(x)+ln(x)=1`, roots: [1], only: true }), () => ({ text: `cos(x)=1+x^2`, roots: [0], only: true }),
      () => ({ text: `arctan(x)=${m}x`, roots: [0], only: m > 0 }), () => ({ text: `3^x+4^x=${3 ** x + 4 ** x}`, roots: [x], only: true }), () => ({ text: `x^2*2^x=${x * x * 2 ** x}`, roots: [x] }), () => ({ text: `(x${plus(n)})*(2^x${plus(-(2 ** x))})=0`, roots: unique([-n, x]), only: true }),
    ])();
  },
};

module.exports = { makers };
