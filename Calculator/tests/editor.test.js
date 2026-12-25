'use strict';
// Редактор: сценарии «клавиши → AST», курсор, удаление, слова, строки, сохранение.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { ast: A, parse, print } = Calc.core;
const { create, formula: F, commands } = Calc.editor;

const press = (keys, ed = create()) => { for (const k of keys.split(' ').filter(Boolean)) ed.run(k); return ed; };
// '→' в набираемом тексте — стрелка вправо
const typed = (text, ed = create()) => {
  for (const c of text) if (c === '→') ed.run('right'); else if (c === '\n') ed.run('enter'); else assert.ok(ed.type(c), c);
  return ed;
};
// Курсор виден как │ в плоской записи: слоты в { }.
function show(ed) {
  const row = (r, path) => {
    const here = JSON.stringify(ed.cursor.path) === JSON.stringify(path);
    const out = r.map((c, i) => (here && ed.cursor.pos === i ? '│' : '') + (typeof c === 'string' ? c
      : (c.name || c.t) + F.slots(c).map((k) => `{${row(c[k], [...path, i, k])}}`).join('')));
    return out.join('') + (here && ed.cursor.pos === r.length ? '│' : '');
  };
  return ed.rows.map((r, i) => row(r, [i])).join(' ; ');
}
const reads = (ed, text, note) => {
  const ast = ed.toAst();
  assert.ok(ast, `${note}: не прочитано, ${show(ed)}`);
  assert.equal(print(ast), print(parse(text)), `${note}: ${show(ed)}`);
  assert.deepEqual(ast, parse(text), note);
};

const SCREENS = [
  ['5 frac x right = 3 2 frac 4 8 2 8', '5/x=32/4828'],
  ['5 frac x right = 3 2 frac 4 8 2 8 enter y = 3 4 3 + x', '5/x=32/4828; y=343+x'],
  ['x = 6 0 3 5 frac 8', 'x=6035/8'],
  ['x = 7 5 4 mixed 3 right 8', 'x=754 3/8'],
  ['x = 7 5 4 . 3 7 5', 'x=754.375'],
];

test('скриншоты: ввод и ответы набираются клавишами', () => {
  for (const [keys, text] of SCREENS) reads(press(keys), text, keys);
  const ed = press(SCREENS[1][0]);
  ed.run('paren'); // последний скриншот: 343+x(□)
  assert.match(show(ed), /343\+x\(│\)$/);
  assert.deepEqual(ed.read(), { state: 'incomplete', ast: null });
});

