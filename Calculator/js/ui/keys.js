'use strict';
// Раскладки клавиатуры: что на какой клавише. Только данные, DOM здесь нет. Состав описан в docs/UI.md.
//
//   keys.pages    { main, functions, trig, calculus, letters } → { columns, rows: [[клавиша, …], …] }
//   keys.full     основные действия для широкого экрана: ходовое отдельными клавишами, редкое в меню
//   keys.tabs     вкладки по порядку           keys.toggles   переключатели дополнительного столбца
//   keys.panel    ряд действий
//   Клавиша: { id, icon, run, word, label }    run — команда редактора (Calc.editor.commands)
//     word, name         где лежат название и описание: 'keys.sin'; name подставляется в общее ('keys.letter', 'x')
//     label              название на нынешнем языке; описание, пример и всё остальное — tips.js
//     menu: [пункт, …]   долгое нажатие; пункт устроен так же, первый совпадает с коротким нажатием
//     action             вместо run: действие экрана ('angle' переключает rad/deg, 'shift', 'history', 'clear')
//     onClick            срабатывает по click, а не при касании: открывает панель, и отпускание не должно нажать то, что в ней
//     off: true          серая, не нажимается        digit: true   серый фон
//     repeat: true       удержание повторяет         upper         команда при нажатом Shift
//   Пустая клетка: null.
(function () {
  // Этап 5 (производные, интегралы, пределы) отложен. Когда ядро научится их считать, поставить true:
  // клавиши lim, d/dx, ∫ и ∞ станут рабочими. Больше ничего менять не нужно.
  const CALCULUS = false;

  const { t } = Calc.i18n;
  // Название зависит от языка, поэтому label вычисляется при каждом обращении. У копии { ...клавиша } его нужно завести заново
  const COMMON = ['keys.digit', 'keys.letter']; // вслух просто «7» и «x»; «Цифра 7» остаётся подсказке
  const named = (k) => Object.defineProperty(k, 'label', { get() { return COMMON.includes(this.word) ? this.name : t(`${this.word}.0`); }, enumerable: true, configurable: true });
  const key = (icon, run, more) => named({ id: icon, icon, run, word: `keys.${icon}`, ...more });
  const off = (icon, more) => named({ id: icon, icon, word: `keys.${icon}`, off: true, ...more });
  const calculus = (icon, run) => (CALCULUS ? key(icon, run) : off(icon));
  const digit = (d) => key(d, d, { digit: true, word: 'keys.digit', name: d });
  const letter = (c, more) => key('@' + c, c, { word: 'keys.letter', name: c, ...more });
  // Клавиша с меню: сама она это первый пункт
  const more = (...menu) => named({ ...menu[0], menu });

  const SPARE = [...'abnm']; // буквы, до которых добираются удержанием
  const main = {
    columns: 6,
    rows: [
      [more(key('paren', 'paren'), key('(', '('), key(')', ')')),
        more(key('>', '>'), key('<', '<'), key('≥', '≥'), key('≤', '≤')),
        digit('7'), digit('8'), digit('9'), key('÷', '÷')],
      [more(key('frac', 'frac'), key('mixed', 'mixed')),
        more(key('sqrt', 'sqrt'), key('cbrt', 'cbrt'), key('root', 'root')),
        digit('4'), digit('5'), digit('6'), key('×', '*')],
      [more(key('sq', 'sq'), key('cube', 'cube'), key('pow', 'pow')),
        more(...[...'xyz', ...SPARE].map((c) => letter(c))),
        digit('1'), digit('2'), digit('3'), key('−', '-')],
      [more(key('π', 'π'), key('π/2', 'pi/2'), key('π/3', 'pi/3'), key('π/4', 'pi/4'),
        key('π/6', 'pi/6'), key('2π', '2pi')),
        key('%', '%'), digit('0'), key(',', '.', { decimal: true }), key('=', '='), key('+', '+')],
    ],
  };

  // Те же действия, но скобки, знаки, степени, дроби и x, y, z стоят отдельно. Под точкой остались корни, доли π и другие буквы
  const [[paren, compare, , , , divide], [frac, roots, , , , times], [powers, unknowns, , , , minus], [pi, percent, zero, comma, equals, plus]] = main.rows;
  const digits = (row) => main.rows[row].filter((k) => k.digit);
  const full = {
    columns: 9,
    rows: [
      [...paren.menu, ...compare.menu.slice(0, 2), ...digits(0), divide],
      [...powers.menu, ...compare.menu.slice(2), ...digits(1), times],
      [...frac.menu, ...unknowns.menu.slice(0, 3).map((k) => more(k, ...SPARE.map((c) => letter(c)))), ...digits(2), minus],
      [roots, pi, percent, null, null, zero, comma, equals, plus],
    ],
  };

  const functions = {
    columns: 6,
    rows: [
      [key('abs', 'abs'), off('f(x)'), key('log10', 'log10'), off('A'), off('i'), off('list')],
      [key('sub', 'sub'), off('f1'), key('log2', 'log2'), off('P'), key('z', 'z', { word: 'keys.letter', name: 'z' }), key('!', '!')],
      [key('e', 'e'), off('f(x,y)'), key('log', 'log'), off('C'), off('conj'), off('matrix')],
      [key('exp', 'exp'), off('f2'), key('ln', 'ln'), off('binom'), key('sign', 'sign'), off('det')],
    ],
  };

  const BASE = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc'];
  const family = (before, after) => BASE.map((name) => key(before + name + after, before + name + after));
  const trig = {
    columns: 7,
    scroll: true,
    rows: [
      [named({ id: 'angle', icon: 'rad', action: 'angle', word: 'keys.angle-rad' }), ...family('', '')],
      [key('deg', 'deg'), ...family('arc', '')],
      [key('deg-m', 'deg-m'), ...family('', 'h')],
      [key('deg-s', 'deg-s'), ...family('ar', 'h')],
    ],
  };

  const calculusPage = {
    columns: 5,
    rows: [
      [calculus('lim', 'lim'), calculus('diff', 'diff'), calculus('int', 'int'), off('dy/dx'), off('an')],
      [calculus('lim+', 'lim+'), calculus('diff-v', 'diff-v'), calculus('int-v', 'int-v'), off('dx'), off('seq')],
      [calculus('lim-', 'lim-'), calculus('diff-n', 'diff-n'), calculus('int-ab', 'int-ab'), off('dy'), null],
      [calculus('∞', '∞'), null, off('sum'), off("y'"), null],
    ],
  };

  // Буквы: колонки считаются в долях, поэтому ширина у клавиш разная
  const latin = [...'abcdefghijklmnopqrstuvwxyz'].map((c) => {
    if (c === 'e') return letter(c, { word: 'keys.e', upper: 'E' });
    if (c === 'i') return off('@i', { word: 'keys.i', upper: 'I' }); // заглавная I это обычная буква
    return letter(c, { upper: c.toUpperCase() });
  });
  const greek = [...'αβγθλφ'].map((c) => letter(c, { word: `keys.greek.${c}` }));
  const letters = {
    columns: 42,
    rows: [latin.slice(0, 7), latin.slice(7, 14), latin.slice(14, 21),
      [...latin.slice(21), named({ id: 'shift', icon: 'shift', action: 'shift', word: 'keys.shift' })], greek],
    span: (k) => (k.id === 'shift' ? 12 : greek.includes(k) ? 7 : 6),
    wide: { columns: 18, span: (k) => (greek.includes(k) ? 3 : 2) }, // не на телефоне: 9 + 9 + 9 + 6 клавиш
  };

  const tab = (id) => named({ id, word: `tabs.${id}`, tab: id });
  const tabs = ['main', 'functions', 'trig', 'calculus', 'letters'].map(tab), toggles = ['calculus', 'letters'].map(tab);
  const command = (id, more) => named({ id, icon: id, word: `chrome.${id}`, ...more });
  const panel = [
    command('history', { action: 'history', onClick: true }),
    command('left', { run: 'left', repeat: true }), command('right', { run: 'right', repeat: true }),
    command('enter', { run: 'enter' }), command('backspace', { run: 'backspace', repeat: true }),
    command('wipe', { action: 'clear' }),
  ];

  Calc.ui.keys = { CALCULUS, pages: { main, functions, trig, calculus: calculusPage, letters }, full, tabs, toggles, panel };
})();
