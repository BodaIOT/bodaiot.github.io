'use strict';
// Генераторы систем и неравенств: сначала ответ, потом задача.
//
//   systems[вид](r)       → { text, keys: неизвестные, known: [{ x, y… }] решения, которые обязаны найтись,
//                             only: true, если других решений нет, none: решений нет, free: сколько свободных букв,
//                             env: значения параметров }
//   inequalities[вид](r)  → { text }: ответ сверяется со значениями в точках, поэтому заранее не нужен
//   seek(rows, keys, r, options)  независимый поиск решений: метод Ньютона из случайных точек
const Calc = require('../load.js');
const { ast: A, numeric } = Calc.core;

const names = ['x', 'y', 'z', 't', 'u'];
const wrap = (n) => (n < 0 ? `(${n})` : String(n));
const signed = (list) => { // [[3, 'x'], [-1, 'y']] → 3x-y
  const s = list.filter(([k]) => k !== 0).map(([k, v]) => (k < 0 ? '-' : '+') + (v ? (Math.abs(k) === 1 ? '' : Math.abs(k)) + v : Math.abs(k))).join('');
  return s ? s.replace(/^\+/, '') : '0';
};
const nonzero = (r, n) => { for (;;) { const k = r.int(-n, n); if (k) return k; } };
const det = (m) => (m.length === 1 ? m[0][0] : m[0].reduce((s, a, j) => s + (j % 2 ? -1 : 1) * a * det(m.slice(1).map((row) => row.filter((_, k) => k !== j))), 0));

function linear(r) {
  const n = r.int(2, 4), keys = names.slice(0, n), q = r.pick([1, 1, 2, 3, 4]);
  const x = keys.map(() => r.int(-12, 12));
  let m;
  do m = keys.map(() => keys.map(() => (r.chance(0.2) ? 0 : r.int(-7, 7)))); while (det(m) === 0);
  const rows = m.map((row) => { // Σ a·(p/q) = b/q; иногда часть слагаемых переносим вправо
    const b = row.reduce((s, a, i) => s + a * x[i], 0), left = row.map((a, i) => [a * q, keys[i]]), move = r.chance(0.3) ? r.int(1, n - 1) : n;
    return `${signed(left.slice(0, move))}=${signed([...left.slice(move).map(([a, k]) => [-a, k]), [b, '']])}`;
  });
  if (r.chance(0.2)) { const [i, k] = [r.int(0, n - 1), nonzero(r, 3)]; const extra = m[i].map((a, j) => a * k + m[(i + 1) % n][j]); rows.push(`${signed(extra.map((a, j) => [a * q, keys[j]]))}=${extra.reduce((s, a, j) => s + a * x[j], 0)}`); }
  return { text: rows.join(';'), known: [Object.fromEntries(keys.map((k, i) => [k, x[i] / q]))], only: true, keys };
}
// Строки — комбинации меньшего числа независимых; со сдвигом свободного члена система противоречива
function degenerate(r) {
  const n = r.int(2, 4), keys = names.slice(0, n), rank = r.int(1, n - 1), x = keys.map(() => r.int(-6, 6));
  const base = Array.from({ length: rank }, () => keys.map(() => r.int(-4, 4)));
  if (base.some((row) => row.every((a) => a === 0))) return degenerate(r);
  const rows = Array.from({ length: n }, (_, i) => (i < rank ? base[i] : (() => { const k = base.map(() => r.int(-3, 3)); return keys.map((__, j) => base.reduce((s, row, l) => s + k[l] * row[j], 0)); })()));
  const b = rows.map((row) => row.reduce((s, a, j) => s + a * x[j], 0)), broken = r.chance(0.4);
  if (broken) b[r.int(rank, n - 1)] += nonzero(r, 5);
  if (!keys.every((_, j) => rows.some((row) => row[j]))) return degenerate(r);
  // ранг на самом деле мог оказаться меньше: считаем его сами
  const m = rows.map((row) => row.slice());
  let real = 0;
  for (let j = 0; j < n; j++) {
    const i = m.findIndex((row, k) => k >= real && Math.abs(row[j]) > 1e-9);
    if (i < 0) continue;
    [m[i], m[real]] = [m[real], m[i]];
    for (let k = 0; k < n; k++) if (k !== real) { const f = m[k][j] / m[real][j]; m[k] = m[k].map((v, l) => v - f * m[real][l]); }
    real++;
  }
  return { text: rows.map((row, i) => `${signed(row.map((a, j) => [a, keys[j]]))}=${b[i]}`).join(';'), known: broken ? [] : [Object.fromEntries(keys.map((k, i) => [k, x[i]]))], none: broken, only: true, free: n - real, keys };
}

