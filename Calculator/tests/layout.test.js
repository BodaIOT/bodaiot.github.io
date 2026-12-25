'use strict';
// Раскладка формул: ось, скобки, места курсора и попадание нажатием. Вид на экране — в gallery.html.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { rng } = require('./gen/random.js');
const { layout, answer } = Calc.ui;
const { parse } = Calc.core;
const F = Calc.editor.formula;

const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-6, `${text || ''}: ${a} и ${b}`);
const type = (keys) => { const ed = Calc.editor.create(); for (const k of keys.split(' ')) ed.run(k); return ed; };
const draw = (ed) => layout(ed.rows, { cursor: ed.cursor, active: ed.active() });
const plain = (text, mode = 'answer') => layout(F.fromAst(parse(text), { answer: true }), { mode });
const bars = (b) => b.ops.filter((o) => o.k === 'bar');
const texts = (b) => b.ops.filter((o) => o.k === 'text');
const S = layout.MODES.input.size, AXIS = layout.AXIS;

test('дробные черты, знаки и строка стоят на одной оси', () => {
  const b = layout(type('1 frac 2 right + 3 right = 4 mixed 5 right 6').rows, {});
  assert.equal(bars(b).length, 2);
  for (const bar of bars(b)) near(bar.y, -AXIS * S);
  for (const t of texts(b).filter((o) => '+='.includes(o.v))) assert.equal(t.y, 0);
  near((layout.ASC - layout.DESC) / 2, AXIS, 'строка симметрична относительно оси');
});

test('вложенные дроби и степени не мельче предела', () => {
  for (const text of ['1/(1+1/(1+1/(1+1/(1+1/x))))', '2^(3^(4^(5^x)))', 'x^(1/(1+1/(y^2)))']) {
    for (const mode of ['input', 'answer', 'alt']) {
      const { size } = layout.MODES[mode], small = Math.min(...texts(plain(text, mode)).map((o) => o.s));
      assert.ok(small >= size * 0.6 - 1e-9 && small >= 10.5 - 1e-9, `${text} ${mode}: ${small}`);
    }
  }
});

test('скобки накрывают содержимое, толщина не зависит от высоты', () => {
  const paths = (text) => plain(text).ops.filter((o) => o.k === 'path');
  const span = (p) => { const ys = p.d.flatMap(([, ...n]) => n.filter((_, i) => i % 2)); return Math.max(...ys) - Math.min(...ys); };
  const small = paths('(x+1)^2'), big = paths('(1/x)^2');
  assert.equal(small.length, 2);
  assert.equal(small[0].w, big[0].w);
  assert.ok(span(big[0]) > 1.6 * span(small[0]));
  const inner = plain('1/x'), size = layout.MODES.answer.size;
  assert.ok(span(big[0]) >= inner.a + inner.d - size * 0.2);
  assert.ok(paths('abs(1/x)')[0].d.length === 2, 'модуль — прямые черты');
});

test('степень поднимается по высоте основания', () => {
  const y = (text) => texts(plain(text)).find((o) => o.v === '7').y;
  assert.ok(y('x^7') < 0);
  assert.ok(y('(1/x)^7') < y('x^7') - 10);
});

test('тело lim и d/dx в скобках, только если это сумма', () => {
  const count = (text) => plain(text).ops.filter((o) => o.k === 'path').length;
  assert.equal(count('lim(x+1,x,0)'), 2);
  assert.equal(count('lim(x,x,0)'), 0);
  assert.equal(count('lim((1+x)^2,x,0)'), 2);
  assert.equal(count('diff(x+1,x)'), 2);
  assert.equal(count('diff(x*y,x)'), 0);
});

test('пустые места: активное с пунктиром, остальные из точек', () => {
  const dashes = (b) => b.ops.filter((o) => o.dash).map((o) => o.dash);
  assert.deepEqual(dashes(draw(type('frac'))), ['2 2', '1 1']);
  assert.deepEqual(dashes(draw(type('x paren'))), ['2 2']);
  assert.deepEqual(dashes(draw(type('2 +'))), [], 'после знака только курсор');
  assert.deepEqual(dashes(draw(type('pow'))), ['2 2', '1 1'], 'нет основания');
  assert.deepEqual(dashes(draw(type('x + 5'))), [], 'под набранным черты нет');
  assert.deepEqual(dashes(draw(type('x = - 5 left left'))), [], 'перед знаком числа пустого места нет');
  assert.deepEqual(dashes(layout([['x'], []], {})), ['1 1'], 'пустая строка системы');
});

