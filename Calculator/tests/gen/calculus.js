'use strict';
// Случайные задачи анализа. Истина известна из построения или считается числами, решатель не участвует.
//
//   func(r, depth)      функция от x строкой: все функции клавиатуры
//   smooth(r, depth)    функция, производную от которой просим проинтегрировать
//   integrand(r)        { f, a, b }: функция и пределы для определённого интеграла
//   limit(r)            { text, value }: value — число, ±Infinity, 'none' или 'undefined'

const small = (r) => r.pick([1, 1, 2, 2, 3, 4, 5]);
const signed = (r) => (r.chance(0.3) ? -small(r) : small(r));
const num = (n) => (n < 0 ? `(${n})` : `${n}`);
const linear = (r) => { const a = signed(r), b = r.int(-4, 4); return `${num(a)}*x${b ? `+${num(b)}` : ''}`; };

const TRIG = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc'], ARC = ['arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc'];
const HYP = ['sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch'], ARH = ['arsinh', 'arcosh', 'artanh', 'arcoth', 'arsech', 'arcsch'];

function func(r, depth = 2) {
  if (depth <= 0) return r.pick(['x', 'x', `x^${r.int(2, 4)}`, `(${linear(r)})`, `${small(r)}`]);
  const sub = () => func(r, depth - 1), u = () => (r.chance(0.6) ? linear(r) : r.chance(0.5) ? 'x' : sub());
  switch (r.int(0, 13)) {
    case 0: return `(${sub()}+${sub()})`;
    case 1: return `(${sub()}-${sub()})`;
    case 2: case 3: return `(${sub()})*(${sub()})`;
    case 4: return `(${sub()})/(${sub()})`;
    case 5: return `(${sub()})^${r.pick([2, 3, -1, -2])}`;
    case 6: return `${r.pick(TRIG)}(${u()})`;
    case 7: return `${r.pick(ARC)}(${u()})`;
    case 8: return `${r.pick(HYP)}(${u()})`;
    case 9: return `${r.pick(ARH)}(${u()})`;
    case 10: return r.pick([`ln(${u()})`, `ln(abs(${u()}))`, `log(${r.int(2, 5)},${u()})`]);
    case 11: return r.pick([`e^(${u()})`, `${r.int(2, 5)}^(${u()})`, `exp(${u()})`]);
    case 12: return r.pick([`sqrt(${u()})`, `root(3,${u()})`, `abs(${u()})`]);
    default: return r.pick(['x^x', `x^(${sub()})`, `sign(${u()})`, `(${sub()})^(${r.pick(['1/2', '2/3', '3/2'])})`]);
  }
}

function smooth(r, depth = 2) {
  if (depth <= 0) return r.pick(['x', 'x', `x^${r.int(2, 3)}`, `(${linear(r)})`]);
  const sub = () => smooth(r, depth - 1), k = `(${linear(r)})`, sq = `(x^2+${small(r)})`;
  switch (r.int(0, 11)) {
    case 0: case 1: return `${num(signed(r))}*${sub()}+${sub()}`.replace(/^/, '(') + ')';
    case 2: case 3: return `${sub()}*${sub()}`;
    case 4: return `${sub()}/${r.pick([k, sq, 'x'])}`;
    case 5: return `${r.pick(['sin', 'cos', 'tan'])}${k}`;
    case 6: return `${r.pick(['arctan', 'arcsin', 'arsinh'])}(${r.pick(['x', 'x/2', '2x'])})`;
    case 7: return `ln(abs${k})`;
    case 8: return `ln${sq}`;
    case 9: return `e^${k}`;
    case 10: return r.pick([`sqrt${sq}`, `sqrt(${small(r)}-x^2)`, `sqrt${k}`]);
    default: return r.pick([`e^(-x^2)`, `sin(x)^${r.int(2, 3)}`, `ln(x)^2`, `sinh(x)`, `cosh(2x)`, `1/${k}`]);
  }
}