const pair = (r, n = 5) => [nonzero(r, n), nonzero(r, n)];
const at = (f, [x, y]) => f(x, y);
const quadratics = [
  ['x^2+y^2', (x, y) => x * x + y * y], ['x*y', (x, y) => x * y], ['x^2-y^2', (x, y) => x * x - y * y], ['x+y', (x, y) => x + y], ['x-y', (x, y) => x - y],
  ['x^2+x*y', (x, y) => x * x + x * y], ['x^2-y', (x, y) => x * x - y], ['y^2+x', (x, y) => y * y + x], ['x*y+x+y', (x, y) => x * y + x + y], ['2x-3y', (x, y) => 2 * x - 3 * y],
  ['x^2+x*y+y^2', (x, y) => x * x + x * y + y * y], ['x^2+y^2+x', (x, y) => x * x + y * y + x], ['2x^2-x*y', (x, y) => 2 * x * x - x * y], ['x^2-3x*y+2y^2', (x, y) => x * x - 3 * x * y + 2 * y * y], ['(x-1)*(y+2)', (x, y) => (x - 1) * (y + 2)],
];
const cubics = [...quadratics, ['x^3+y^3', (x, y) => x ** 3 + y ** 3], ['x^3-y', (x, y) => x ** 3 - y], ['x^2*y', (x, y) => x * x * y], ['x*y^2-x', (x, y) => x * y * y - x], ['x^4+y^4', (x, y) => x ** 4 + y ** 4], ['x^2*y+x*y^2', (x, y) => x * x * y + x * y * y]];
function fromList(r, list, point, count = 2) {
  const chosen = [];
  while (chosen.length < count) { const f = r.pick(list); if (!chosen.includes(f)) chosen.push(f); }
  return chosen.map(([text, f]) => `${text}=${at(f, point)}`);
}
const two = (r, list, point) => { const p = point || pair(r); return { text: fromList(r, list, p).join(';'), known: [{ x: p[0], y: p[1] }], keys: ['x', 'y'] }; };

