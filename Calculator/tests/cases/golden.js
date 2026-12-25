'use strict';
// Эталонные уравнения. roots: все действительные корни (для периодических: на [-10; 10]).
// f: левая часть минус правая, независимая от ядра; ею smoke.test.js проверяет сами эталоны.
const { sqrt, abs, sin, cos, tan, log, exp, PI } = Math;
const every = (start, step) => { const r = []; for (let x = start - 40 * step; x <= 10; x += step) if (x >= -10) r.push(x); return r; };
module.exports.equations = [
  { text: '5/x=32/4828', f: (x) => 5 / x - 32 / 4828, roots: [6035 / 8] }, // со скриншота: x = 6035/8 = 754 3/8 = 754,375
  { text: 'x^2-5x+6=0', f: (x) => x * x - 5 * x + 6, roots: [2, 3] },
  { text: 'x^2+1=0', f: (x) => x * x + 1, roots: [] }, // ниже строкой комплексные ±i
  { text: 'x^2-2x-1=0', f: (x) => x * x - 2 * x - 1, roots: [1 - sqrt(2), 1 + sqrt(2)] },
  { text: 'x^3-6x^2+11x-6=0', f: (x) => x ** 3 - 6 * x * x + 11 * x - 6, roots: [1, 2, 3] },
  { text: 'x^3-3x+1=0', f: (x) => x ** 3 - 3 * x + 1, roots: [2 * cos(2 * PI / 9), 2 * cos(4 * PI / 9), 2 * cos(10 * PI / 9)] },
  { text: 'x^4-5x^2+4=0', f: (x) => x ** 4 - 5 * x * x + 4, roots: [-2, -1, 1, 2] },
  { text: 'x^5-x-1=0', f: (x) => x ** 5 - x - 1, roots: [1.1673039782614187] },
  { text: 'sqrt(x+3)=x-3', f: (x) => sqrt(x + 3) - x + 3, roots: [6] }, // x=1 посторонний
  { text: 'abs(x-2)=5', f: (x) => abs(x - 2) - 5, roots: [-3, 7] },
  { text: '(x^2-1)/(x-1)=0', f: (x) => (x * x - 1) / (x - 1), roots: [-1] }, // x=1 вне ОДЗ
  { text: '1/(x-1)+1/(x+2)=1', f: (x) => 1 / (x - 1) + 1 / (x + 2) - 1, roots: [(1 - sqrt(13)) / 2, (1 + sqrt(13)) / 2] },
  { text: 'sqrt(x)+sqrt(x+5)=5', f: (x) => sqrt(x) + sqrt(x + 5) - 5, roots: [4] },
  { text: 'abs(x-1)+abs(x+2)=5', f: (x) => abs(x - 1) + abs(x + 2) - 5, roots: [-3, 2] },
  { text: '2^x=8', f: (x) => 2 ** x - 8, roots: [3] },
  { text: '4^x-3*2^x+2=0', f: (x) => 4 ** x - 3 * 2 ** x + 2, roots: [0, 1] },
  { text: 'e^(2x)-3e^x+2=0', f: (x) => exp(2 * x) - 3 * exp(x) + 2, roots: [0, log(2)] }, // ждём ln 2, а не 0,693…
  { text: '3^x=5^(x-1)', f: (x) => 3 ** x - 5 ** (x - 1), roots: [log(5) / log(5 / 3)] }, // ждём точный вид
  { text: 'ln(x)+ln(x-1)=ln(6)', f: (x) => log(x) + log(x - 1) - log(6), roots: [3] }, // x=-2 посторонний
  { text: 'log(2,x)+log(4,x)=3', f: (x) => log(x) / log(2) + log(x) / log(4) - 3, roots: [4] },
  { text: 'x*e^x=1', f: (x) => x * exp(x) - 1, roots: [0.5671432904097838] },
  { text: 'cos(x)=x', f: (x) => cos(x) - x, roots: [0.7390851332151607] },
  { text: 'sin(x)=2', f: (x) => sin(x) - 2, roots: [] },
  { text: 'sin(x)=1/2', f: (x) => sin(x) - 0.5, roots: [...every(PI / 6, 2 * PI), ...every(5 * PI / 6, 2 * PI)] },
  { text: 'cos(2x)=0', f: (x) => cos(2 * x), roots: every(PI / 4, PI / 2) },
  { text: 'tan(x)=1', f: (x) => tan(x) - 1, roots: every(PI / 4, PI) },
  { text: 'sin(x)+cos(x)=1', f: (x) => sin(x) + cos(x) - 1, roots: [...every(0, 2 * PI), ...every(PI / 2, 2 * PI)] },
  { text: 'sin(2x)=cos(x)', f: (x) => sin(2 * x) - cos(x), roots: [...every(PI / 2, PI), ...every(PI / 6, 2 * PI), ...every(5 * PI / 6, 2 * PI)] },
  { text: 'sin(x)^2-cos(x)=1', f: (x) => sin(x) ** 2 - cos(x) - 1, roots: [...every(PI / 2, PI), ...every(PI, 2 * PI)] }, // nerdamer теряет x = π + 2πk
];