function integrand(r) {
  const p = small(r), q = small(r), k = r.int(1, 4), end = () => r.int(-4, 4);
  const make = r.pick([
    () => ({ f: `(${linear(r)})^${r.pick([1, 2, 3, -1, -2])}`, a: end(), b: end() }),
    () => ({ f: `1/(x^2+${num(r.int(-4, 4))}*x+${num(r.int(-5, 6))})`, a: end(), b: r.chance(0.3) ? 'inf' : end() }),
    () => ({ f: `(${linear(r)})/(x^2+${p})^${r.int(1, 2)}`, a: r.chance(0.3) ? '-inf' : end(), b: r.chance(0.3) ? 'inf' : end() }),
    () => ({ f: `1/(${p + q}+${p}*${r.pick(['sin', 'cos'])}(${k}*x))`, a: r.pick(['0', '-pi', '-pi/2']), b: r.pick(['pi', '2pi', 'pi/2', '3pi']) }),
    () => ({ f: `sin(${p}*x)^${r.int(1, 3)}*cos(${q}*x)^${r.int(0, 3)}`, a: r.pick(['0', '-pi/3']), b: r.pick(['pi', 'pi/2', '2pi/3', '5']) }),
    () => ({ f: `tan(${p}*x)^${r.int(1, 2)}`, a: r.pick(['0', '-pi/5']), b: r.pick(['pi/7', 'pi/4', 'pi']) }),
    () => ({ f: `x^${r.int(0, 3)}*e^(${num(r.chance(0.7) ? -p : p)}*x)`, a: r.int(-2, 2), b: r.chance(0.6) ? 'inf' : 3 }),
    () => ({ f: `x^${r.int(0, 2)}*ln(x)^${r.int(1, 2)}`, a: r.pick([0, 1, 2]), b: r.int(1, 5) }),
    () => ({ f: `abs(${linear(r)})`, a: end(), b: end() }),
    () => ({ f: `abs(x^2-${p})`, a: end(), b: end() }),
    () => ({ f: `x^(${r.pick(['-1/2', '-2/3', '1/2', '-1', '-3/2', '-1/3'])})`, a: r.pick([0, 1]), b: r.pick([2, 4, 'inf']) }),
    () => ({ f: `1/sqrt(${p * p}-x^2)`, a: r.pick([0, -p]), b: r.pick([p, `${p}/2`]) }),
    () => ({ f: `sqrt(x^2+${p})`, a: end(), b: end() }),
    () => ({ f: `sqrt(${p * p}-x^2)*x^${r.int(0, 2)}`, a: r.pick([0, -p]), b: p }),
    () => ({ f: `${r.pick(['arctan', 'arcsin'])}(x)*x^${r.int(0, 1)}`, a: 0, b: 1 }),
    () => ({ f: `e^(${num(-p)}*x)*sin(${q}*x)`, a: 0, b: r.pick(['inf', 'pi']) }),
    () => ({ f: `e^(${num(-p)}*x^2)`, a: r.pick([0, '-inf']), b: r.pick(['inf', 1]) }),
    () => ({ f: `1/(x^${r.int(3, 4)}+${p})`, a: 0, b: r.pick([1, 2, 'inf']) }),
    () => ({ f: `1/(e^(${p}*x)+${q})`, a: r.pick([0, -1]), b: r.pick([1, 'inf']) }),
    () => ({ f: `1/((1+${p}*x)*sqrt(x))`, a: r.pick([0, 1]), b: r.pick([4, 'inf']) }),
    () => ({ f: `sin(x)/(x+${p})`, a: 0, b: r.pick([1, 3]) }),
    () => ({ f: `cos(${p}*x^2)`, a: 0, b: r.pick([1, 2]) }),
  ]);
  return make();
}