const systems = {
  linear, degenerate,
  quadratic: (r) => two(r, quadratics),
  polynomial: (r) => two(r, cubics, pair(r, 3)),
  random: (r) => { // произвольные многочлены: общих корней чаще всего нет среди целых
    const P = () => signed([[r.int(-3, 3), 'x^2'], [r.int(-3, 3), 'x*y'], [r.int(-3, 3), 'y^2'], [r.int(-5, 5), 'x'], [r.int(-5, 5), 'y'], [r.int(-6, 6), '']]);
    for (;;) { const rows = [P(), P()]; if (/x/.test(rows.join('')) && /y/.test(rows.join('')) && rows.every((s) => /[xy]/.test(s))) return { text: rows.map((s) => s + '=0').join(';'), known: [], keys: ['x', 'y'] }; }
  },
  rational: (r) => {
    const [x, y] = pair(r);
    if (x + y === 0 || x - y === 0) return systems.rational(r);
    const frac = (p, q) => `${wrap(p)}/${wrap(q)}`;
    const list = [
      () => [`1/x+1/y=${frac(x + y, x * y)}`, `2/x-1/y=${frac(2 * y - x, x * y)}`], () => [`1/x+1/y=${frac(x + y, x * y)}`, `x+y=${x + y}`],
      () => [`x/y=${frac(x, y)}`, `x-2y=${x - 2 * y}`], () => [`x/y+y/x=${frac(x * x + y * y, x * y)}`, `x+y=${x + y}`],
      () => [`3/(x+y)+1/(x-y)=${frac(3 * (x - y) + x + y, (x + y) * (x - y))}`, `x*y=${x * y}`], () => [`(x+1)/(y+7)=${frac(x + 1, y + 7)}`, `x^2-y=${x * x - y}`],
    ];
    return { text: r.pick(list)().join(';'), known: [{ x, y }], keys: ['x', 'y'] };
  },
  exponential: (r) => {
    const [x, y] = [r.int(-2, 3), r.int(-2, 3)], [a, b] = [r.int(2, 5), r.int(2, 5)];
    const q = (base, n) => (n < 0 ? `1/${base ** -n}` : `${base ** n}`), val = (v) => (Number.isInteger(v) ? String(v) : null);
    const sum = `${a}^x+${b}^y`, s = val(a ** x + b ** y), d = val(a ** x - b ** y);
    const list = [
      () => s && d && [`${sum}=${s}`, `${a}^x-${b}^y=${d}`], () => s && [`${sum}=${s}`, `x+y=${x + y}`], () => [`${a}^(x+y)=${q(a, x + y)}`, `x-y=${x - y}`],
      () => [`${a}^x=${q(a, x)}`, `x*y=${x * y}`], () => [`${a}^(x-y)=${q(a, x - y)}`, `${b}^(2x+y)=${q(b, 2 * x + y)}`], () => a !== b && x >= 0 && y >= 0 && [`${a}^x*${b}^y=${a ** x * b ** y}`, `x+y=${x + y}`],
    ];
    const rows = r.pick(list)();
    return rows ? { text: rows.join(';'), known: [{ x, y }], keys: ['x', 'y'] } : systems.exponential(r);
  },
  logarithmic: (r) => {
    const a = r.int(2, 3), [x, y] = [a ** r.int(0, 3), a ** r.int(0, 3)], lg = (v) => Math.round(Math.log(v) / Math.log(a));
    const rows = r.pick([
      () => [`log(${a},x)+log(${a},y)=${lg(x * y)}`, `x+y=${x + y}`], () => [`log(${a},x)+log(${a},y)=${lg(x * y)}`, `x-y=${x - y}`], () => [`log(${a},x)-log(${a},y)=${lg(x) - lg(y)}`, `x+2y=${x + 2 * y}`],
      () => [`ln(x)+ln(y)=ln(${x * y})`, `x^2+y^2=${x * x + y * y}`], () => [`2log(${a},x)+3log(${a},y)=${2 * lg(x) + 3 * lg(y)}`, `log(${a},x)-log(${a},y)=${lg(x) - lg(y)}`], () => [`log(${a},x+y)=1`, `x-y=${x - y}`],
    ])();
    return { text: rows.join(';'), known: rows[0].includes('x+y)') ? [{ x: (a + x - y) / 2, y: (a - x + y) / 2 }] : [{ x, y }], keys: ['x', 'y'] };
  },
  radical: (r) => {
    const [u, v] = [r.int(0, 5), r.int(0, 5)], [x, y] = [u * u, v * v], [p, q] = [(x + y) / 2, (x - y) / 2];
    return r.pick([
      () => ({ rows: [`sqrt(x)+sqrt(y)=${u + v}`, `x+y=${x + y}`], x, y }), () => ({ rows: [`sqrt(x)+sqrt(y)=${u + v}`, `x-y=${x - y}`], x, y }), () => ({ rows: [`sqrt(x)-2sqrt(y)=${u - 2 * v}`, `sqrt(x)+sqrt(y)=${u + v}`], x, y }),
      () => ({ rows: [`sqrt(x+y)=${u}`, `sqrt(x-y)=${v}`], x: p, y: q }), () => ({ rows: [`sqrt(x+y)+x=${u + p}`, `x-y=${y}`], x: p, y: q }), () => ({ rows: [`sqrt(x)=y`, `x+y=${x + u}`], x, y: u }),
    ].map((f) => () => { const t = f(); return { text: t.rows.join(';'), known: [{ x: t.x, y: t.y }], keys: ['x', 'y'] }; }))();
  },
  modulus: (r) => {
    const [x, y] = pair(r);
    const list = [[`abs(x)+y`, Math.abs(x) + y], [`x+abs(y)`, x + Math.abs(y)], ['abs(x)+abs(y)', Math.abs(x) + Math.abs(y)], ['abs(x+y)', Math.abs(x + y)], ['abs(x-2y)', Math.abs(x - 2 * y)], ['x+2y', x + 2 * y], ['x*y', x * y], ['abs(x-1)-y', Math.abs(x - 1) - y]];
    const a = r.pick(list), b = r.pick(list);
    return a === b ? systems.modulus(r) : { text: `${a[0]}=${a[1]};${b[0]}=${b[1]}`, known: [{ x, y }], keys: ['x', 'y'] };
  },
  trigonometric: (r) => {
    const angles = ['0', 'pi/6', 'pi/4', 'pi/3', 'pi/2', 'pi'], values = ['0', '1/2', 'sqrt(2)/2', 'sqrt(3)/2', '1', '-1/2', '-1', '-sqrt(3)/2'], v = () => r.pick(values);
    const rows = r.pick([
      () => [`sin(x)=${v()}`, `cos(y)=${v()}`], () => [`sin(x)=${v()}`, `x+y=${r.pick(angles)}`], () => [`cos(x)=${v()}`, `x-y=${r.pick(angles)}`], () => [`sin(x)+cos(y)=${r.pick(['0', '1', '1/2', '3/2'])}`, `sin(x)-cos(y)=${r.pick(['0', '1', '1/2', '-1/2'])}`],
      () => [`x+y=${r.pick(angles)}`, `sin(x)+sin(y)=${r.pick(['0', '1', '1/2'])}`], () => [`tan(x)=${r.pick([0, 1, -1])}`, `sin(y)=${v()}`], () => [`sin(x+y)=${v()}`, `x-y=${r.pick(angles)}`], () => [`y=${r.pick(['sin(x)', 'cos(x)', '2sin(x)', 'sin(x)^2'])}`, `cos(x)=${v()}`],
      () => [`x-y=${r.pick(angles)}`, `cos(x)*cos(y)=${r.pick(['0', '1/2', '1/4'])}`],
    ])();
    return { text: rows.join(';'), known: [], keys: ['x', 'y'] };
  },
  triple: (r) => {
    const [x, y, z] = [nonzero(r, 4), nonzero(r, 4), nonzero(r, 4)];
    const list = [['x+y+z', x + y + z], ['x-y', x - y], ['x*y', x * y], ['y*z', y * z], ['x*z', x * z], ['x^2+y^2', x * x + y * y], ['y+z', y + z], ['x^2-z', x * x - z], ['x*y+z', x * y + z], ['x^2+y^2+z^2', x * x + y * y + z * z], ['2x+y-z', 2 * x + y - z]];
    const rows = [];
    while (rows.length < 3) { const f = r.pick(list); if (!rows.includes(f)) rows.push(f); }
    if (!['x', 'y', 'z'].every((k) => rows.some(([t]) => t.includes(k)))) return systems.triple(r);
    return { text: rows.map(([t, v]) => `${t}=${v}`).join(';'), known: [{ x, y, z }], keys: ['x', 'y', 'z'] };
  },
  mixed: (r) => { // одно из уравнений трансцендентное, точного решения чаще всего нет
    const a = ['y=2^x', 'y=ln(x)', 'y=sqrt(x)', 'y=e^x', 'y=x^2-2', 'y=1/x', 'y=arctan(x)', 'y=log(2,x+3)', 'y=x^3-x'], b = [`x+y=${r.int(-3, 6)}`, `x^2+y^2=${r.int(1, 9)}`, `x*y=${nonzero(r, 4)}`, `y=${r.int(1, 3)}-x^2`, `x-2y=${r.int(-3, 3)}`];
    return { text: `${r.pick(a)};${r.pick(b)}`, known: [], keys: ['x', 'y'] };
  },
  parametric: (r) => {
    const c = () => nonzero(r, 4);
    const text = r.pick([() => `${signed([[c(), 'x'], [c(), 'y']])}=a;${signed([[c(), 'x'], [c(), 'y']])}=b`, () => `a*x+${r.int(1, 4)}y=${c()};x+b*y=${c()}`, () => `a*x+y=b;x-y=${c()}`, () => 'x+y=a;x*y=b', () => 'x-y=a;x^2-y^2=b', () => `x+y+z=a;x-y=b;${r.int(1, 3)}x+z=${c()}`, () => 'x/y=a;x+y=b'])();
    return { text, known: [], keys: /z/.test(text) ? ['x', 'y', 'z'] : ['x', 'y'], env: { a: r.pick([2, 3, 1.5, 5, -2.5]), b: r.pick([1, 0.75, -1.5, 3.5]) } };
  },
};