const SCENARIOS = {
  числа: [
    ['1 2 . 5', '12.5'], ['. 5', '0.5'], ['5 .', '5'], ['2 π', '2pi'], ['- 5', '-5'], ['5 % + 1', '5%+1'], ['5 !', '5!'],
    ['3 ! + 4 !', '3!+4!'], ['2 mixed 3 right 4', '2 3/4'], ['mixed 2 right 3 right 4', '2 3/4'], ['mixed 2 right 3 right 4 right + 1', '2 3/4+1'],
    ['3 frac 4 home 2', '2 3/4'], ['x mixed 2 right 3 right 4', 'x*2 3/4'], ['3 frac 4 right 5', '3/4*5'],
  ],
  дроби: [
    ['1 2 frac 5', '12/5'], ['frac 1 right 2', '1/2'], ['2 x frac 3', '2x/3'], ['3 + 1 2 frac x', '3+12/x'], ['- x frac 2', '-(x/2)'],
    ['( x + 1 ) frac 2', '(x+1)/2'], ['2 * 3 frac 4', '2*(3/4)'], ['x sq frac 2', 'x^2/2'], ['5 ! frac 3', '5!/3'], ['sin x right frac x', 'sin(x)/x'],
    ['x sub 1 right frac 2', 'x_1/2'], ['1 frac 2 right frac 3', '(1/2)/3'], ['1 frac 2 frac 3', '1/(2/3)'], ['x = 1 frac 2', 'x=1/2'],
    ['frac 1 + x right 2 - x', '(1+x)/(2-x)'], ['6 ÷ 2 x', '6÷2x'], ['6 ÷ 2 ÷ 3', '6÷2÷3'], ['6 ÷ - 2', '6÷(-2)'], ['2 frac 3 right x', '2/3*x'],
    ['sqrt 2 right frac 2', 'sqrt(2)/2'], ['2 mixed 1 right 3 right frac 5', '(2 1/3)/5'],
  ],
  степени: [
    ['x sq', 'x^2'], ['x sq + 1', 'x^2+1'], ['1 2 sq', '12^2'], ['2 x sq', '2x^2'], ['x cube', 'x^3'], ['x pow - 2', 'x^(-2)'], ['x pow n + 1 right * 2', 'x^(n+1)*2'],
    ['sq 5', '5^2'], ['pow 2 right x + 1', '2^(x+1)'], ['( x + 1 ) sq', '(x+1)^2'], ['x sq sq', '(x^2)^2'], ['1 frac 2 right sq', '(1/2)^2'],
    ['2 mixed 1 right 2 right sq', '(2 1/2)^2'], ['x pow y pow z', 'x^y^z'], ['- x sq', '-x^2'], ['( - 2 ) sq', '(-2)^2'], ['sin x right sq', 'sin(x)^2'],
    ['5 ! sq', '5!^2'], ['e pow 2 x right - 3 e pow x', 'e^(2x)-3e^x'], ['x sq !', '(x^2)!'], ['x sub 1 right sq', 'x_1^2'], ['abs x right sq', 'abs(x)^2'],
  ],
  функции: [
    ['sin x', 'sin(x)'], ['sin x right + 1', 'sin(x)+1'], ['2 sin x', '2sin(x)'], ['sqrt x + 1', 'sqrt(x+1)'], ['cbrt - 8', 'root(3,-8)'], ['root 4 right x', 'root(4,x)'],
    ['log 2 right 8', 'log(2,8)'], ['log10 1 0 0', 'log(100)'], ['log2 8', 'log(2,8)'], ['ln x right + ln y', 'ln(x)+ln(y)'], ['exp 2 x', 'exp(2x)'], ['sign x', 'sign(x)'],
    ['abs x - 2 right = 5', 'abs(x-2)=5'], ['sin pi/6', 'sin(pi/6)'], ['5 2pi', '5*2*pi'], ['2pi', '2pi'], ['5 pi/2', '5*(pi/2)'], ['x 2pi', 'x*2pi'],
    ['sin 3 0 deg', 'sin(30°)'], ['3 0 deg-m 1 5', "30°15'"], ['deg-s 3 0 right 1 5 right 2 0', '30°15\'20"'], ['deg 9 0', '90°'], ['x deg right + 1', 'x°+1'],
    ['sqrt 2 right sin x', 'sqrt(2)*sin(x)'], ['sub x right 1 2', 'x_12'], ['α + β', 'α+β'], ['x y', 'x*y'], ['x ( x + 1 )', 'x(x+1)'], ['2 ( 3 )', '2*3'], ['A B', 'A*B'],
  ],
  скобки: [
    ['2 * ( 3 + 4', '2*(3+4)'], ['( ( 1 + 2', '1+2'], ['paren x + 1 right sq', '(x+1)^2'], ['paren x + 1 ) sq', '(x+1)^2'], ['( 1 frac x )', '(1/x)'], ['( 1 frac x ) sq', '(1/x)^2'],
    ['sin x ) + 1', 'sin(x)+1'], ['sin ( x + 1 ) frac 2 ) + 1', 'sin((x+1)/2)+1'], ['x + 1 ) home (', '(x+1)'], ['paren sqrt x )', 'sqrt(x)'], ['log 2 right 8 ) + 1', 'log(2,8)+1'],
  ],
  отношения: [
    ['x > 2', 'x>2'], ['x < 2', 'x<2'], ['x ≥ 2', 'x>=2'], ['x ≤ - 2', 'x<=-2'], ['x > = 2', 'x>=2'], ['x < = 2', 'x<=2'], ['= 5 home x', 'x=5'], ['x = - 5', 'x=-5'],
    ['2 * - 3', '2*(-3)'], ['2 + - 3', '2+(-3)'], ['2 - - 3', '2-(-3)'], ['a x sq + b x + c = 0', 'a*x^2+b*x+c=0'],
  ],
  анализ: [
    ['lim x right 0 right sin x right frac x', 'lim(sin(x)/x,x,0)'], ['lim x right ∞ right 1 frac x', 'lim(1/x,x,inf)'], ['lim+ x right 0 right ln x', 'lim(ln(x),x,0,+)'],
    ['lim- x right 0 right 1 frac x', 'lim(1/x,x,0,-)'], ['diff x cube', 'diff(x^3,x)'], ['diff-v y right y sq', 'diff(y^2,y)'], ['diff-n x right 3 right x pow 5', 'diff(x^5,x,3)'],
    ['int x sq right + 1', 'int(x^2,x)+1'], ['int-v t sq right t', 'int(t^2,t)'], ['int-ab 0 right π right sin x right right x', 'int(sin(x),x,0,pi)'], ['diff x sq right sq', '(diff(x^2,x))^2'],
  ],
  системы: [
    ['x + y = 3 enter x - y = 1', 'x+y=3;x-y=1'], ['x = 1 enter', 'x=1'], ['x = 1 enter enter enter', 'x=1'], ['y = 2 home enter x = 1', 'y=2;x=1'],
    ['x = 1 enter z = 3 up enter y = 2', 'x=1;y=2;z=3'], ['x frac 2 enter y = 1', 'x/2;y=1'], ['enter x = 1', 'x=1'],
  ],
};
let count = SCREENS.length;
for (const [name, list] of Object.entries(SCENARIOS)) {
  count += list.length;
  test(`сценарии: ${name}`, () => { for (const [keys, text] of list) reads(press(keys), text, keys); });
}
test('сценариев больше 80', () => assert.ok(count > 80, String(count)));

