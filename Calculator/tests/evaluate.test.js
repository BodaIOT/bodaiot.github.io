'use strict';
// Вид ответа на эталонах этапа 2 (tests/cases/evaluate.js) и поведение на краях.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { ast: A, parse, print, numeric } = Calc.core;
const { solve, forms, exact: X, cas } = Calc.engine;
const cases = require('./cases/evaluate.js');

const show = (x) => (x.approx ? '≈' : '') + print(x);
const lines = (r) => (r.kind === 'value' ? [...r.main, ...r.alt].map(show) : [r.kind]);
function table(rows, options) {
  for (const [text, ...want] of rows) assert.deepEqual(lines(solve(parse(text), options)), want, text);
}

test('числа: главный ответ и альтернативные формы', () => table(cases.numbers));
test('режим deg', () => table(cases.degrees, { angle: 'deg' }));
test('выражения с буквами', () => table(cases.letters));

test('не определено: комплексная форма только у корней из отрицательных', () => {
  for (const [text, complex] of cases.undefinedValues) {
    const r = solve(parse(text));
    assert.equal(r.kind, 'undefined', text);
    assert.deepEqual(r.alt.map(show), complex ? [complex] : [], text);
  }
  assert.equal(solve(parse('tan(90)'), { angle: 'deg' }).kind, 'undefined');
  assert.equal(solve(parse('1/sin(180)'), { angle: 'deg' }).kind, 'undefined');
});

test('чего пока не решаем: failed, а не исключение и не выдумка', () => {
  for (const text of cases.failed) assert.equal(solve(parse(text)).kind, 'failed', text);
});

test('вид результата: все поля, incomplete, trivial, exact', () => {
  assert.deepEqual(solve(null), { kind: 'incomplete', main: [], alt: [], complex: [], integer: [], exact: true });
  assert.equal(solve(undefined).kind, 'incomplete');
  assert.equal(solve(parse('5')).trivial, true);
  assert.equal(solve(parse('x')).trivial, true);
  assert.equal(solve(parse('2+3')).trivial, undefined);
  assert.equal(solve(parse('sqrt(2)')).exact, true);
  assert.equal(solve(parse('2^1000')).exact, false);
  const r = solve(parse('sqrt(2)/2+x'));
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r, 'результат проходит через JSON и postMessage');
});

test('ввод не меняется, повторный расчёт даёт то же', () => {
  for (const text of ['1/(x-1)+1/(x+2)', 'sin(pi/12)+log(2,5)', '2ln(x)+ln(3)']) {
    const e = parse(text), copy = JSON.parse(JSON.stringify(e)), first = solve(e);
    solve(parse('log(7)+arcsin(1/2)'), { angle: 'deg' }); // настройки прошлого расчёта не должны влиять
    assert.deepEqual(solve(e), first, text);
    assert.deepEqual(e, copy, text);
  }
});

test('громадные входы не вешают расчёт', () => {
  for (const text of ['2^100000', '1000!', '100000!', '2^2^100', '9^9^9^9', '(10^30)!', '2^(2^20)', '(1/3+1/7)^20000', '(2/3)^90000+(3/5)^50000', '1.5^100000', '(x+y+z)^50', '(x+1)^1000000', '((x+1)^20+(y+1)^20)^20',
    '((((x+1)^2+1)^2+1)^2+1)^2', '1/(sqrt(2)+sqrt(3)+sqrt(5)+sqrt(7)+sqrt(11)+sqrt(13))', '123456789012345678901234567891/987654321098765432109876543211', 'sqrt(123456789012345678901234567891)', '(1+sqrt(2)+sqrt(3))^3000', 'x^1000-1', '(x^40-1)/(x^30-1)',
    'sin(10^30)', '(a+b+c+d)^6/(a+b)^3', '(sin(x)+cos(x)+tan(x))^6']) {
    const start = performance.now();
    const r = solve(parse(text));
    const ms = performance.now() - start;
    assert.ok(ms < 1500, `${text}: ${Math.round(ms)} мс`);
    assert.ok(['value', 'failed'].includes(r.kind), text);
  }
});

test('десятичная запись: 10 знаков полностью, иначе 6 с округлением', () => {
  const q = (p, d) => show(forms.decimal(X.Q(BigInt(p), BigInt(d))));
  for (const [p, d, want] of [
    [1, 8, '0.125'], [-5, 4, '-1.25'], [1, 1024, '0.0009765625'], [1, 2048, '≈0.000488281'], [2, 3, '≈0.666667'], [-2, 3, '≈-0.666667'], [1, 3000, '≈0.000333333'], [999999999, 1000000001, '≈1'], [1, 70000000, '≈1.428571*10^(-8)'], [10, 1, '10'],
  ]) assert.equal(q(p, d), want, `${p}/${d}`);
  assert.equal(show(forms.approx(123456.7891234)), '≈123456.789123');
  assert.equal(show(forms.approx(-1.5e20)), '≈-1.5*10^20');
  assert.equal(show(forms.approx(0.00012345678)), '≈0.000123457');
  assert.equal(show(forms.scientific(1, 20.99999999999)), '≈10^21');
});

test('градусы, минуты и секунды', () => {
  const f = (text) => { const r = forms.dms(A.rational(parse(text))); return r && print(r); };
  assert.equal(f('30.25'), "30°15'");
  assert.equal(f('-1/3600'), "-0°0'1\"");
  assert.equal(f('45'), '45°');
  assert.equal(f('1/7'), null);
});

test('cas: ошибка и отказ nerdamer дают null', () => {
  assert.equal(cas.run(() => { throw new Error('сбой'); }), null);
  assert.equal(cas.expression('нет_такой_функции', parse('x')), null);
  assert.equal(print(cas.expression('factor', parse('x^2-1'))), '(x-1)*(x+1)');
});

// Неверный ответ библиотеки не должен дойти до экрана: подменяем её и смотрим, что разложение пропало.
test('неверное разложение от nerdamer отбрасывается', () => {
  const real = cas.expression;
  try {
    for (const wrong of ['(v_t_1-1)*(v_t_1+2)', '2*(v_t_1-1)*(v_t_1+1)', 'v_t_1/0', 'v_t_1^2+1']) {
      cas.expression = () => parse.nerdamer(wrong);
      assert.deepEqual(lines(solve(parse('x^2-1'))), ['x^2-1'], wrong);
    }
    cas.expression = () => null;
    assert.deepEqual(lines(solve(parse('x^2-1'))), ['x^2-1']);
  } finally { cas.expression = real; }
});

test('estimate: погрешность покрывает истинное значение, близкий к нулю знаменатель не выдаётся за число', () => {
  const e = (text, env) => numeric.estimate(parse(text), env);
  for (const [text, want] of [['sqrt(2)^2-2', 0], ['sin(pi)', 0], ['1/3', 1 / 3], ['(1+10^-12)^(10^12)', Math.E]]) {
    const r = e(text);
    assert.ok(Math.abs(r.v - want) <= r.e + 2e-12, `${text}: ${r.v} ± ${r.e}`);
  }
  assert.ok(Number.isNaN(e('1/(sqrt(3+2sqrt(2))-1-sqrt(2))').v));
  assert.equal(e('1/0'), undefined);
  assert.equal(e('sqrt(-4)'), undefined);
  assert.equal(e('x'), undefined);
  assert.equal(e('0*(1/x)', { x: 0 }), undefined);
});