const OPS = ['<', '>', '<=', '>='];
const root = (r) => { const p = r.int(-6, 6); return r.chance(0.25) ? [2, p] : [1, p]; }; // корень p/q
const factor = ([q, p]) => `(${signed([[q, 'x'], [-p, '']])})`;
const inequalities = {
  linear: (r) => `${signed([[nonzero(r, 6), 'x'], [r.int(-9, 9), '']])}${r.pick(OPS)}${signed([[r.int(-5, 5), 'x'], [r.int(-9, 9), '']])}`,
  quadratic: (r) => `${signed([[nonzero(r, 3), 'x^2'], [r.int(-7, 7), 'x'], [r.int(-9, 9), '']])}${r.pick(OPS)}${r.chance(0.7) ? 0 : r.int(-5, 5)}`,
  polynomial: (r) => `${Array.from({ length: r.int(2, 4) }, () => factor(root(r)) + (r.chance(0.25) ? '^2' : '')).join('')}${r.pick(OPS)}0`,
  cubic: (r) => `${signed([[1, 'x^3'], [r.int(-4, 4), 'x^2'], [r.int(-6, 6), 'x'], [r.int(-6, 6), '']])}${r.pick(OPS)}0`,
  rational: (r) => r.pick([() => `${factor(root(r))}/${factor(root(r))}${r.pick(OPS)}${r.int(-3, 3)}`, () => `${factor(root(r))}${factor(root(r))}/${factor(root(r))}${r.pick(OPS)}0`, () => `${nonzero(r, 5)}/${factor(root(r))}+${nonzero(r, 3)}/${factor(root(r))}${r.pick(OPS)}${r.int(0, 2)}`.replace('+-', '-'), () => `(x^2-${r.int(1, 9)})/(x^2+${r.int(-5, 5)}x+${r.int(0, 6)})${r.pick(OPS)}0`.replace('+-', '-')])(),
  modulus: (r) => r.pick([() => `abs(${signed([[nonzero(r, 3), 'x'], [r.int(-6, 6), '']])})${r.pick(OPS)}${r.int(-1, 7)}`, () => `abs(x-${r.int(0, 4)})+abs(x+${r.int(0, 4)})${r.pick(OPS)}${r.int(0, 9)}`, () => `abs(x^2-${r.int(1, 9)})${r.pick(OPS)}${r.pick(['x', '3', 'abs(x)'])}`, () => `abs(x)${r.pick(OPS)}${r.pick(['x', '-x', 'x+2', '2x-1'])}`])(),
  radical: (r) => r.pick([() => `sqrt(${signed([[nonzero(r, 3), 'x'], [r.int(-6, 6), '']])})${r.pick(OPS)}${r.pick([String(r.int(-1, 4)), 'x', 'x-1', '2-x'])}`, () => `sqrt(x^2-${r.int(0, 9)})${r.pick(OPS)}${r.pick(['x', '2', 'x+1'])}`, () => `(x-${r.int(0, 4)})*sqrt(x+${r.int(0, 3)})${r.pick(OPS)}0`, () => `sqrt(x+${r.int(0, 5)})-sqrt(${r.int(1, 6)}-x)${r.pick(OPS)}${r.int(-1, 1)}`, () => `root(3,x-${r.int(0, 5)})${r.pick(OPS)}${r.int(-2, 2)}`])(),
  exponential: (r) => { const a = r.pick(['2', '3', 'e', '(1/2)', '0.3']); return r.pick([() => `${a}^x${r.pick(OPS)}${r.pick([-1, 0, 1, 4, 7, 9])}`, () => `${a}^(2x)-${r.int(2, 6)}*${a}^x+${r.int(1, 6)}${r.pick(OPS)}0`, () => `${a}^(x^2-${r.int(1, 4)})${r.pick(OPS)}${a}^x`, () => `x*e^x${r.pick(OPS)}${r.int(-1, 2)}`, () => `2^x${r.pick(OPS)}x+${r.int(0, 3)}`])(); },
  logarithmic: (r) => { const f = r.pick(['ln(', 'log(2,', 'log(', 'log(1/2,']); return r.pick([() => `${f}${signed([[nonzero(r, 3), 'x'], [r.int(-5, 5), '']])})${r.pick(OPS)}${r.int(-2, 2)}`, () => `${f}x)+${f}x-${r.int(1, 3)})${r.pick(OPS)}${r.int(0, 2)}`, () => `${f}x)^2${r.pick(OPS)}${r.pick([0, 1, 4])}`, () => `${f}x^2-${r.int(0, 5)})${r.pick(OPS)}${r.int(0, 2)}`, () => `ln(x)${r.pick(OPS)}x-${r.int(0, 3)}`, () => `log(x,${r.int(2, 9)})${r.pick(OPS)}${r.int(-1, 2)}`])(); },
  system: (r) => Array.from({ length: r.int(2, 3) }, () => inequalities[r.pick(['linear', 'linear', 'quadratic', 'modulus', 'rational', 'radical'])](r)).join(';'),
  withEquation: (r) => `${r.pick([`x^2=${r.int(0, 9)}`, `x^3-${r.int(1, 7)}x=${r.int(-3, 3)}`, `abs(x-1)=${r.int(0, 4)}`, 'abs(x)=x', `x^2-${r.int(1, 6)}x+${r.int(0, 8)}=0`])};${inequalities[r.pick(['linear', 'quadratic', 'modulus', 'rational'])](r)}`,
};