test('незаконченный ввод и то, что мы не считаем', () => {
  const state = (keys) => press(keys).read().state;
  assert.equal(state(''), 'empty');
  assert.equal(state('enter'), 'empty');
  for (const keys of ['2 +', '= 5', 'x =', '2 *', '- ', '1 . 2 . 3', '.', 'frac', '1 frac', 'sqrt', 'sin', 'x pow', 'sq', 'paren', '2 ÷', '* 2', '2 * * 3', '2 * + 3', ')', 'x )', '( 1 ) )',
    'log 2', 'log right 8', 'mixed', 'mixed 2', 'x mixed', '1 . 5 mixed 3 right 4', '2 mixed x right 4', 'sub', 'x sub', 'e sub 1', 'deg', '!', '%', '5 + !', '3 0 deg-m', 'root right 5',
    'lim', 'lim x right 0', 'lim 2 right 0 right x', 'diff', 'int', 'int x backspace', 'int-v x', 'int-ab 0 right 1 right x', 'sin x = 1', 'x = 1 enter y =', 'x < 2 < ', 'x sub +']) {
    assert.equal(state(keys), 'incomplete', keys);
    assert.equal(press(keys).toAst(), null, keys);
  }
  for (const keys of ['1 < x < 2', 'x = y = 2', '5 ! !', 'x = 1 enter 1 < x < 2']) assert.equal(state(keys), 'unsupported', keys);
  assert.equal(state('1 < x < 2 enter y ='), 'incomplete');
  assert.equal(Calc.engine.solve(press('2 +').toAst()).kind, 'incomplete');
});

