'use strict';
// «Графики»: пересечения, нули, вершины, касательная, площадь. Эталоны в cases/graphs.js посчитаны вручную, у случайных пар
// истина известна по построению: разность линий — произведение множителей с заданными корнями или формула школьной геометрии.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { check } = require('./gen/random.js');
const { timed } = require('./time.js');
const { PAIRS, PEAKS, AREAS } = require('./cases/graphs.js');
const { parse } = Calc.core;
const G = Calc.tools.graphs, { points: P } = G;

const BOX = { x0: -10, x1: 10, y0: -6, y1: 6 }, SIZE = 0.02;
const line = (s, values, angle) => { const m = G.fix(G.classify(parse(s), angle), values); assert.equal(m.state, 'ok', s); return m; };
const near = (a, b, e = 1e-7) => Math.abs(a - b) <= e * Math.max(1, Math.abs(b));
function sameSet(got, want, name) {
  const show = (l) => l.map((p) => `(${p.x ?? p[0]}; ${p.y ?? p[1]})`).join(' ');
  assert.equal(got.length, want.length, `${name}: ${show(got)}, а надо ${show(want)}`);
  for (const [x, y] of want) assert.ok(got.some((p) => near(p.x, x) && near(p.y, y)), `${name}: нет (${x}; ${y}) среди ${show(got)}`);
}

test(`общие точки: ${PAIRS.length} пар, посчитанных вручную, в обоих порядках`, () => {
  assert.ok(PAIRS.length >= 60);
  for (const [a, b, want, same = ''] of PAIRS) for (const [p, q] of [[a, b], [b, a]]) {
    const r = P.meet(line(p), line(q), BOX, SIZE), name = `${p} и ${q}`;
    assert.equal(r.same, same, name);
    if (!same) sameSet(r.points, want, name);
    assert.ok(!r.many, name);
  }
});

test('начальный отрезок площади не выходит туда, где функции нет', () => {
  const grid = (v) => { const r = Math.round(v * 2) / 2; return Math.abs(r - v) < 0.1 ? r : v; };
  assert.deepEqual(P.span(line('x^2'), 0, 2, grid), [-2, 2]);
  assert.deepEqual(P.span(line('sqrt(x)'), 0.33, 2.67, grid), [0, 3]);
  for (const [s, x] of [['1/x', 0.5], ['ln(x)', 0.4], ['tan(x)', 0], ['sqrt(4-x^2)', 0], ['1/(x-3)', 1]]) {
    const [from, to] = P.span(line(s), x, 2.5, grid), r = P.area(line(s), null, from, to);
    assert.ok(from < x && x < to && r && r.size < 100, `${s}: ${from}…${to}`);
  }
});

test('у полюса дроби огромные: корень рядом с 1/x не роняет поиск', () => {
  for (const [a, b, want] of [['sqrt(x)', '1/x', [[1, 1]]], ['sqrt(abs(x))', '1/x^3', [[1, 1]]], ['sqrt(x)', '8/x', [[4, 2]]], ['1/sqrt(x)', 'x', [[1, 1]]]]) {
    for (const [p, q] of [[a, b], [b, a]]) sameSet(P.meet(line(p), line(q), BOX, SIZE).points, want, `${p} и ${q}`);
  }
});

test('точные дроби отмечены точными, остальное нет', () => {
  const at = (a, b) => P.meet(line(a), line(b), BOX, SIZE).points.map((p) => p.exact);
  assert.deepEqual(at('x^2', 'x'), [true, true]);
  assert.deepEqual(at('x^2', '2'), [false, false]);
  assert.deepEqual(at('sqrt(x)', 'x-2'), [true]);
  assert.deepEqual(at('x/3', '1/7'), [false]); // 3/7 десятичной дробью не записать
});

test('касание отличается от промаха и от двух близких корней', () => {
  for (const [shift, count] of [['0', 1], ['0.00000000000001', 0], ['-0.00000001', 2], ['-0.0001', 2], ['0.0001', 0]]) {
    assert.equal(P.meet(line(`x^2+${shift}`), line('0'), BOX, SIZE).points.length, count, shift);
    assert.equal(P.meet(line(`(x-1)^2+${shift}`), line('0'), BOX, SIZE).points.length, count, shift);
  }
  assert.equal(P.meet(line('x^2+y^2=4'), line('y=2.000001'), BOX, SIZE).points.length, 0);
  assert.equal(P.meet(line('x^2+y^2=4'), line('(x-3.0001)^2+y^2=1'), BOX, SIZE).points.length, 0);
  assert.equal(P.meet(line('x^2+y^2=4'), line('(x-2.999)^2+y^2=1'), BOX, SIZE).points.length, 2);
});

test('бесконечно много точек: только видимые, и об этом сказано', () => {
  assert.equal(P.meet(line('sin(50x)'), line('0'), BOX, SIZE).many, true);
  assert.equal(P.meet(line('sin(1/x)'), line('0'), BOX, SIZE).many, true);
  assert.equal(P.meet(line('sin(x)'), line('0'), BOX, SIZE).many, false);
});