// Метод Ньютона из случайных точек, свой, не из ядра. Возвращает точки, где все уравнения выполнены до 1e−9
function seek(ast, keys, r, { options = {}, starts = 60, env = {}, wide = 6 } = {}) {
  const eqs = (ast.t === 'system' ? ast.rows : [ast]).filter((q) => q.op === '='), f = eqs.map((q) => numeric.compile(A.sub(q.l, q.r), options)), out = [];
  if (eqs.length < keys.length) return out;
  for (let s = 0; s < starts; s++) {
    let p = keys.map(() => r.real(-wide, wide));
    const at1 = (q) => f.map((g) => g({ ...env, ...Object.fromEntries(keys.map((k, i) => [k, q[i]])) }));
    let v = at1(p), ok = false;
    for (let i = 0; i < 60; i++) {
      if (v.some((y) => y === undefined || !Number.isFinite(y))) break;
      const J = f.map(() => []);
      let bad = false;
      keys.forEach((_, j) => { const h = 1e-7 * Math.max(1, Math.abs(p[j])), w = at1(p.map((y, l) => (l === j ? y + h : y))); w.forEach((y, l) => { if (y === undefined) bad = true; else J[l][j] = (y - v[l]) / h; }); });
      if (bad) break;
      const M = keys.map((_, a) => [...keys.map((__, b) => J.reduce((q, row) => q + row[a] * row[b], 0) + (a === b ? 1e-18 : 0)), J.reduce((q, row, l) => q + row[a] * v[l], 0)]);
      let broken = false;
      for (let j = 0; j < keys.length; j++) {
        const k = M.findIndex((row, l) => l >= j && Math.abs(row[j]) === Math.max(...M.slice(j).map((x) => Math.abs(x[j]))));
        if (k < 0 || !M[k][j]) { broken = true; break; }
        [M[j], M[k]] = [M[k], M[j]]; for (let l = 0; l < keys.length; l++) if (l !== j) { const m = M[l][j] / M[j][j]; M[l] = M[l].map((y, c) => y - m * M[j][c]); } }
      if (broken) break;
      const d = keys.map((_, j) => M[j][keys.length] / M[j][j]);
      if (d.some((y) => !Number.isFinite(y))) break;
      p = p.map((y, j) => y - d[j]);
      if (p.some((y) => Math.abs(y) > 1e5)) break;
      v = at1(p);
      if (Math.max(...d.map(Math.abs)) < 1e-10 * Math.max(1, ...p.map(Math.abs))) { ok = v.every((y) => y !== undefined && Math.abs(y) < 1e-9); break; }
    }
    // Ньютон сошёлся к точке вне ОДЗ (y/y при y → 0) или ушёл в бесконечность
    if (ok && (p.some((y) => Math.abs(y) > 1e4) || p.some((y, j) => Math.abs(y) < 1e-5 && at1(p.map((q, l) => (l === j ? 0 : q))).includes(undefined)))) ok = false;
    // и ложные корни: e^(5/y) = 0 из-за исчезающе малого числа, x = arctan(x) при x = 10⁻¹³ вместо нуля
    if (ok) {
      const near = [1, -1].map((s) => at1(p.map((y) => y + s * 1e-4 * Math.max(0.01, Math.abs(y))))), tiny = p.map((y) => (Math.abs(y) < 1e-8 ? 0 : y));
      if (tiny.some((y, j) => y !== p[j])) { v = at1(tiny); }
      if (p.some((y) => Math.abs(y) > 300) && A.some(ast, (n) => (n.t === 'fn' && n.name !== 'abs' && !A.TRIG.includes(n.name)) || (n.t === 'pow' && A.freeVars(n.n).length))) ok = false; // e^(−y) переполняется
      const e = { ...env, ...Object.fromEntries(keys.map((k, i) => [k, tiny[i]])) };
      if (eqs.some((q) => { const [a, b] = [q.l, q.r].map((s) => numeric.value(s, e, options)); const top = Math.max(Math.abs(a), Math.abs(b)); return a !== b && (top < 1e-20 || (tiny.some((y, j) => y !== p[j]) && top > 1e-15 && top < 1e-8)); })) ok = false;
      // πx = e^y при x = 0: степень числа в ноль не обращается, а y ушёл к −∞ (зерно 1403617)
      const power = (n) => (n.t === 'fn' && n.name === 'exp') || (n.t === 'pow' && !A.freeVars(n.x).length);
      if (eqs.some((q) => [[q.l, q.r], [q.r, q.l]].some(([m, n]) => power(n) && numeric.value(m, e, options) === 0))) ok = false;
      if (v.some((y, l) => y && !near.some((w) => w[l] === undefined || Math.abs(w[l]) > 100 * Math.abs(y)))) ok = false;
      if (tiny.some((y, j) => y !== p[j]) && at1(tiny).some((y) => y === undefined || Math.abs(y) > 1e-7)) ok = false;
    }
    if (ok && !out.some((q) => q.every((y, j) => Math.abs(y - p[j]) < 1e-6 * Math.max(1, Math.abs(y))))) out.push(p);
  }
  return out.map((p) => Object.fromEntries(keys.map((k, i) => [k, p[i]])));
}

module.exports = { systems, inequalities, seek };
