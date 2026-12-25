'use strict';
// Наполнение gallery.html: каждая конструкция во вводе и в ответе. Клавиши записаны как в editor.test.js.
(function () {
  const q = new URLSearchParams(location.search);
  const { render } = Calc.ui;
  const { parse } = Calc.core;

  const SCREENS = [ // [подпись, клавиши]: повторяют скриншоты
    ['122441', '5 frac x right = 3 2 frac 4 8 2 8'],
    ['122453', '5 frac x right = 3 2 frac 4 8 2 8 enter y = 3 4 3 + x'],
    ['122515', '5 frac x right = 3 2 frac 4 8 2 8 enter y = 3 4 3 + x paren'],
    ['122400', ''],
  ];
  const INPUTS = [
    'x sq + 5 x - 6 = 0', '2 x pow 1 frac 2', '1 frac 2 + 1 frac x right + 1', 'paren 1 frac 2 right right sq', 'paren x + 1 right cube',
    'sqrt x sq + 1', 'cbrt 2 7', 'root 4 right 1 6 frac x', 'sqrt 1 frac sqrt x', 'abs x - 1 right > 3', 'abs 1 frac x',
    'log10 1 0 0 right + ln x', 'log2 8', 'log 3 right 8 1', 'log x sq right right 5', 'sin 3 0 deg', '2 sin x right sq + cos x', 'arcsin 1 frac 2', 'arcosh x',
    '4 1 deg-m 6', '4 1 deg-s 6 right 1 0', '7 5 4 mixed 3 right 8', 'x sub 1 right sq + x sub 1 2', 'e pow x + 1', '5 ! ÷ 3 !', '5 0 % * 2 0',
    'x sub 1 right * 2 - - 3', '2 +', '= 5', 'frac', 'pow', 'sub', 'mixed', 'sqrt', 'root', 'log', 'abs', 'deg-s', 'sq left',
    '( x + 1 frac 2', '1 ) + 2', 'x + 1 enter', 'x > 1 enter x ≤ 5 enter y = 1 frac 2',
    'lim x right 0 right sin x right frac x', 'lim+ x right 0 right 1 frac x', 'lim- x right ∞ right x + 1', 'lim', 'diff x sq right + 1', 'diff-v t right sin t', 'diff-n x right 3 right x pow 5', 'diff-n',
    'int x sq', 'int-v 1 frac t right right t', 'int-ab 0 right π right sin x right right x', 'int-ab', 'int-ab 0 right 1 frac 2 right right 1 frac x right right x',
    'π + α + β + γ + θ + λ + φ + ∞', '1 2 3 4 5 6 7 8 9 0 + 9 8 7 6 5 4 3 2 1 0 + 1 2 3 4 5 6 7 8 9',
  ];
  const NESTED = [
    '1/(1+1/(1+1/(1+1/x)))', '((a+b)/(c-d))/((a-b)/(c+d))', '2^(x^(2^y))', '(1/2)^(1/2)', 'x^(1/(n+1))', 'sqrt(1+sqrt(1+sqrt(1+x)))', 'root(3,(x+1)/(x-1))',
    'sqrt((1/2+1/3)/(x+1))', 'abs(abs(x-1)/2-3)', 'sin((pi)/(2))^2+cos(x/2)', 'log(2,(x+1)/(x-1))^2', '((x+1)/(y-1))^(n/2)', 'e^(-x^2/2)/sqrt(2*pi)',
    'int(1/(1+x^2),x,0,1/2)', 'lim((1+1/n)^n,n,inf)', 'diff((x+1)/(x-1),x)', '(-b+sqrt(b^2-4*a*c))/(2*a)', '((((x+1)^2+1)^2+1)^2+1)^2', '1.071509*10^301', 'x_1^2+x_12',
  ];
  const ANSWERS = [
    '5/x=32/4828', '5/x=32/4828;y=343+x', 'x^2-5x+6=0', 'x^2-5x+1=0', 'a*x^2+b*x+c=0', 'a*x+b=0', 'x^3-2x-5=0', 'x^2+1=0', 'x^2+x+1=0', 'sin(x)=1/2', 'sin(x)=0', 'sqrt(x)*sin(x)=0',
    'e^(2x)-3e^x+2=0', 'x^2=4;y^2=9', 'x+y=1;2x+2y=2', 'x+y=1;x>0', 'x^2+y^2=1;x+y=5', 'x^2+y^2=4;x*y=1', 'x+y+z=6;x-y+z=2;2x+y-z=1', 'sin(x)=1/2;cos(y)=0',
    'abs(x)=x', 'x^2>4', 'x^2-2<0', 'x^2-2>0', '(x-1)^2<=0', 'x>=-2;x<=1', 'x/x=1', '1/sin(x)=1/sin(x)', 'x+y=1;x+y=2', '2=2', '2=3', '3>2', '1/0', 'sqrt(-4)', '1/2+1/3', 'sqrt(8)+sqrt(2)', '0.1+0.2', '2/7', '2^1000', '3^70',
    'x^2+5x+6', '(x+1)^3', 'sin(pi/12)', 'abs(x)+y=4', 'x^5-x-1=0', 'sin(x)^2-cos(x)=1', '(x^2-1)*(x^2-4)*(x^2-9)=0',
  ];
  const KEYS = [['(', ')'], [{ t: 'frac', num: [], den: [] }], [{ t: 'mixed', num: [], den: [] }], [{ t: 'root', x: [] }], [{ t: 'root', n: '3', x: [] }], [{ t: 'root', n: [], x: [] }], [{ t: 'pow', n: ['2'] }], [{ t: 'pow', n: [] }],
    [{ t: 'abs', x: [] }], [{ t: 'sub', i: [] }], [{ t: 'deg' }], [{ t: 'deg', m: [] }], [{ t: 'deg', m: [], s: [] }], [{ t: 'lim', side: 'both', v: [], to: [], x: [] }], [{ t: 'lim', side: '+', v: [], to: [], x: [] }],
    [{ t: 'diff', v: 'x', x: [] }], [{ t: 'diff', v: [], n: [], x: [] }], [{ t: 'int', x: [], v: 'x' }], [{ t: 'int', lo: [], hi: [], x: [], v: [] }], ['π'], ['≥'], ['∞']];

  const make = (parent, tag, className = '', text = '') => { const el = document.createElement(tag); el.className = className; el.textContent = text; parent.append(el); return el; };

  function typed(cards, keys, title, solve) {
    const card = make(cards, 'div', 'card');
    make(card, 'small', '', title);
    const field = make(card, 'div'), ed = Calc.editor.create();
    for (const k of keys.split(' ').filter(Boolean)) ed.run(k);
    render.input(field, ed);
    if (!solve || ed.isEmpty) return;
    make(card, 'div', 'math-divider');
    const { state, ast } = ed.read();
    render.answer(make(card, 'div'), state === 'ready' ? Calc.engine.solve(ast) : { kind: state }, { ast });
  }
  function solved(cards, text) {
    const card = make(cards, 'div', 'card'), ast = parse(text);
    make(card, 'small', '', text);
    render.answer(make(card, 'div'), Calc.engine.solve(ast), { ast });
  }

  const PARTS = {
    screens: ['Скриншоты', (c) => SCREENS.forEach(([title, keys]) => typed(c, keys, title, true))],
    input: ['Ввод', (c) => INPUTS.forEach((keys) => typed(c, keys, keys))],
    nested: ['Вложенные', (c) => NESTED.forEach((text) => {
      const card = make(c, 'div', 'card');
      make(card, 'small', '', text);
      for (const mode of ['input', 'answer']) { const p = make(card, 'p'); p.style.margin = '10px 12px'; p.append(render.formula(parse(text), { mode })); }
    })],
    answers: ['Ответы', (c) => {
      ANSWERS.forEach((text) => solved(c, text));
      for (const kind of ['failed', 'busy', 'incomplete']) { const card = make(c, 'div', 'card'); make(card, 'small', '', kind); render.answer(make(card, 'div'), { kind }); }
    }],
    keys: ['Клавиши', (c) => KEYS.forEach((row) => make(c, 'span', 'key').append(render.formula(row, { mode: 'key' })))],
  };

  render.ready.then(() => {
    document.documentElement.style.setProperty('--w', (q.get('width') || 360) + 'px');
    if (q.get('accent')) document.documentElement.style.setProperty('--accent', '#' + q.get('accent'));
    if (q.get('zoom')) {
      document.documentElement.style.zoom = q.get('zoom');
      Object.defineProperty(window, 'devicePixelRatio', { value: +q.get('zoom') });
    }
    for (const theme of q.get('theme') ? [q.get('theme')] : ['light', 'dark']) {
      const area = make(document.body, 'section', 'theme');
      area.dataset.theme = theme;
      for (const [name, [title, fill]] of Object.entries(PARTS)) {
        if (q.get('part') && q.get('part') !== name) continue;
        make(area, 'h3', '', title);
        fill(make(area, 'div', 'cards'));
      }
    }
    document.title += ' · готово';
  });
})();
