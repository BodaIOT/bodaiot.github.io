'use strict';
// Что написать в подсказке к клавише. DOM здесь нет, показывает tooltip.js. Слова в js/i18n: keys, tabs, chrome, tip.
//
//   tips.of('chrome.menu')          { title, text, lines: [], more: '', off: '' }
//   tips.key(клавиша, { angle, upper })     клавиша из keys.js и состояние клавиатуры: режим углов, нажат ли Shift
//     lines   сначала определение, потом пример — { rows, label } для render.formula
//     more    есть меню долгого нажатия        off   функция ещё не готова
//
// Определения и примеры — выражения, их проверяет ядро: tests/tips.test.js. Поэтому числа живут здесь, а не в словарях.
(function () {
  const { t } = Calc.i18n;
  const { parse } = Calc.core;

  // Верно при любом x, где обе части определены
  const DEFINITIONS = {
    tan: 'tan(x)=sin(x)/cos(x)', cot: 'cot(x)=cos(x)/sin(x)', sec: 'sec(x)=1/cos(x)', csc: 'csc(x)=1/sin(x)',
    arcsec: 'arcsec(x)=arccos(1/x)', arccsc: 'arccsc(x)=arcsin(1/x)',
    sinh: 'sinh(x)=(e^x-e^(-x))/2', cosh: 'cosh(x)=(e^x+e^(-x))/2', tanh: 'tanh(x)=sinh(x)/cosh(x)', coth: 'coth(x)=cosh(x)/sinh(x)', sech: 'sech(x)=1/cosh(x)', csch: 'csch(x)=1/sinh(x)',
    exp: 'exp(x)=e^x',
  };
  // [выражение, ответ] или [выражение, ответ в радианах, ответ в градусах]. У неравенств и уравнений ответ стоит после стрелки
  const EXAMPLES = {
    paren: ['2*(3+4)', '14'], '>': ['x+1>3', 'x>2'], '<': ['x+1<3', 'x<2'], '≥': ['2x>=6', 'x>=3'], '≤': ['2x<=6', 'x<=3'],
    '÷': ['8÷2', '4'], '×': ['6*7', '42'], '−': ['5-7', '-2'], '+': ['2+3', '5'], '=': ['2x+3=7', 'x=2'], ',': ['0.5+0.25', '0.75'],
    frac: ['1/2+1/3', '5/6'], mixed: ['1 1/2+1/2', '2'], sqrt: ['sqrt(16)', '4'], cbrt: ['root(3,-8)', '-2'], root: ['root(4,81)', '3'],
    sq: ['5^2', '25'], cube: ['2^3', '8'], pow: ['2^10', '1024'], '%': ['200*10%', '20'],
    abs: ['abs(-5)', '5'], exp: ['exp(0)', '1'], log10: ['log(1000)', '3'], log2: ['log(2,8)', '3'], log: ['log(3,81)', '4'], ln: ['ln(e^2)', '2'], '!': ['5!', '120'], sign: ['sign(-7)', '-1'],
    sin: ['sin(30°)', '1/2'], cos: ['cos(60°)', '1/2'], tan: ['tan(45°)', '1'], cot: ['cot(45°)', '1'], sec: ['sec(60°)', '2'], csc: ['csc(30°)', '2'],
    arcsin: ['arcsin(1/2)', 'pi/6', '30°'], arccos: ['arccos(1/2)', 'pi/3', '60°'], arctan: ['arctan(1)', 'pi/4', '45°'], arccot: ['arccot(1)', 'pi/4', '45°'], arcsec: ['arcsec(2)', 'pi/3', '60°'], arccsc: ['arccsc(2)', 'pi/6', '30°'],
    sinh: ['sinh(0)', '0'], cosh: ['cosh(0)', '1'], tanh: ['tanh(0)', '0'], coth: ['coth(ln(3))', '5/4'], sech: ['sech(0)', '1'], csch: ['csch(ln(2))', '4/3'],
    lim: ['lim(sin(x)/x,x,0)', '1'], 'lim+': ['lim(1/x,x,0,+)', 'inf'], 'lim-': ['lim(1/x,x,0,-)', '-inf'], '∞': ['lim(1/x,x,inf)', '0'],
    diff: ['diff(x^2,x)', '2x'], 'diff-v': ['diff(t^3,t)', '3t^2'], 'diff-n': ['diff(x^3,x,2)', '6x'],
    int: ['int(2x,x)', 'x^2+C'], 'int-v': ['int(3t^2,t)', 't^3+C'], 'int-ab': ['int(2x,x,0,3)', '9'],
    arsinh: ['arsinh(3/4)', 'ln(2)'], arcosh: ['arcosh(5/4)', 'ln(2)'], artanh: ['artanh(3/5)', 'ln(2)'], arcoth: ['arcoth(5/4)', 'ln(3)'], arsech: ['arsech(4/5)', 'ln(2)'], arcsch: ['arcsch(4/3)', 'ln(2)'],
  };

  // Строка подсказки: элементы для layout.js и то же словами
  const line = (parts, sign) => ({ rows: [parts.flatMap((a, i) => [...(i ? [sign] : []), ...Calc.editor.formula.fromAst(a, { answer: true })[0]])], label: parts.map(Calc.ui.answer.speak).join(sign === '=' ? ' = ' : ' → ') });
  function example([from, rad, deg], angle) {
    const a = parse(from), b = parse(angle === 'deg' && deg ? deg : rad);
    return line([a, b], a.t === 'rel' ? { t: 'text', v: ' → ' } : '=');
  }

  function of(word, params) {
    return { title: t(`${word}.0`, params), text: t(`${word}.1`, params), lines: [], more: '', off: '' };
  }
  function key(k, { angle = 'rad', upper = false } = {}) {
    if (upper && k.upper) return of('keys.capital', { name: k.upper });
    const word = k.action === 'angle' ? `keys.angle-${angle}` : k.word;
    const tip = of(word, { name: k.name }), id = k.word.startsWith('keys.') ? k.id : '';
    if (Object.hasOwn(DEFINITIONS, id)) tip.lines.push(line([parse(DEFINITIONS[id])]));
    if (Object.hasOwn(EXAMPLES, id)) tip.lines.push(example(EXAMPLES[id], angle));
    if (k.menu) tip.more = t('tip.more');
    if (k.off) tip.off = t('tip.off');
    return tip;
  }

  Calc.ui.tips = { of, key, DEFINITIONS, EXAMPLES };
})();