test('курсор: один, не выше и не ниже своей строки, поля не меняют остальное', () => {
  const ed = type('5 frac x right = 3 2 frac 4 8 2 8');
  const b = draw(ed);
  assert.equal(b.ops.filter((o) => o.k === 'caret').length, 1);
  assert.ok(b.caret.y >= -b.a && b.caret.y + b.caret.h <= b.d + 1e-9);
  near(b.caret.h, (layout.ASC + layout.DESC) * S);
  const still = layout(ed.rows, {});
  near(b.w - still.w, 4, 'по 2 px с каждой стороны операнда');
  assert.equal(still.caret, null);
  assert.equal(layout([[]], { cursor: { path: [0], pos: 0 } }).carets.length, 1);
});

test('система: строки друг под другом, фигурная скобка одна', () => {
  const b = draw(type('5 frac x right = 3 enter y = 1 enter z = 2'));
  assert.equal(b.lines.length, 3);
  for (let i = 1; i < 3; i++) assert.ok(b.lines[i].top > b.lines[i - 1].bottom + 5);
  assert.equal(b.ops.filter((o) => o.c === 'brace').length, 1);
});

test('нажатие: рядом со знаком, за краем строки, в числитель и знаменатель', () => {
  const b = draw(type('5 frac x right = 3 2 frac 4 8 2 8 enter y = 3 4 3 + x'));
  const at = (path, pos) => b.carets.find((c) => c.path.join() === path.join() && c.pos === pos);
  const mid = (p, q) => layout.hit(b, (p.x * 2 + q.x) / 3, p.y - p.a / 3);
  assert.deepEqual(mid(at([0, 2, 'den'], 1), at([0, 2, 'den'], 2)), { path: [0, 2, 'den'], pos: 1 });
  assert.deepEqual(mid(at([0, 2, 'num'], 1), at([0, 2, 'num'], 0)), { path: [0, 2, 'num'], pos: 1 });
  assert.deepEqual(layout.hit(b, 5000, 0), { path: [0], pos: 3 });
  assert.deepEqual(layout.hit(b, 5000, 5000), { path: [1], pos: 7 });
  assert.deepEqual(layout.hit(b, -50, 5000), { path: [1], pos: 0 });
});

test('случайный ввод: рисуется всё, в каждое место можно попасть нажатием', () => {
  const r = rng(707), commands = Calc.editor.commands.filter((c) => c !== 'clear' && c !== 'enter');
  const cases = 400 * (Number(process.env.CALC_CASES) || 1);
  for (let n = 0; n < cases; n++) {
    const ed = Calc.editor.create(), keys = [];
    for (let i = 0; i < 25; i++) { const k = r.pick(commands); keys.push(k); ed.run(k); }
    const b = draw(ed), name = keys.join(' ');
    for (const v of [b.w, b.a, b.d, ...b.ops.flatMap((o) => (o.k === 'path' ? o.d.flatMap(([, ...x]) => x) : [o.x, o.y]))]) assert.ok(Number.isFinite(v), name);
    assert.equal(b.ops.filter((o) => o.k === 'caret').length, 1, name);
    // места курсора — ровно те, что обходит стрелка вправо
    const seen = new Set(), id = (c) => c.path.join('/') + ':' + c.pos;
    ed.run('home');
    for (let last = ''; id(ed.cursor) !== last; ed.run('right')) { last = id(ed.cursor); seen.add(last); }
    assert.deepEqual(new Set(b.carets.map(id)), seen, name);
    for (const c of b.carets) {
      const got = layout.hit(b, c.x, c.y);
      const there = b.carets.find((k) => id(k) === id(got));
      assert.ok(id(got) === id(c) || Math.abs(there.x - c.x) < 1.5 || c.x >= b.lines[0].right || c.x <= b.lines[0].left, `${name}: ${id(c)} → ${id(got)}`);
      assert.ok(ed.setCursor(got.path, got.pos), name);
    }
  }
});