test('удалили скобки или основание: постфикс остаётся без основания, а не меняет смысл', () => {
  const ed = press('x sq sq'); // (x²)²
  assert.equal(show(ed), '(xpow{2})pow{2}│');
  ed.setCursor([0], 4); ed.run('backspace'); // без «)»
  assert.equal(ed.read().state, 'incomplete');
  assert.ok(F.baseStart(ed.rows[0], 3) < 0);
  assert.equal(F.baseStart(press('5 x sq').rows[0], 2), 1);
  assert.equal(F.baseStart(press('1 2 sq').rows[0], 2), 0);
});

test('курсор после вставки', () => {
  for (const [keys, want] of [
    ['1 2 frac', 'frac{12}{│}'], ['frac', 'frac{│}{}'], ['5 frac x right', 'frac{5}{x}│'], ['x sq', 'xpow{2}│'], ['x pow', 'xpow{│}'], ['pow', '│pow{}'], ['sq', '│pow{2}'],
    ['sin', 'sin{│}'], ['log', 'log{│}{}'], ['log10', 'log{│}'], ['log 2 right', 'log{2}{│}'], ['root', 'root{│}{}'], ['cbrt', 'root{│}'], ['paren', '(│)'], ['paren x )', '(x)│'],
    ['mixed', '│mixed{}{}'], ['7 mixed', '7mixed{│}{}'], ['x sub', 'xsub{│}'], ['3 0 deg', '30deg│'], ['deg-m', '│deg{}'], ['pi/2', 'frac{π}{2}│'],
    ['lim', 'lim{│}{}{}'], ['diff', 'diff{│}'], ['diff-v', 'diff{│}{}'], ['int', 'int{│}'], ['int-ab', 'int{│}{}{}{}'], ['int x right', 'int{x}│'],
    ['1 frac 2 up', 'frac{1│}{2}'], ['1 frac 2 up down', 'frac{1}{2│}'], ['int-ab 1 up 2 down', 'int{1│}{2}{}{}'], ['x enter y up', 'x│ ; y'], ['x sq home', '│xpow{2}'], ['x frac y end', 'frac{x}{y}│'],
  ]) assert.equal(show(press(keys)), want, keys);
});

test('стрелки проходят дробь, корень и степень по порядку чтения и обратно', () => {
  const ed = press('1 frac 2 right + root 3 right x sq home');
  const seen = [show(ed)];
  for (let i = 0; i < 40; i++) { ed.run('right'); if (show(ed) !== seen.at(-1)) seen.push(show(ed)); }
  assert.deepEqual(seen.slice(0, 7), [
    '│frac{1}{2}+root{3}{xpow{2}}', 'frac{│1}{2}+root{3}{xpow{2}}', 'frac{1│}{2}+root{3}{xpow{2}}', 'frac{1}{│2}+root{3}{xpow{2}}',
    'frac{1}{2│}+root{3}{xpow{2}}', 'frac{1}{2}│+root{3}{xpow{2}}', 'frac{1}{2}+│root{3}{xpow{2}}']);
  assert.equal(seen.at(-1), 'frac{1}{2}+root{3}{xpow{2}}│');
  for (const want of seen.slice(0, -1).reverse()) { ed.run('left'); assert.equal(show(ed), want); }
});

