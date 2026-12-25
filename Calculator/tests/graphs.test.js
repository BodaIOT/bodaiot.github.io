'use strict';
// «Графики» без экрана: что значит строка, ползунки, поле и сетка, линии с разрывами, сохранение, связь с калькулятором.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { rng } = require('./gen/random.js');
const { parse } = Calc.core;
const G = Calc.tools.graphs, F = Calc.editor.formula;
const rowsOf = (s) => (s.includes(';') || s.startsWith('f(x)=') ? [[...s]] : F.fromAst(parse(s)));
const read = (s, angle) => G.read(rowsOf(s), angle);
const line = (s, values, angle) => G.fix(read(s, angle), values);
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e * Math.max(1, Math.abs(b));
const BOX = { x0: -10, x1: 10, y0: -6, y1: 6 };
const draw = (s, values, box = BOX) => {
  const m = line(s, values), c = G.curve.compile(m);
  if (m.kind === 'xs' || m.kind === 'ys') Object.assign(c, G.points.places(m));
  return G.curve.draw(c, box, 1000, 600);
};

test('что нарисует строка', () => {
  for (const [s, kind, more = {}] of [
    ['x^2', 'fx'], ['5', 'fx'], ['y=x^2', 'fx'], ['x^2=y', 'fx'], ['f(x)=x+1', 'fx'], ['2x+3y=6', 'fx'], ['y-x=0', 'fx'], ['x=y^2', 'gy'], ['x=2', 'gy'], ['y=3', 'fx'], ['x+y^2=1', 'gy'],
    ['x^2+y^2=4', 'curve'], ['x*y=1', 'curve'], ['x^2-y^2=1', 'curve'], ['sin(x)=sin(y)', 'curve'], ['x^2-4=0', 'xs'], ['y^2=4', 'ys'], ['2x=4', 'xs'],
    ['y<x^2', 'fx', { op: '<', strict: true }], ['x^2+y^2<=4', 'curve', { op: '<=', strict: false }], ['x>2', 'gy', { op: '>', strict: true }], ['x^2>=4', 'xs', { op: '>=', strict: false }],
    ['(1;2)', 'point', { free: true }], ['(-1.5;2)', 'point', { free: true }], ['(π;2)', 'point', { free: false }], ['(a;b)', 'point', { free: false }],
  ]) {
    const m = read(s);
    assert.equal(m.state, 'ok', `${s}: ${m.error}`);
    assert.equal(m.kind, kind, s);
    if ('op' in more) assert.deepEqual(m.region, more, s); else assert.equal(m.region, undefined, s);
    if ('free' in more) assert.equal(m.free, more.free, s);
  }
});

test('что нарисовать нельзя: понятная ошибка, и у каждой есть текст', () => {
  assert.equal(G.read([[]]).state, 'empty');
  for (const [s, error] of [['(1;2;3)', 'point'], ['1;2', 'point'], ['(x;2)', 'pointLetters'], ['(;)', 'incomplete'], ['x*y', 'noEquals'], ['a=2', 'noXY'], ['2=2', 'noXY']]) {
    assert.deepEqual(read(s), { state: 'error', error }, s);
  }
  assert.equal(G.read([['x', '+']]).error, 'incomplete');
  assert.equal(read('int(x^2,x)').error, 'calculus');
  for (const lang of ['ru', 'en']) for (const e of ['incomplete', 'unsupported', 'calculus', 'point', 'pointLetters', 'noEquals', 'noXY']) assert.ok(Calc.i18n.words[lang].graphs.errors[e], `${lang} ${e}`);
});

test('буквы и ползунки', () => {
  assert.deepEqual(read('y=a*x^2+b').letters, ['a', 'b']);
  assert.deepEqual(read('(a;b)').letters, ['a', 'b']);
  assert.deepEqual(read('x^2+y^2=r^2').letters, ['r']);
  assert.deepEqual(read('y=e*x+pi').letters, []);
  assert.deepEqual(line('y=a*x', { a: 0.1 }).letters, []);
  assert.equal(G.curve.compile(line('y=a*x^2', { a: 2 })).f(3), 18);
  assert.equal(G.curve.compile(line('sin(x)', {}, 'deg')).f(90), 1);
  const m = G.fix(read('a*sin(x)', 'deg'), { a: 2 });
  assert.ok(near(G.curve.compile(m).f(90), 2));
});