// ---- Состав ответа ----

const say = (text, options) => {
  const ast = parse(text), v = answer(Calc.engine.solve(ast, options));
  const line = (parts) => parts.map((p) => p.label || p.text).join(' ');
  for (const parts of [...v.main, ...v.notes, ...v.alt]) for (const p of parts) if (p.row) layout([p.row], { mode: 'answer' });
  return [v.main.map(line), v.notes.map(line), v.alt.map(line)].map((l) => l.join(' | ')).join(' # ').replace(/( # )+$/, '');
};

test('ответ словами и формулами', () => {
  for (const [text, want] of [
    ['5/x=32/4828', 'x = 754,375 #  # x = 6035/8 x = 754 3/8'],
    ['5/x=32/4828;y=343+x', '(x; y) = (754,375; 1097,375) #  # (x; y) = (6035/8; 8779/8) (x; y) = (754 3/8; 1097 3/8)'],
    ['x^2=4;y^2=9', '(x; y) = (−2; −3) | (x; y) = (−2; 3) | (x; y) = (2; −3) | (x; y) = (2; 3)'],
    ['x^3-2x-5=0', 'x ≈ 2,094551'],
    ['x^2+1=0', 'Нет действительных решений #  # x = −i x = i'],
    ['x+y=1;x+y=2', 'Нет решений'],
    ['x+y=1;2x+2y=2', '(x; y) = (1−y; y) # y — любое число'],
    ['x+y+z=3;x+y=2', '(x; y; z) = (2−y; y; 1) # y — любое число'],
    ['x^2+y^2=1;x=x', '(x; y) = (−sqrt(1−y^2); y) | (x; y) = (sqrt(1−y^2); y) # y — любое число, при котором ответ имеет смысл'],
    ['x+y=1;x>0', '(x; y) = (1−y; y) # при y < 1'],
    ['a*x+b=0', 'x = −b/a # при a ≠ 0'],
    ['sin(x)=0', 'x = π·k k ∈ ℤ'],
    ['sqrt(x)*sin(x)=0', 'x = π·k k ∈ ℤ k ≥ 0'],
    ['sin(x)=1/2;cos(y)=0', '(x; y) = (π/6+2·π·k; π/2+π·n) k, n ∈ ℤ | (x; y) = (5·π/6+2·π·k; π/2+π·n) k, n ∈ ℤ'],
    ['abs(x)=x', 'x ≥ 0 #  # [0; +∞)'],
    ['x^2>4', 'x < −2 или x > 2 #  # (−∞; −2) ∪ (2; +∞)'],
    ['x>=-2;x<=1', '−2 ≤ x ≤ 1 #  # [−2; 1]'],
    ['x^2-2>0', 'x < −sqrt(2) или x > sqrt(2) #  # (−∞; −sqrt(2)) ∪ (sqrt(2); +∞) | x < ≈ −1,414214 или x > ≈ 1,414214'],
    ['x/x=1', 'x — любое число | x ≠ 0'],
    ['1/sin(x)=1/sin(x)', 'x — любое число | x ≠ π·k k ∈ ℤ'],
    ['2=2', 'Истина'], ['2+2=5', 'Ложь'], ['3>2', 'Истина'], ['2>3', 'Ложь'], ['2<=2', 'Истина'], ['1=1;2=2', 'Истина'], ['1=1;2=3', 'Ложь'],
    ['x+y=1;1=2', 'Нет решений'], ['0*x=0', 'x — любое число'],
    ['1/0', 'Выражение не определено'], ['sqrt(-4)', 'Выражение не определено #  # 2·i'],
    ['1/2+1/3', '5/6 #  # ≈ 0,833333'], ['5', ''],
    ['int(2x,x)', 'x^2+C C ∈ ℝ'], ['int(int(x,x),x)', 'x^3/6+C_1·x+C_2 C_1, C_2 ∈ ℝ'], ['int(1/x,x,-1,1)', 'Интеграл расходится'], ['int(e^(-x^2),x,0,1)', '≈ 0,746824'],
    ['lim(1/x,x,0)', 'Предел не существует # слева −∞ справа ∞'], ['lim(sin(x),x,inf)', 'Предел не существует'], ['lim(1/x^2,x,0)', '∞'], ['lim(ln(x),x,0)', '−∞'],
    ['lim(e^(a*x),x,inf)', 'при a > 0: ∞ | при a = 0: 1 | при a < 0: 0'], ['int(e^(-a*x),x,0,inf)', 'при a > 0: 1/a | при a ≤ 0: интеграл расходится'],
    ['tan(x)=x', 'x ≈ −7,725252 | x ≈ −4,493409 | x = 0 | x ≈ 4,493409 | x ≈ 7,725252 # Это решения, ближайшие к нулю. Всего их бесконечно много, точной формулы нет | Ровно одно решение в каждом промежутке −π/2+π·k < x < π/2+π·k k ∈ ℤ'],
    ['cos(x)=x/100', 'x ≈ −4,665715 | x ≈ −1,586664 | x ≈ 1,555243 | x ≈ 4,760007 | x ≈ 7,776142 # Это решения, ближайшие к нулю. Всего их очень много, точной формулы нет'],
    ['x*sin(x)>0', '−π−2·π·k < x < −2·π·k или 2·π·k < x < π+2·π·k k ∈ ℤ k ≥ 0 #  # (−π−2·π·k; −2·π·k) ∪ (2·π·k; π+2·π·k) k ∈ ℤ k ≥ 0'],
    ['cos(x^2)=0', 'x = −sqrt(π/2+π·k) k ∈ ℤ k ≥ 0 | x = sqrt(π/2+π·k) k ∈ ℤ k ≥ 0'],
    ['sin(1/x)=0', 'x = 1/(π·k) k ∈ ℤ k ≠ 0'],
    ['abs(sin(x))=sin(x)', '2·π·k ≤ x ≤ π+2·π·k k ∈ ℤ #  # [2·π·k; π+2·π·k] k ∈ ℤ'],
    ['x^5+a*x+1=0', 'Не удалось решить эту задачу'],
    ['abs(x)=x+a', 'при a > 0: x = −a/2 | при a = 0: x ≥ 0 | при a < 0: нет решений'],
    ['abs(x-1)+abs(x)=a', 'при a > 1: x = (1−a)/2 x = (a+1)/2 | при a = 1: 0 ≤ x ≤ 1 | при a < 1: нет решений'],
    ['sqrt(a*x-1)=x+1', 'при a ≥ 2+2·sqrt(2): x = (a−2−sqrt(a^2−4·a−4))/2 x = (a−2+sqrt(a^2−4·a−4))/2 | при −1 < a < 2+2·sqrt(2): нет решений | при a ≤ −1: x = (a−2+sqrt(a^2−4·a−4))/2'],
    ['x^2+a*x+1>0', 'при a ≤ −2 или a ≥ 2: x < (−a−sqrt(a^2−4))/2 или x > (−a+sqrt(a^2−4))/2 | при −2 < a < 2: x — любое число'],
    ['abs(x)>a*x', 'при a ≥ 1: x < 0 | при −1 < a < 1: x — любое число, x ≠ 0 | при a ≤ −1: x > 0'],
    ['a*x+b>c', 'при a > 0: x > (c−b)/a | при a = 0, b > c: x — любое число | при a = 0, b ≤ c: нет решений | при a < 0: x < (c−b)/a'],
    ['x^3+a*x=2', 'при a > −3: x = root(3; 1+sqrt(a^3/27+1))+root(3; 1−sqrt(a^3/27+1)) | при a = −3: x = −1 x = 2 | при a < −3: x = 2·sqrt(−a/3)·cos((arccos((−3/a)·sqrt(−3/a))−4·π)/3) x = 2·sqrt(−a/3)·cos((arccos((−3/a)·sqrt(−3/a))−2·π)/3) x = 2·sqrt(−a/3)·cos(arccos((−3/a)·sqrt(−3/a))/3)'],
    ['sin(x)>1/2', 'π/6+2·π·k < x < 5·π/6+2·π·k k ∈ ℤ #  # (π/6+2·π·k; 5·π/6+2·π·k) k ∈ ℤ'],
    ['x^2+y^2=-1', 'Нет действительных решений'], ['sin(x)=2', 'Нет действительных решений'], ['2^x=-1', 'Нет действительных решений'], ['sin(x)+cos(y)=5;x=y', 'Нет действительных решений'],
    ['sqrt(x)=-1', 'Нет решений'], ['abs(x)=-1', 'Нет решений'], ['x+1=x', 'Нет решений'],
  ]) assert.equal(say(text), want, text);
});

test('в уравнениях главный ответ десятичный, точный в альтернативной форме', () => {
  for (const [text, want, options] of [
    ['16/9=x/89', 'x ≈ 158,222222 #  # x = 1424/9 x = 158 2/9'],
    ['3x=0.5', 'x ≈ 0,166667 #  # x = 1/6'],
    ['x^2=2', 'x ≈ −1,414214 | x ≈ 1,414214 #  # x = −sqrt(2) x = sqrt(2)'],
    ['2x^2-x=0', 'x = 0 | x = 0,5 #  # x = 1/2'],
    ['x+y=1;x-y=1/3', '(x; y) ≈ (0,666667; 0,333333) #  # (x; y) = (2/3; 1/3)'],
    ['x^2-10^7*x+1=0', 'x ≈ 10^(−7) | x ≈ 10000000 #  # x = 5000000−sqrt(24999999999999) x = 5000000+sqrt(24999999999999)'],
    ['x=arcsin(1/3)', 'x ≈ 19,471221 #  # x = arcsin(1/3)', { angle: 'deg' }],
    // корни в шести знаках неразличимы, целые, угол, выражение без уравнения: как было
    ['(x-1)^2=10^(-30)', 'x = 999999999999999/1000000000000000 | x = 1000000000000001/1000000000000000 #  # x ≈ 1 x ≈ 1'],
    ['x^2-5x+6=0', 'x = 2 | x = 3'],
    ['3x=100°', "x = 33°20' #  # x ≈ 33,333333", { angle: 'deg' }],
    ['1/3+1/6', '1/2 #  # 0,5'],
  ]) assert.equal(say(text, options), want, text);
});

test('истина и ложь помечены для цвета, остальное нет', () => {
  const tone = (text) => answer(Calc.engine.solve(parse(text))).main[0][0].tone;
  assert.equal(tone('3>2'), 'yes');
  assert.equal(tone('2+2=5'), 'no');
  for (const text of ['x=x', 'x+1=x', '1/0', 'x=1']) assert.equal(tone(text), undefined, text);
});

test('состояния без решения', () => {
  assert.equal(answer({ kind: 'empty' }).state, 'nothing');
  assert.equal(answer({ kind: 'busy' }).state, 'busy');
  assert.equal(answer({ kind: 'incomplete' }).state, 'warning');
  assert.equal(answer({ kind: 'unsupported' }).state, 'message');
  assert.equal(answer({ kind: 'none', variable: { t: 'sym', name: 'x' }, real: true }).main[0][0].text, 'Нет действительных решений');
});

test('≈ у приближённого корня стоит один раз', () => {
  const r = Calc.engine.solve(parse('x^3-2x-5=0'));
  assert.equal(F.fromAst(r.main[0], { answer: true })[0].filter((c) => c === '≈').length, 1);
  assert.equal(answer(r).main[0][0].row.filter((c) => c === '≈').length, 1);
});

test('каждый эталон рисуется без ошибок', () => {
  const S2 = require('./cases/systems.js'), E = require('./cases/equations.js'), I = require('./cases/inequalities.js'), V = require('./cases/evaluate.js');
  let n = 0;
  for (const list of [S2, E, I, V].flatMap((m) => (Array.isArray(m) ? [m] : Object.values(m)))) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const text = Array.isArray(item) ? item[0] : item.text;
      if (typeof text !== 'string') continue;
      const out = say(text);
      assert.ok(!/undefined|NaN|\[object/.test(out), `${text}: ${out}`);
      n++;
    }
  }
  assert.ok(n > 200, `эталонов ${n}`);
});
