'use strict';
// Эталоны этапа 10 и вид ответа, который даёт несколько ближайших корней
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { parse, print, numeric } = Calc.core;
const { solve } = Calc.engine;
const { line } = require('./line.js');
const groups = require('./cases/acceptance.js');

for (const [name, rows] of Object.entries(groups)) {
  test(`эталоны приёмки: ${name}`, () => {
    for (const [text, want] of rows) assert.equal(line(solve(parse(text), { angle: name === 'degrees' ? 'deg' : 'rad' })), want, text);
  });
}

test('бесконечно много корней без формулы: ближайшие к нулю', () => {
  const near = (text) => { const r = solve(parse(text)); return r.kind === 'endless' ? r.main.map((q) => numeric.value(q.r)) : []; };
  const check = (text, want) => { const got = near(text); assert.equal(got.length, want.length, text); want.forEach((x, i) => assert.ok(Math.abs(got[i] - x) < 1e-5, `${text}: ${print(solve(parse(text)).main[i])}`)); };
  check('tan(x)=x', [-7.725252, -4.493409, 0, 4.493409, 7.725252]);
  check('x*sin(x)=1', [-2.772605, -1.114157, 1.114157, 2.772605]);
  check('(x+e)*root(4,x*cos(x))=root(4,4pi)', [0.180837, 1.54622, 4.713263, 7.853854, 10.995607]); // раньше показывались 24 корня, как будто других нет
  for (const text of ['abs(sin(x))=sin(x)', 'sin(1/x)=0', 'sin(1/x)=x', 'cos(x)=x/10', 'x^3+a*x+b=0']) assert.deepEqual(near(text), [], text); // промежутки, сгущение у нуля, буквы
});
