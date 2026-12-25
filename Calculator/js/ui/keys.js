'use strict';
// Раскладки клавиатуры: что на какой клавише. Только данные, DOM здесь нет. Состав описан в docs/UI.md.
//
//   keys.pages    { main, functions, trig, calculus, letters } → { columns, rows: [[клавиша, …], …] }
//   keys.tabs     вкладки по порядку           keys.panel   панель действий
//   Клавиша: { id, icon, run, label }          run — команда редактора (Calc.editor.commands)
//     menu: [пункт, …]   долгое нажатие; пункт устроен так же, первый совпадает с коротким нажатием
//     action             вместо run: действие экрана ('angle' переключает rad/deg, 'shift', 'letters', 'history')
//     onClick            срабатывает по click, а не при касании: открывает панель, и отпускание не должно нажать то, что в ней
//     off: true          серая, не нажимается        digit: true   серый фон
//     repeat: true       удержание повторяет         upper         команда при нажатом Shift
//   Пустая клетка: null.
(function () {
  // Этап 5 (производные, интегралы, пределы) отложен. Когда ядро научится их считать, поставить true:
  // клавиши lim, d/dx, ∫ и ∞ станут рабочими. Больше ничего менять не нужно.
  const CALCULUS = false;

  const key = (icon, run, label, more) => ({ id: icon, icon, run, label, ...more });
  const off = (icon, label) => ({ id: icon, icon, label, off: true });
  const calculus = (icon, run, label) => (CALCULUS ? key(icon, run, label) : off(icon, label));
  const digit = (d) => key(d, d, d, { digit: true });
  const letter = (c, name = c) => key('@' + c, c, name);
  // Клавиша с меню: сама она это первый пункт
  const more = (...menu) => ({ ...menu[0], menu });

  const main = {
    columns: 6,
    rows: [
      [more(key('paren', 'paren', 'скобки'), key('(', '(', 'открывающая скобка'), key(')', ')', 'закрывающая скобка')),
        more(key('>', '>', 'больше'), key('<', '<', 'меньше'), key('≥', '≥', 'больше или равно'), key('≤', '≤', 'меньше или равно')),
        digit('7'), digit('8'), digit('9'), key('÷', '÷', 'разделить')],
      [more(key('frac', 'frac', 'дробь'), key('mixed', 'mixed', 'смешанная дробь')),
        more(key('sqrt', 'sqrt', 'квадратный корень'), key('cbrt', 'cbrt', 'кубический корень'), key('root', 'root', 'корень степени n')),
        digit('4'), digit('5'), digit('6'), key('×', '*', 'умножить')],
      [more(key('sq', 'sq', 'квадрат'), key('cube', 'cube', 'куб'), key('pow', 'pow', 'степень')),
        more(...[...'xyzab'].map((c) => letter(c))),
        digit('1'), digit('2'), digit('3'), key('−', '-', 'минус')],
      [more(key('π', 'π', 'пи'), key('π/2', 'pi/2', 'пи пополам'), key('π/3', 'pi/3', 'пи на три'), key('π/4', 'pi/4', 'пи на четыре'),
        key('π/6', 'pi/6', 'пи на шесть'), key('2π', '2pi', 'два пи')),
        key('%', '%', 'процент'), digit('0'), key(',', '.', 'запятая'), key('=', '=', 'равно'), key('+', '+', 'плюс')],
    ],
  };

  const functions = {
    columns: 6,
    rows: [
      [key('abs', 'abs', 'модуль'), off('f(x)', 'функция f от x'), key('log10', 'log10', 'десятичный логарифм'), off('A', 'размещения'), off('i', 'мнимая единица'), off('list', 'список')],
      [key('sub', 'sub', 'индекс'), off('f1', 'функция одной переменной'), key('log2', 'log2', 'двоичный логарифм'), off('P', 'перестановки'), key('z', 'z', 'z'), key('!', '!', 'факториал')],
      [key('e', 'e', 'число e'), off('f(x,y)', 'функция f от x и y'), key('log', 'log', 'логарифм с основанием'), off('C', 'сочетания'), off('conj', 'сопряжённое число'), off('matrix', 'матрица')],
      [key('exp', 'exp', 'экспонента'), off('f2', 'функция двух переменных'), key('ln', 'ln', 'натуральный логарифм'), off('binom', 'биномиальный коэффициент'), key('sign', 'sign', 'знак числа'), off('det', 'определитель')],
    ],
  };

  const BASE = { sin: 'синус', cos: 'косинус', tan: 'тангенс', cot: 'котангенс', sec: 'секанс', csc: 'косеканс' };
  const family = (before, after, words) => Object.keys(BASE).map((name) => key(before + name + after, before + name + after, words(BASE[name])));
  const trig = {
    columns: 7,
    scroll: true,
    rows: [
      [{ id: 'angle', icon: 'rad', action: 'angle', label: 'углы' }, ...family('', '', (w) => w)],
      [key('deg', 'deg', 'градусы'), ...family('arc', '', (w) => 'арк' + w)],
      [key('deg-m', 'deg-m', 'градусы и минуты'), ...family('', 'h', (w) => 'гиперболический ' + w)],
      [key('deg-s', 'deg-s', 'градусы, минуты и секунды'), ...family('ar', 'h', (w) => 'ареа' + w)],
    ],
  };

  const calculusPage = {
    columns: 5,
    rows: [
      [calculus('lim', 'lim', 'предел'), calculus('diff', 'diff', 'производная по x'), calculus('int', 'int', 'интеграл по x'), off('dy/dx', 'производная y по x'), off('an', 'член последовательности')],
      [calculus('lim+', 'lim+', 'предел справа'), calculus('diff-v', 'diff-v', 'производная по переменной'), calculus('int-v', 'int-v', 'интеграл по переменной'), off('dx', 'дифференциал x'), off('seq', 'последовательность')],
      [calculus('lim-', 'lim-', 'предел слева'), calculus('diff-n', 'diff-n', 'производная порядка n'), calculus('int-ab', 'int-ab', 'определённый интеграл'), off('dy', 'дифференциал y'), null],
      [calculus('∞', '∞', 'бесконечность'), null, off('sum', 'сумма'), off("y'", 'игрек штрих'), null],
    ],
  };

  // Буквы: колонки считаются в долях, поэтому ширина у клавиш разная
  const latin = [...'abcdefghijklmnopqrstuvwxyz'].map((c) => {
    if (c === 'e') return { ...letter(c, 'число e'), upper: 'E' };
    if (c === 'i') return { ...off('@i', 'мнимая единица'), upper: 'I' }; // заглавная I это обычная буква
    return { ...letter(c), upper: c.toUpperCase() };
  });
  const greek = Object.entries({ α: 'альфа', β: 'бета', γ: 'гамма', θ: 'тета', λ: 'лямбда', φ: 'фи' }).map(([c, name]) => letter(c, name));
  const letters = {
    columns: 42,
    rows: [latin.slice(0, 7), latin.slice(7, 14), latin.slice(14, 21),
      [...latin.slice(21), { id: 'shift', icon: 'shift', action: 'shift', label: 'заглавные буквы' }], greek],
    span: (k) => (k.id === 'shift' ? 12 : greek.includes(k) ? 7 : 6),
    wide: { columns: 18, span: (k) => (greek.includes(k) ? 3 : 2) }, // рядом с другими группами: 9 + 9 + 9 + 6 клавиш
  };

  const tabs = [
    { id: 'main', label: 'Цифры и действия' }, { id: 'functions', label: 'Функции' },
    { id: 'trig', label: 'Тригонометрия' }, { id: 'calculus', label: 'Анализ' },
  ];
  const panel = [
    { id: 'letters', icon: 'abc', action: 'letters', label: 'Буквы' }, { id: 'history', icon: 'history', action: 'history', onClick: true, label: 'История' },
    { id: 'left', icon: 'left', run: 'left', label: 'Курсор влево', repeat: true }, { id: 'right', icon: 'right', run: 'right', label: 'Курсор вправо', repeat: true },
    { id: 'enter', icon: 'enter', run: 'enter', label: 'Новая строка' }, { id: 'backspace', icon: 'backspace', run: 'backspace', label: 'Удалить', repeat: true },
  ];

  Calc.ui.keys = { CALCULUS, pages: { main, functions, trig, calculus: calculusPage, letters }, tabs, panel };
})();