// Множители с известным поведением у нуля: [строка от U, коэффициент, порядок]
const FACTORS = (r) => {
  const a = signed(r), b = small(r);
  return r.pick([
    [`sin(${num(a)}*U)`, a, 1], [`tan(${num(a)}*U)`, a, 1], [`arcsin(${num(a)}*U)`, a, 1], [`arctan(${num(a)}*U)`, a, 1], [`sinh(${num(a)}*U)`, a, 1],
    [`(e^(${num(a)}*U)-1)`, a, 1], [`ln(1+${num(a)}*U)`, a, 1], [`(${b + 1}^U-1)`, Math.log(b + 1), 1], [`(sqrt(1+${num(a)}*U)-1)`, a / 2, 1], [`(root(3,1+${num(a)}*U)-1)`, a / 3, 1],
    [`(1-cos(${num(a)}*U))`, (a * a) / 2, 2], [`(U-sin(U))`, 1 / 6, 3], [`(tan(U)-U)`, 1 / 3, 3], [`(e^U-1-U)`, 1 / 2, 2], [`(ln(1+U)-U)`, -1 / 2, 2], [`(cosh(${b}*U)-1)`, (b * b) / 2, 2],
    [`cos(${num(a)}*U)`, 1, 0], [`e^(${num(a)}*U)`, 1, 0], [`(${b}+U)`, b, 0], [`((1+${num(a)}*U)^(1/U))`, Math.exp(a), 0], [`(cos(U)^(${b}/U^2))`, Math.exp(-b / 2), 0],
  ]);
};
const GROWTH = (r) => { // [строка от x, старший коэффициент, «скорость» роста: lnx < x^p < e^x]
  const a = small(r), n = r.int(1, 3);
  return r.pick([[`ln(${a}*x)^${n}`, 1, [0, 0, n]], [`(${a}*x^${n}+${small(r)}*x-1)`, n === 1 ? 0 : a, [0, n, 0]], [`sqrt(${a * a}*x^2+x)`, a, [0, 1, 0]], [`e^(${a}*x)`, 1, [a, 0, 0]], [`(x+sin(x))`, 1, [0, 1, 0]], [`arctan(x)`, Math.PI / 2, [0, 0, 0]], [`root(3,x^2+x)`, 1, [0, 2 / 3, 0]]]);
};
function limit(r) {
  const kind = r.int(0, 5);
  if (kind <= 2) { // у точки: произведение эквивалентностей
    const top = [FACTORS(r), FACTORS(r)], down = [FACTORS(r)], c = r.pick([0, 0, 1, -2, 3]);
    let order = top[0][2] + top[1][2] - down[0][2], value = (top[0][1] * top[1][1]) / down[0][1], extra = '';
    if (order > 0 && r.chance(0.85)) { extra = `/U^${order}`; order = 0; }
    const side = r.pick(['', '', '+', '-']), text = `lim((${top.map((q) => q[0]).join('*')})/(${down[0][0]})${extra},x,${c}${side ? `,${side}` : ''})`.replaceAll('U', c ? `(x-${num(c)})` : 'x');
    if (order > 0) value = 0;
    if (order < 0) { const s = Math.sign(value), odd = order % 2 !== 0; value = side === '+' || !odd ? s * Infinity : side === '-' ? -s * Infinity : 'none'; }
    return { text, value };
  }
  if (kind === 3) { // рост на бесконечности
    const a = GROWTH(r), b = GROWTH(r);
    if (!a[1] || !b[1]) return limit(r);
    const d = a[2].map((x, i) => x - b[2][i]), lead = d.find((x) => Math.abs(x) > 1e-9) || 0;
    return { text: `lim(${a[0]}/${b[0]},x,inf)`, value: lead > 0 ? Infinity : lead < 0 ? 0 : a[1] / b[1] };
  }
  if (kind === 4) { // многочлены и сопряжённое
    const a = small(r), b = signed(r), c = signed(r), p = r.int(-5, 5);
    return r.pick([
      () => ({ text: `lim(sqrt(x^2+${num(b)}*x)-x,x,inf)`, value: b / 2 }),
      () => ({ text: `lim((x^2+${num(b - p)}*x+${num(-b * p)})/(x-${num(p)}),x,${p})`, value: p + b }),
      () => ({ text: `lim((1+${num(b)}/x)^(${num(c)}*x),x,inf)`, value: Math.exp(b * c) }),
      () => ({ text: `lim((${a}*x^2+x)/(${num(b)}*x^2-1),x,-inf)`, value: a / b }),
      () => ({ text: `lim(x*(ln(x+${a})-ln(x)),x,inf)`, value: a }),
      () => ({ text: `lim(x^${a}*ln(x),x,0,+)`, value: 0 }),
    ])();
  }
  const a = small(r), b = signed(r), p = r.int(-3, 3); // предела нет или функции нет
  return r.pick([
    () => ({ text: `lim(sin(${a}*x)+${b === 0 ? 1 : num(b)},x,inf)`, value: 'none' }),
    () => ({ text: `lim(cos(${a}/(x-${num(p)})),x,${p})`, value: 'none' }),
    () => ({ text: `lim(${num(b)}*abs(x-${num(p)})/(x-${num(p)}),x,${p})`, value: 'none' }),
    () => ({ text: `lim((x-${num(p)})*sin(${a}/(x-${num(p)})),x,${p})`, value: 0 }),
    () => ({ text: `lim(sqrt(x-${num(p)}),x,${p - 1})`, value: 'undefined' }),
    () => ({ text: `lim(arctan(${num(b)}/(x-${num(p)})),x,${p})`, value: 'none' }),
    () => ({ text: `lim(${a}^(1/x)+1,x,0)`, value: a === 1 ? 2 : 'none' }),
    () => ({ text: `lim(sin(${a}*x)*x^${r.int(-2, -1)},x,inf)`, value: 0 }),
  ])();
}

module.exports = { func, smooth, integrand, limit };