test('ползунок держится границ и шага', () => {
  assert.deepEqual(G.limit({ value: 0.30000000000000004, min: -5, max: 5, step: 0.1 }), { value: 0.3, min: -5, max: 5, step: 0.1 });
  assert.equal(G.limit({ value: 99, min: 0, max: 10, step: 3 }).value, 9); // деления 0, 3, 6, 9: до 10 шаг не достаёт
  assert.equal(G.limit({ value: 1, min: 5, max: -5, step: 1 }).min, -5);
  assert.equal(G.limit({ value: 1, min: 2, max: 2, step: 1 }).max, 3);
  assert.equal(Object.is(G.limit({ value: -0.01, min: -5, max: 5, step: 0.1 }).value, 0), true);
  const r = rng(7);
  for (let i = 0; i < 500; i++) {
    const s = G.limit({ value: r.real(-50, 50), min: r.int(-20, 20), max: r.int(-20, 20), step: r.pick([0.01, 0.1, 0.25, 1, 3]) });
    assert.ok(s.value >= s.min && s.value <= s.max && s.min < s.max, JSON.stringify(s));
    const k = (s.value - s.min) / s.step;
    assert.ok(Math.abs(k - Math.round(k)) < 1e-6 || s.value === s.max, JSON.stringify(s));
  }
});

test('поле: точка под курсором не двигается, прямоугольник помещается', () => {
  const v = { x: 1, y: -2, sx: 50, sy: 50 }, at = { x: 100, y: 80 }, where = (u) => [u.x + (at.x - 400) / u.sx, u.y + (300 - at.y) / u.sy];
  const next = G.zoom(v, 1.7, at, 800, 600);
  where(v).forEach((c, i) => assert.ok(near(c, where(next)[i], 1e-12)));
  assert.ok(near(next.sx, 85));
  for (let k = 0, u = v; k < 200; k++) { u = G.zoom(u, 1.5, at, 800, 600); assert.ok([u.x, u.y, u.sx, u.sy].every(Number.isFinite) && u.sx <= 1e7); }
  for (const [w, h] of [[800, 600], [360, 300], [300, 250]]) {
    for (const r of [{ x0: -2, x1: 4, y0: -9, y1: 0 }, { x0: 0, x1: 1000, y0: 0, y1: 1 }]) {
      const b = G.box(G.fit(r, w, h), w, h);
      assert.ok(b.x0 < r.x0 && b.x1 > r.x1 && b.y0 < r.y0 && b.y1 > r.y1);
    }
    assert.ok(G.square(G.home(w, h)));
  }
});

test('шаг сетки 1, 2, 5 и не чаще подписей', () => {
  for (let s = 1e-6; s < 1e7; s *= 1.37) {
    const { major, minor } = G.step(s), lead = Number(major.toExponential().split('e')[0]);
    assert.ok([1, 2, 5].includes(lead), String(major));
    assert.ok(major * s >= 61.9 && major * s < 62 * 2.6, `${s}: ${major}`);
    assert.ok([4, 5].includes(Math.round(major / minor)));
  }
  assert.deepEqual(G.ticks(-0.25, 0.35, 0.1), [-0.2, -0.1, 0, 0.1, 0.2, 0.3]);
});

test('числа на экране', () => {
  assert.equal(G.text(-1.5), '−1,5');
  assert.equal(G.text(1 / 3), '0,333333');
  assert.equal(G.text(12345.678), '12345,68');
  assert.equal(G.text(0), '0');
  assert.equal(G.text(1.5e9), '1,5·10⁹');
  assert.equal(G.text(-2e-7), '−2·10⁻⁷');
  assert.equal(G.value('-1,5'), -1.5);
  assert.equal(G.value('ab'), undefined);
});