test('⌫ и delete', () => {
  for (const [keys, want] of [
    ['1 2 backspace', '1│'], ['backspace', '│'], ['1 frac 2 right backspace', 'frac{1}{2│}'], ['1 2 frac backspace', '12│'], ['x + 1 2 frac backspace', 'x+12│'], ['frac backspace', '│'],
    ['3 frac home 2 end backspace backspace', '2frac{3│}{}'], ['sqrt backspace', '│'], ['sqrt x home right backspace', '│x'], ['2 sin x + 1 home right right backspace', '2│x+1'],
    ['x sq backspace backspace', 'xpow{│}'], ['x sq backspace backspace backspace', 'x│'], ['x sq home right right backspace', 'x│pow{2}'], ['paren backspace', '│'], ['( x backspace', '(│'],
    ['3 0 deg backspace', '30│'], ['log 2 right backspace', 'log{2│}{}'], ['x ≥ backspace', 'x│'], ['2 mixed 3 right backspace', '2mixed{3│}{}'],
    // строки
    ['x enter y home backspace', 'x│ ; y'], ['x enter backspace', 'x│'], ['enter x', 'x│'], ['x enter y home backspace enter', 'x ; │ ; y'], ['x enter y up backspace backspace', '│y'],
    // delete
    ['1 2 home delete', '│2'], ['1 frac 2 home delete', 'frac{│1}{2}'], ['sqrt home delete', '│'], ['sqrt delete', '│'], ['paren home delete', '│'], ['x enter up delete', 'x│'], ['x enter y enter up up end delete', 'x│ ; y ; '],
    ['x enter y clear', '│'],
  ]) assert.equal(show(press(keys)), want, keys);
  const ed = create(); // пустая строка перед непустой: ⌫ в начале непустой её убирает
  ed.load([['x'], [], ['y']]); ed.run('home'); ed.run('backspace');
  assert.equal(show(ed), 'x ; │y');
});

test('физическая клавиатура: слова и знаки', () => {
  for (const [text, want] of [
    ['sin(x)+1', 'sin(x)+1'], ['sinx→+1', 'sin(x)+1'], ['sinh(x)', 'sinh(x)'], ['arcsin(1/2)', 'arcsin(1/2)'], ['arsinh(x)', 'arsinh(x)'], ['arcsinh(x)', 'arsinh(x)'], ['arccot(x)', 'arccot(x)'], ['artanh(x)', 'artanh(x)'],
    ['2sinx→cosx→', '2sin(x)cos(x)'], ['sqrt(x+1)+2', 'sqrt(x+1)+2'], ['sqrt((x+1)/2→)+2', 'sqrt((x+1)/2)+2'], ['(sqrt(x)+1)^2', '(sqrt(x)+1)^2'], ['sin((x+1)/2)+1', 'sin((x+1)/2)+1'],
    ['ln(x)=2', 'ln(x)=2'], ['log(100)', 'log(100)'], ['exp(x)', 'exp(x)'], ['2pi', '2pi'], ['pi/2', 'pi/2'], ['sin(pi/6)', 'sin(pi/6)'], ['tan(x)=1', 'tan(x)=1'], ['sec(x)', 'sec(x)'], ['csch(x)', 'csch(x)'],
    ['|x-2|=5', 'abs(x-2)=5'], ['|1/x|+1', 'abs(1/x)+1'], ['|x+|y||', 'abs(x+abs(y))'], ['||x|-1|', 'abs(abs(x)-1)'], ['x^2→+1=0', 'x^2+1=0'], ['12/5', '12/5'], ['0,5', '0.5'], ['x>=2', 'x>=2'],
    ['x<=2', 'x<=2'], ['x*y', 'x*y'], ['xy', 'x*y'], ['5!', '5!'], ['5%', '5%'], ['(1/x)+2', '(1/x)+2'], ['xsinx', 'x*sin(x)'], ['e^x→', 'e^x'], ['asinx', 'a*sin(x)'], ['5/x→=1\ny=x', '5/x=1;y=x'], ['Sx', 'S*x'],
  ]) reads(typed(text), want, text);
  for (const name of [...A.TRIG, ...A.ARC, ...A.HYP, ...A.ARH]) reads(typed(name + '(x)'), name + '(x)', name);
  assert.equal(create().type('ж'), false);
  assert.equal(create().type('Enter'), false);
  const ed = typed('si');
  assert.equal(show(ed), 'si│');
  assert.equal(show(typed('n', ed)), 'sin{│}');
  ed.run('right'); ed.type('h'); // курсор ушёл из скобок: h уже отдельная буква
  assert.equal(show(ed), 'sin{}h│');
  const sub = press('x sub'); typed('pi', sub);
  assert.equal(show(sub), 'xsub{pi│}');
});