test('градусы и ползунки', () => {
  const box = { x0: -400, x1: 400, y0: -3, y1: 3 };
  sameSet(P.meet(line('sin(x)', {}, 'deg'), line('1/2', {}, 'deg'), box, 0.8).points, [-330, -210, 30, 150, 390].map((x) => [x, 0.5]), 'sin x = 1/2 в градусах');
  sameSet(P.meet(line('a*x^2', { a: 2 }), line('k', { k: 8 }), { ...BOX, y1: 9 }, SIZE).points, [[-2, 8], [2, 8]], 'a x² = k');
  assert.equal(line('a*y=x+1', { a: 0 }).kind, 'xs'); // множитель y стал нулём: прямая x = −1
  assert.equal(line('a*y=x+1', { a: 2 }).kind, 'fx');
});

test('случайные многочлены с известными корнями', () => {
  // q(x) + c·∏(x − r)^m против q(x): множители перемножены здесь, программа видит только коэффициенты
  const times = (a, b) => a.reduce((s, x, i) => { b.forEach((y, j) => { s[i + j] = (s[i + j] ?? 0) + x * y; }); return s; }, []);
  const show = (c) => c.map((v, i) => `${v < 0 ? '-' : '+'}${Math.abs(v)}*x^${i}`).join('').replace(/^\+/, '') || '0';
  check({
    seed: 180000, count: 250, show: ({ a, b }) => `${a} и ${b}`,
    make(r) {
      const roots = [...new Set(Array.from({ length: r.int(0, 4) }, () => r.int(-19, 19)))], power = roots.map(() => (r.chance(0.25) ? 2 : 1));
      const c = r.pick([1, -1, 2, -3]), q = Array.from({ length: r.int(1, 3) }, () => r.int(-3, 3));
      let p = [c]; // корни r/2: множители 2x − r
      roots.forEach((v, i) => { for (let k = 0; k < power[i]; k++) p = times(p, [-v, 2]); });
      const sum = Array.from({ length: Math.max(p.length, q.length) }, (_, i) => (p[i] ?? 0) + (q[i] ?? 0));
      return { a: show(sum), b: show(q), want: roots.map((v) => [v / 2, q.reduce((s, k, i) => s + k * (v / 2) ** i, 0)]) };
    },
    test({ a, b, want }) {
      const box = { x0: -10, x1: 10, y0: -1000, y1: 1000 };
      sameSet(P.meet(line(a), line(b), box, 0.02).points, want, `${a} и ${b}`);
      sameSet(P.meet(line(b), line(a), BOX, 0.02).points, want.filter(([, y]) => Math.abs(y) <= 6), `${a} и ${b} в узкой области`);
    },
  });
});

test('случайные окружности и прямые', () => {
  check({
    seed: 181000, count: 200, show: ({ a, b }) => `${a} и ${b}`,
    make(r) {
      const p = r.int(-4, 4), q = r.int(-3, 3), R2 = r.int(1, 9), circle = (x, y, s) => `(x-(${x}))^2+(y-(${y}))^2=${s}`, a = circle(p, q, R2);
      if (r.chance(0.5)) { // прямая A x + B y = C
        const A = r.int(-3, 3), B = A ? r.int(-3, 3) : 1, C = r.int(-8, 8), n = A * A + B * B, d = C - A * p - B * q, D = R2 * n - d * d;
        const foot = [p + (A * d) / n, q + (B * d) / n], h = Math.sqrt(Math.max(D, 0)) / n;
        return { a, b: `${A}x+(${B})*y=${C}`, want: D < 0 ? [] : D ? [[foot[0] - B * h, foot[1] + A * h], [foot[0] + B * h, foot[1] - A * h]] : [foot] };
      }
      const u = p + r.int(1, 4), v = q + r.int(-2, 2), S2 = r.int(1, 9), dx = u - p, dy = v - q, n = dx * dx + dy * dy, t = (n + R2 - S2) / 2, D = R2 * n - t * t;
      const foot = [p + (dx * t) / n, q + (dy * t) / n], h = Math.sqrt(Math.max(D, 0)) / n;
      return { a, b: circle(u, v, S2), want: D < 0 ? [] : D ? [[foot[0] - dy * h, foot[1] + dx * h], [foot[0] + dy * h, foot[1] - dx * h]] : [foot] };
    },
    test: ({ a, b, want }) => { sameSet(P.meet(line(a), line(b), { x0: -12, x1: 12, y0: -9, y1: 9 }, 0.02).points, want, `${a} и ${b}`); },
  });
});