const breaks = (s) => draw(s).lines.map((l) => [l[0], l.at(-1)]);
test('разрывы не соединены, края области определения дорисованы', () => {
  for (const [s, count] of [['tan(x)', 7], ['1/x', 2], ['sign(x)', 2], ['x^2', 1], ['tan(20x)', 129], ['1000000x', 1], ['e^(5x)', 1]]) assert.equal(draw(s).lines.length, count, s);
  // соседние точки одного куска не прыгают через всё поле
  for (const s of ['tan(x)', '1/x', 'sign(x)', '1/(x-1)', '1/sin(3x)']) for (const l of draw(s).lines) l.forEach((p, i) => i && assert.ok(!(p[1] > 6 && l[i - 1][1] < -6) && !(p[1] < -6 && l[i - 1][1] > 6), s));
  const [[root]] = breaks('sqrt(x)');
  assert.ok(Math.abs(root[0]) < 1e-9 && Math.abs(root[1]) < 1e-4);
  const [[l, r]] = breaks('sqrt(4-x^2)');
  assert.ok(near(l[0], -2) && near(r[0], 2) && Math.abs(l[1]) < 1e-3 && Math.abs(r[1]) < 1e-3);
  assert.ok(breaks('ln(x)')[0][0][1] < -6); // логарифм уходит за край
  assert.equal(draw('sqrt(-1-x^2)').lines.length, 0);
});

test('точки линий лежат на линиях', () => {
  for (const s of ['x^2+y^2=4', 'x*y=1', 'y^2=x^3-x', 'x^2/9-y^2=1', 'x^2=y^2']) {
    const zero = G.curve.compile(line(s)).zero, { lines } = draw(s);
    assert.ok(lines.length, s);
    for (const l of lines) for (const [x, y] of l) assert.ok(Math.abs(zero(x, y)) < 0.05, `${s}: ${x}, ${y}`);
  }
  assert.equal(draw('x^2+y^2=4').lines.length, 1);
  assert.equal(draw('1/(x-y)=1').lines.length, 1); // полюс x = y не нарисован
  assert.equal(draw('x^2+y^2=-1').lines.length, 0);
  assert.deepEqual(G.curve.dots(G.curve.compile(line('(x-1)^2+(y-2)^2=0')).zero, BOX), [[1, 2]]);
  assert.deepEqual(G.curve.dots(G.curve.compile(line('x^2+y^2=-1')).zero, BOX), []);
  assert.deepEqual(draw('x^2-4=0').lines.map((l) => l[0][0]), [-2, 2]);
});

// Лежит ли точка в закрашенном: правило чётности по всем контурам
const covered = (fill, x, y) => fill.reduce((n, path) => {
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) { const [a, b] = path[i], [c, d] = path[j]; if ((b > y) !== (d > y) && x < ((c - a) * (y - b)) / (d - b) + a) n++; }
  return n;
}, 0) % 2 === 1;
test('закрашено ровно то, где неравенство верно', () => {
  const r = rng(5);
  for (const s of ['y<x^2', 'x^2+y^2<=4', 'x^2+y^2>4', '2x+3y>6', 'x>2', 'x^2>4', '1/x<1', 'x*y>1', 'y>1/x', 'y<sqrt(x)', 'x<y^2', 'y^2<4', 'abs(x)+abs(y)<3', '-y<x']) {
    const holds = Calc.core.numeric.holds, { fill } = draw(s), ast = parse(s);
    let count = 0;
    for (let i = 0; i < 400; i++) {
      const x = r.real(-9.9, 9.9), y = r.real(-5.9, 5.9), at = (dx, dy) => holds(ast, { x: x + dx, y: y + dy });
      const want = at(0, 0);
      if ([[0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05]].some(([a, b]) => at(a, b) !== want)) continue; // у самой границы не спорим
      count++;
      assert.equal(covered(fill, x, y), !!want, `${s} в (${x}; ${y})`);
    }
    assert.ok(count > 200, s);
  }
});

