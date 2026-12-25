'use strict';
// Генераторы этапа 1: печать и разбор обратны друг другу, путь через nerdamer не меняет значение.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ast, parse, print, numeric } = require('./load.js').core;
const { check, cases, rng, randomTree, randomExpression } = require('./gen/random.js');

test('генератор повторяем: одно зерно — одно дерево', () => {
  assert.deepEqual(randomTree(rng(7)), randomTree(rng(7)));
  assert.notDeepEqual(randomTree(rng(7)), randomTree(rng(8)));
});

test('parse(print(ast)) даёт то же дерево', () => {
  const seen = new Set();
  check({
    seed: 1, count: 2000, make: (r) => randomTree(r, { depth: r.int(1, 5) }),
    test: (tree) => {
      ast.some(tree, (n) => { seen.add(n.t); return false; });
      assert.deepEqual(parse(print(tree)), tree);
      assert.deepEqual(JSON.parse(JSON.stringify(tree)), tree);
      assert.ok(ast.equal(tree, ast.map(tree, (x) => x)));
    },
  });
  if (!process.env.CALC_SEED) assert.deepEqual([...seen].sort(), Object.keys(ast.SLOTS).sort(), 'генератор создаёт все типы узлов');
});

const POINTS = [{ x: 0.37, y: 1.6 }, { x: 2.3, y: 0.45 }, { x: -0.62, y: 0.81 }, { x: -1.7, y: -2.4 }, { x: 5.1, y: -0.33 }];

// Генератор обходит места, где ошибается сама nerdamer (примеры ниже, в тесте об известных ошибках):
// дробная степень или корень от произведения, частного, минуса и другой дробной степени; модуль сложного выражения; деление на частное.
const fractional = (n) => n.t === 'root' || (n.t === 'pow' && ast.rational(n.n)?.q !== 1n);
const quotient = (n) => n.t === 'div' || (['mul', 'neg'].includes(n.t) && ast.children(n).some(quotient));
function safeForNerdamer(e) {
  return !ast.some(e, (n) => {
    if (n.t === 'abs') return !['num', 'sym', 'const', 'fn'].includes(n.x.t);
    if (n.t === 'div' && quotient(n.b)) return true;
    if (n.t === 'pow' && n.n.t === 'neg' && quotient(n.x)) return true;
    if (!fractional(n)) return false;
    return ['mul', 'div', 'neg', 'pct', 'deg', 'mixed', 'abs'].includes(n.x.t) || ast.some(n.x, fractional) || (n.x.t === 'num' && n.x.v.includes('.'));
  });
}
// Огромные промежуточные значения (sec(exp(sinh(4)))) не сравнить из-за округления.
const moderate = (e, p) => !ast.some(e, (n) => !(Math.abs(numeric.value(n, p)) < 1e6));

test('путь через nerdamer не меняет значение', () => {
  const stats = { compared: 0, refused: 0 };
  let made = 0;
  check({
    seed: 100000, count: 1000,
    make: (r) => { // берём выражения, определённые хотя бы в одной точке
      for (;;) {
        const e = randomExpression(r, { depth: r.int(1, 3) });
        if (safeForNerdamer(e) && POINTS.some((p) => moderate(e, p))) return e;
      }
    },
    test: (e) => {
      made++;
      const source = print.nerdamer(e);
      let answer;
      try { answer = nerdamer(source); } catch { stats.refused++; return; }
      const back = parse.nerdamer(answer);
      for (const p of POINTS) {
        if (!moderate(e, p)) continue;
        const a = numeric.value(e, p), b = numeric.value(back, p);
        assert.ok(b !== undefined && Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a)), `${source} → ${print(back)}; ${JSON.stringify(p)}: ${a} и ${b}`);
        stats.compared++;
      }
    },
  });
  if (!process.env.CALC_SEED) {
    assert.ok(stats.refused <= made * 0.02, `nerdamer отказал в ${stats.refused} случаях`);
    assert.ok(stats.compared >= cases(1000), `сравнений всего ${stats.compared}`);
  }
});

// Почему ответ nerdamer нельзя показывать без проверки. Если тест упал после обновления библиотеки,
// ошибка исправлена: уберите строку и ослабьте safeForNerdamer.
test('известные ошибки nerdamer: numeric их видит', () => {
  for (const [text, env] of [
    ['sqrt(-y*e)', { y: -2.4 }], // теряет минус: √e·√y
    ['((-x)*(y/pi))^(1/3)', { x: 0.37, y: 1.6 }], // то же под кубическим корнем: другой знак
    ['abs(1/y)^2', { y: 1.6 }], // y² вместо 1/y²
    ['abs(csc(e)-x^2)', { x: 0.37 }], // раскрывает модуль без оснований
    ['e*pi*x^(-2)/(y*x/(e*pi))', { x: 0.37, y: 1.6 }], // теряет множители при делении на частное
    ['sqrt(x^(2/3))', { x: -0.62 }], // ∛x вместо |∛x|
    ['sin(arctan(3.1)^(1/4))', {}], // не замечает степень
    ['((pi+x)/sqrt(7.5))^(1/3)', { x: 0.37 }], // неверный множитель
  ]) {
    const e = parse(text);
    const a = numeric.value(e, env), b = numeric.value(parse.nerdamer(nerdamer(print.nerdamer(e))), env);
    assert.ok(a !== undefined && (b === undefined || Math.abs(a - b) > 1e-3), `${text}: ${a} и ${b}`);
  }
});
