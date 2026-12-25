'use strict';
// Единственная обёртка над nerdamer. Ошибка, отказ или непонятный ответ: null, исключений нет.
// Ответу верить нельзя: вызывающий обязан сверить его (exact.js или core.numeric).
//
//   cas.run(source => объект nerdamer)   любое обращение к библиотеке: null вместо исключения
//   cas.expression('factor', ast)        nerdamer('factor(…)') → AST
(function () {
  const { parse, print } = Calc.core;

  function run(f) {
    try { return f(globalThis.nerdamer); } catch { return null; }
  }
  const expression = (name, ast) => run((n) => parse.nerdamer(n(`${name}(${print.nerdamer(ast)})`)));

  Calc.engine.cas = { run, expression };
})();