test('сохранение: круг туда и обратно, порча ничего не ломает', () => {
  const good = { items: [{ id: 3, rows: [['x', { t: 'pow', n: ['2'] }]], color: 2, hidden: true }, { id: 5, rows: [['x']], color: 0, hidden: false }], sliders: { a: { value: 2, min: 0, max: 4, step: 0.5 } }, view: { x: 1, y: 2, sx: 30, sy: 30 }, tangent: { id: 5, x: 1 }, area: { id: 5, other: 3, from: 0, to: 1 } };
  assert.deepEqual(G.clean(JSON.parse(JSON.stringify(good))), good);
  const empty = G.start();
  for (const v of [undefined, null, 5, 'x', [], {}, { items: 5 }, { items: [null, 1, {}, { rows: 'x' }, { rows: [[{ t: 'pow' }]] }, { rows: [[]] }, { rows: [['?']] }] }, { sliders: [] }, { sliders: { a: null, b: { value: 'x' }, '<b>': good.sliders.a } }, { view: { x: NaN, y: 0, sx: 1, sy: 1 } }, { view: { x: 0, y: 0, sx: 0, sy: 1 } }, { tangent: { id: 9, x: 0 } }, { area: 7 }]) {
    assert.deepEqual(G.clean(v), empty, JSON.stringify(v));
  }
  const many = G.clean({ items: Array.from({ length: 50 }, () => ({ id: 1, rows: [['x']], color: 99 })) });
  assert.equal(many.items.length, G.MOST);
  assert.equal(new Set(many.items.map((i) => i.id)).size, G.MOST);
  assert.ok(many.items.every((i) => i.color >= 0 && i.color < G.COLORS));
  // случайная порча: значение на случайном пути заменено мусором
  const r = rng(11), junk = [null, -1, NaN, 'x', [], {}, 1e300, true, undefined];
  for (let i = 0; i < 1500; i++) {
    const copy = structuredClone(good);
    for (let k = r.int(1, 4); k > 0; k--) { let o = copy; for (;;) { const keys = Object.keys(o); if (!keys.length) break; const key = r.pick(keys); if (typeof o[key] === 'object' && o[key] && r.chance(0.8)) { o = o[key]; continue; } o[key] = r.pick(junk); break; } }
    const s = G.clean(copy);
    assert.deepEqual(G.clean(structuredClone(s)), s);
    for (const item of s.items) { const m = G.read(item.rows); if (m.state === 'ok') G.fix(m, {}); }
  }
});

test('цвет новой строки: наименее занятый', () => {
  assert.equal(G.freeColor([]), 0);
  assert.equal(G.freeColor([{ color: 0 }, { color: 2 }]), 1);
  assert.equal(G.freeColor(Array.from({ length: G.COLORS }, (_, color) => ({ color }))), 0);
});

test('из калькулятора', () => {
  const from = (...s) => G.fromInput(s.map((r) => F.fromAst(parse(r))[0]), 'rad').map((rows) => Calc.core.print(F.read(rows).ast));
  assert.deepEqual(from('x^2'), ['x^2']);
  assert.deepEqual(from('x^2=2x+1'), ['y=x^2', 'y=2x+1'].map((s) => Calc.core.print(parse(s))));
  assert.deepEqual(from('x^2-4=0'), ['y=x^2-4'].map((s) => Calc.core.print(parse(s))));
  assert.equal(from('x+y=3', 'x-y=1').length, 2);
  assert.equal(from('x^2+y^2=4').length, 1);
  for (const s of [['2+2'], ['a=3'], ['x*y'], ['a+b=1']]) assert.deepEqual(from(...s), [], s.join());
  assert.deepEqual(G.fromInput([['x', '+']], 'rad'), []);
});

test('«;» калькулятору не нужна: ни в клавишах, ни в чтении', () => {
  assert.equal(F.read([[...'(1;2)']]).state !== 'ready', true);
  const ed = Calc.editor.create();
  assert.ok(!Calc.editor.COMMANDS?.includes?.(';'));
  ed.type?.(';');
  assert.deepEqual(ed.rows, [[]]);
});

test('«Вернуть»: удалённое на прежних местах, а сделанное с тех пор остаётся', () => {
  const item = (id, text) => ({ id, rows: [[...text]], color: 0, hidden: false }), ids = (s) => s.items.map((i) => i.id);
  const before = { ...G.start(), items: [item(1, 'x'), item(2, 'a'), item(3, 'b')], sliders: { a: G.slider() }, view: { x: 1, y: 1, sx: 9, sy: 9 }, tangent: { id: 2, x: 1 } };
  const dropped = { ...before, items: [item(1, '7'), item(3, 'b'), item(4, 'x')], view: { x: 5, y: 5, sx: 9, sy: 9 }, tangent: null };
  const back = G.restore(before, dropped);
  assert.deepEqual(ids(back), [1, 2, 3, 4]);
  assert.deepEqual(back.items[0].rows, [['7']]); // правка после удаления не пропала
  assert.equal(back.view.x, 5);
  assert.deepEqual(back.tangent, { id: 2, x: 1 });
  const cleared = G.restore(before, G.start());
  assert.deepEqual(cleared, before);
  assert.deepEqual(ids(G.restore(before, { ...G.start(), items: [item(4, 'x')] })), [1, 2, 3, 4]);
});