test('случайные синусоиды, дроби и корни', () => {
  check({
    seed: 182000, count: 200, show: ({ a, b }) => `${a} и ${b}`,
    make(r) {
      const k = r.int(1, 5), s = r.int(-3, 3), c = r.int(-4, 4);
      const want = [];
      switch (r.int(0, 3)) {
        case 0: { // sin(kx + s) = c/4
          for (let n = -30; n <= 30; n++) for (const u of Math.abs(c) === 4 ? [Math.asin(c / 4)] : [Math.asin(c / 4), Math.PI - Math.asin(c / 4)]) { const x = (u + 2 * Math.PI * n - s) / k; if (Math.abs(x) <= 10) want.push([x, c / 4]); }
          return { a: `sin(${k}x+(${s}))`, b: `${c}/4`, want };
        }
        case 1: { // k/(x − s) = c: полюс в s
          if (c) want.push([s + k / c, c]);
          return { a: `${k}/(x-(${s}))`, b: `${c}`, want };
        }
        case 2: { // √(k(x − s)) = c
          if (c >= 0 && s + (c * c) / k <= 10) want.push([s + (c * c) / k, c]);
          return { a: `sqrt(${k}*(x-(${s})))`, b: `${c}`, want };
        }
        default: { // k·│x − s│ = c
          if (c >= 0) want.push([s - c / k, c]);
          if (c > 0) want.push([s + c / k, c]);
          return { a: `${k}*abs(x-(${s}))`, b: `${c}`, want };
        }
      }
    },
    test: ({ a, b, want }) => { sameSet(P.meet(line(a), line(b), BOX, SIZE).points, want, `${a} и ${b}`); },
  });
});

test('вершины', () => {
  for (const [s, want] of PEAKS) {
    const { points } = P.peaks(line(s), BOX, SIZE);
    sameSet(points, want, s);
    for (const [x, , type] of want) assert.equal(points.find((p) => near(p.x, x)).type, type, `${s} в ${x}`);
  }
});

test('касательная', () => {
  assert.deepEqual(P.tangent(line('x^2'), 1), { x: 1, y: 1, slope: 2, shift: -1, exact: true });
  assert.equal(P.tangent(line('abs(x)'), 0), null);
  assert.equal(P.tangent(line('1/x'), 0), null);
  assert.equal(P.tangent(line('sqrt(x)'), 0), null); // касательная вертикальна
  assert.equal(P.tangent(line('x^2+y^2=1'), 0), null);
  const deg = P.tangent(line('sin(x)', {}, 'deg'), 0);
  assert.ok(near(deg.slope, Math.PI / 180));
});

test('площадь: делится в точках пересечения, у полюса её нет', () => {
  for (const [f, g, from, to, size, signed] of AREAS) {
    const r = P.area(line(f), g && line(g), from, to), name = `${f}, ${g}, ${from}…${to}`;
    if (size === null) { assert.equal(r, null, name); continue; }
    assert.ok(r && near(r.size, size) && near(r.signed, signed), `${name}: ${JSON.stringify(r)}`);
  }
});

test('точные значения из решателя', () => {
  const exact = (a, b, box = BOX, angle = 'rad') => {
    const models = [a, b].map((s) => G.classify(parse(s), angle));
    const { points } = P.meet(...models.map((m) => G.fix(m)), box, SIZE), solved = Calc.engine.solve(P.exactly(...models, {}), { angle });
    const r = P.match(points, solved, models.map((m) => G.fix(m)), box, SIZE, angle);
    return { ...r, text: r.points.map((p) => (p.exactX && p.exactY ? `${Calc.core.print(p.exactX)}; ${Calc.core.print(p.exactY)}` : '')) };
  };
  assert.deepEqual(exact('x^2', '2').text, ['-sqrt(2); 2', 'sqrt(2); 2']);
  assert.deepEqual(exact('x^2+y^2=4', 'x=1').text, ['1; -sqrt(3)', '1; sqrt(3)']);
  const wave = exact('sin(x)', '1/2');
  assert.equal(wave.infinite, true);
  assert.equal(wave.points.length, 7);
  assert.ok(wave.text.filter(Boolean).length >= 5, wave.text.join(' | '));
  const far = exact('x^2', '400'); // точки за краем поля решатель знает, поле нет
  assert.equal(far.points.length, 0);
  assert.deepEqual(far.extra.map((p) => [p.x, p.y]).sort((p, q) => p[0] - q[0]), [[-20, 400], [20, 400]]);
});

test('«Показать всё» охватывает точки', () => {
  const inside = (list, pts) => { const b = P.extent(list.map((s) => line(s))); assert.ok(b, list.join()); for (const [x, y] of pts) assert.ok(x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1, `${list}: ${JSON.stringify(b)}`); };
  inside(['x^2-2x-8'], [[-2, 0], [4, 0], [1, -9]]);
  inside(['x^2+y^2=400', 'y=x'], [[-14.2, -14.2], [14.2, 14.2], [20, 0], [0, 20]]);
  inside(['100sin(x)'], [[Math.PI / 2, 100], [-Math.PI / 2, -100]]);
  assert.equal(P.extent([line('1/x')]), null);
});

test('один поиск не держит страницу', () => {
  for (const [a, b] of [['sin(x)^2+cos(x)^2', '1'], ['sin(x*y)=0', 'x^2+y^2=9'], ['tan(20x)', 'x'], ['sin(1/x)', 'x']]) {
    const [, ms] = timed(() => P.meet(line(a), line(b), BOX, SIZE));
    assert.ok(ms < 1500, `${a} и ${b}: ${ms} мс`);
  }
});