test('каждая команда работает на пустом и на заполненном вводе', () => {
  assert.equal(new Set(commands).size, commands.length);
  for (const c of commands) for (const before of ['', '1 2', 'x sq', '1 frac 2 right', 'x = ']) {
    const ed = press(before);
    ed.run(c);
    assert.ok(ed.at(ed.cursor.path) && F.valid(ed.rows), `${before} ${c}`);
  }
  assert.throws(() => create().run('нет такой'), /Нет команды/);
  assert.throws(() => create().run('toString'), /Нет команды/);
});

test('подчёркивание: операнд вокруг курсора', () => {
  const range = (keys) => { const { path, from, to } = press(keys).active(); return [path, from, to]; };
  assert.deepEqual(range('y = 3 4 3 + x'), [[0], 6, 7]);
  assert.deepEqual(range('3 2 frac 4 8 2 8'), [[0, 0, 'den'], 0, 4]);
  assert.deepEqual(range('x paren'), [[0], 2, 2]);
});

test('сохранение и восстановление, испорченные данные', () => {
  const ed = press('1 frac 2 enter log2 x sub 1');
  const copy = create(JSON.parse(JSON.stringify(ed)));
  assert.equal(show(copy), show(ed));
  assert.equal(copy.run('backspace'), undefined);
  assert.equal(show(ed), show(press('1 frac 2 enter log2 x sub 1')), 'копия не связана с оригиналом');
  for (const bad of [null, 5, {}, { rows: [] }, { rows: 'x' }, { rows: [['жук']] }, { rows: [[{ t: 'нет' }]] }, { rows: [[{ t: 'frac', num: [] }]] }, { rows: [[{ t: 'toString' }]] },
    { rows: [[{ t: 'fn', name: 'constructor', x: [] }]] }, { rows: [[null]] }, { rows: [[{ t: 'int', lo: [], x: [], v: 'x' }]] }]) {
    assert.ok(create(bad).isEmpty, JSON.stringify(bad));
  }
  const lost = create({ rows: [['x']], cursor: { path: [7, 1, 'num'], pos: 3 } });
  assert.equal(show(lost), 'x│');
  assert.equal(lost.setCursor([0], 5), false);
  assert.equal(lost.setCursor([0, 0, 'num'], 0), false);
  assert.ok(press('x clear').isEmpty);
});

test('fromAst: скобки только там, где нужны', () => {
  const back = (text) => { const ed = create(); ed.load(F.fromAst(parse(text))); ed.run('home'); return show(ed).slice(1); };
  for (const [text, want] of [
    ['2x', '2x'], ['2*3', '2*3'], ['2(x+1)', '2(x+1)'], ['(x+1)/2', 'frac{x+1}{2}'], ['2*(3/4)', '2*frac{3}{4}'], ['x^(-1)', 'xpow{-1}'], ['(-2)^2', '(-2)pow{2}'], ['(1/2)^2', '(frac{1}{2})pow{2}'],
    ['a-(b+c)', 'a-(b+c)'], ['x*2', 'x*2'], ['6035/8', 'frac{6035}{8}'], ['754 3/8', '754mixed{3}{8}'], ['log(2,x)', 'log{x}'], ['root(3,x)', 'root{x}'], ['int(x,x)+1', 'int{x}+1'], ['x_12', 'xsub{12}'],
  ]) assert.equal(back(text), want, text);
  const near = Object.assign(A.rel('=', A.sym('x'), A.num('0.5')), { approx: true });
  assert.deepEqual(F.fromAst(near, { answer: true }), [['x', '≈', '0', '.', '5']]);
  assert.deepEqual(F.fromAst(near), [['x', '=', '0', '.', '5']]);
  assert.deepEqual(F.fromAst({ ...A.num('0.5'), approx: true }, { answer: true }), [['≈', '0', '.', '5']]);
  assert.deepEqual(F.fromAst(null), [[]]);
});