// ---- Анализ ----

test('производная и интеграл с переменным пределом рисуются верно и быстро', () => {
  // [строка, что должно получиться, значения букв]: готовые функции, не квадратура
  for (const [s, want, values = {}] of [
    ['y=diff(x^3-3x,x)', (x) => 3 * x * x - 3], ['y=diff(sin(x),x,2)', (x) => -Math.sin(x)], ['y=diff(int(t^2,t,0,x),x)', (x) => x * x], ['y=diff(a*x^2,x)', (x) => 4 * x, { a: 2 }],
    ['y=int(t,t,0,x)', (x) => (x * x) / 2], ['y=int(a*t,t,0,x)', (x) => (3 * x * x) / 2, { a: 3 }], ['y=int(cos(t),t,0,x)', Math.sin], ['y=int(x,x,0,x)', (x) => (x * x) / 2],
    ['y=int(1/t,t,1,x)', (x) => (x > 0 ? Math.log(x) : undefined)], ['y=int(1/t,t,x,-1)', (x) => (x < 0 ? -Math.log(-x) : undefined)], ['y=int(e^t,t,-inf,x)', Math.exp],
    ['y=int(1/sqrt(t),t,0,x)', (x) => (x >= 0 ? 2 * Math.sqrt(x) : undefined)], ['y=int(1/t^2,t,1,x)', (x) => (x > 0 ? 1 - 1 / x : undefined)], ['y=int(t,t,x,x^2)', (x) => (x ** 4 - x * x) / 2],
    ['y=2*int(t,t,0,x)+1', (x) => x * x + 1],
  ]) {
    const start = performance.now(), drawn = draw(s, values), ms = performance.now() - start;
    assert.ok(drawn.lines.length, s);
    assert.ok(ms < 1500, `${s}: ${Math.round(ms)} мс`);
    const { f } = G.curve.compile(line(s, values));
    for (const x of [-7.3, -2.1, -0.4, 0.2, 0.9, 1, 1.7, 5.5, 9.1]) { // те же точки после рисования: накопленная сумма не уползла
      const got = f(x), y = want(x);
      if (y === undefined) assert.equal(got, undefined, `${s}: ${x}`); else assert.ok(got !== undefined && near(got, y, 1e-8), `${s}: ${x}: ${got} вместо ${y}`);
    }
    const again = performance.now();
    draw(s, values);
    assert.ok(performance.now() - again < 400, `${s}: второй кадр`);
  }
});

test('особые точки у интегралов: нули на месте, за полюсом ничего лишнего', () => {
  const zeros = (s) => G.points.meet(line(s), G.points.AXIS.x, { x0: -10, x1: 10, y0: -6, y1: 6 }, 0.02).points.map((p) => p.x);
  for (const [s, want] of [['y=int(1/t,t,1,x)', [1]], ['y=int(1/t,t,x,-1)', [-1]], ['y=int(e^(-t^2),t,0,x)', [0]], ['y=int(sin(t^2),t,0,x)', [0]], ['y=int(ln(t),t,0,x)', [0, Math.E]], ['y=int(t^2-1,t,0,x)', [-Math.sqrt(3), 0, Math.sqrt(3)]], ['y=int(e^t,t,-inf,x)', []]]) {
    const got = zeros(s);
    assert.ok(got.length === want.length && got.every((x, i) => Math.abs(x - want[i]) < 1e-8), `${s}: ${got}`);
  }
});

test('предел и неопределённый интеграл: ошибка в строке, а не сбой', () => {
  for (const s of ['y=lim((1+x/t)^t,t,inf)', 'lim(sin(t)/t,t,x)', 'y=int(x,x)', 'y=x+lim(1/t,t,0)', 'y=diff(x^x,x,11)', 'y<lim(t,t,x)', 'lim(x,x,0)=y']) {
    const m = read(s);
    assert.deepEqual([m.state, m.error], ['error', 'calculus'], s);
  }
  assert.deepEqual(G.fromInput(rowsOf('lim(sin(x)/x,x,0)'), 'rad').length, 0);
});
