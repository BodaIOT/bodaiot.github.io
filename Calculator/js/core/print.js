'use strict';
// AST → текст.
//
//   print(ast)            текст, который parse разбирает в то же самое дерево: для тестов, истории и отладки
//   print.nerdamer(ast)   синтаксис nerdamer (одно выражение или отношение, не система)
//   print.nerdamerName(key)  'x' → 'v_x', 'x_1' → 'v_x_1': имя переменной для solve и solveSystem
//
// Все переменные для nerdamer получают приставку v_: S, C и другие буквы у него заняты.
// Углы для nerdamer всегда в радианах: выражение режима deg сначала пропустите через ast.toRadians.
(function () {
  const A = Calc.core.ast;
  const ADD = 1, NEG = 2, MUL = 3, POW = 4, POST = 5, ATOM = 6;
  const LEVEL = { add: ADD, neg: NEG, mul: MUL, div: MUL, mixed: MUL, pow: POW, fact: POST, pct: POST, deg: POST };
  const isInt = (n) => n.t === 'num' && !n.v.includes('.');
  const isNum = (n, v) => n.t === 'num' && n.v === v;
  const plainMixed = (a) => isInt(a.n) && isInt(a.a) && isInt(a.b);

  function level(a) {
    return a.t === 'mixed' && !plainMixed(a) ? ATOM : LEVEL[a.t] || ATOM;
  }

  // Общая часть обоих режимов; leaf печатает остальные узлы.
  function printer(leaf, forNerdamer) {
    const at = (a, min) => (level(a) < min ? `(${show(a)})` : show(a));
    function show(a) {
      switch (a.t) {
        case 'add': return a.args.map((x, i) => {
          if (i === 0) return at(x, NEG);
          return x.t === 'neg' ? '-' + at(x.x, MUL) : '+' + at(x, MUL);
        }).join('');
        case 'neg': return '-' + at(a.x, MUL);
        case 'mul': return a.args.map((x, i) => at(x, i ? POW : MUL)).join('*');
        case 'div': return at(a.a, MUL) + (a.inline && !forNerdamer ? '÷' : '/') + at(a.b, POW);
        case 'pow': return at(a.x, POST) + '^' + at(a.n, forNerdamer ? ATOM : POW);
        case 'rel': return show(a.l) + a.op + show(a.r);
        default: return leaf(a, show, at);
      }
    }
    return show;
  }

  function symbol(a) {
    if (!a.sub) return a.name;
    return a.name + (/^(?:\d+|[A-Za-z])$/.test(a.sub) ? '_' + a.sub : `_{${a.sub}}`);
  }

  const print = printer((a, show, at) => {
    const call = (name, ...args) => `${name}(${args.map((x) => (typeof x === 'string' ? x : show(x))).join(',')})`;
    const angular = (x) => (x.t === 'num' ? x.v : `(${show(x)})`);
    switch (a.t) {
      case 'num': return a.v;
      case 'sym': return symbol(a);
      case 'const': return a.name;
      case 'abs': return call('abs', a.x);
      case 'fact': return (a.x.t === 'fact' ? `(${show(a.x)})` : at(a.x, POST)) + '!';
      case 'pct': return at(a.x, POST) + '%';
      case 'mixed': return plainMixed(a) ? `${a.n.v} ${a.a.v}/${a.b.v}` : call('mixed', a.n, a.a, a.b);
      case 'root': return isNum(a.n, '2') ? call('sqrt', a.x) : call('root', a.n, a.x);
      case 'fn': return call(a.name, a.x);
      case 'log': return isNum(a.base, '10') ? call('log', a.x) : call('log', a.base, a.x);
      case 'deg': return at(a.d, POST) + '°' + (a.m ? angular(a.m) + "'" : '') + (a.s ? angular(a.s) + '"' : '');
      case 'system': return a.rows.map(show).join('; ');
      case 'diff': return isNum(a.n, '1') ? call('diff', a.x, a.v) : call('diff', a.x, a.v, a.n);
      case 'int': return a.lo ? call('int', a.x, a.v, a.lo, a.hi) : call('int', a.x, a.v);
      case 'lim': return a.side === 'both' ? call('lim', a.x, a.v, a.to) : call('lim', a.x, a.v, a.to, a.side);
      default: throw new TypeError('Неизвестный узел ' + a.t);
    }
  }, false);

  const nerdamerName = (key) => 'v_' + key;
  const NERD_FN = { ln: 'log' };
  for (const f of A.ARC) NERD_FN[f] = 'a' + f.slice(3); // arcsin → asin
  for (const f of A.ARH) NERD_FN[f] = 'a' + f.slice(2); // arsinh → asinh
  const SIDES = { both: 'both', '+': 'right', '-': 'left' };

  // Знак числового выражения без переменных или undefined.
  function signOf(a) {
    const v = A.freeVars(a).length ? undefined : Calc.core.numeric.value(a);
    return v === undefined ? undefined : Math.sign(v);
  }

  // Узлы, которых у nerdamer нет или которые он понимает иначе, заменяем равными.
  function lower(a) {
    const pi = A.constant('pi');
    switch (a.t) {
      case 'pct': return lower(A.div(a.x, 100));
      case 'mixed': return lower(A.add(a.n, A.div(a.a, a.b)));
      case 'deg': {
        const parts = [a.d];
        if (a.m) parts.push(A.div(a.m, 60));
        if (a.s) parts.push(A.div(a.s, 3600));
        return lower(A.div(A.mul(A.add(...parts), pi), 180));
      }
      case 'root': return isNum(a.n, '2') ? A.map(a, lower) : lower(A.pow(a.x, A.div(1, a.n)));
      case 'fn':
        if (a.name === 'arccot') return lower(A.sub(A.div(pi, 2), A.fn('arctan', a.x))); // наш arccot в (0; π)
        if (a.name === 'sign') return signOf(a.x) === undefined ? A.map(a, lower) : A.num(signOf(a.x));
        return A.map(a, lower);
      case 'abs': // модуль числа nerdamer раскрывает с ошибкой: abs(6.6-pi) у него отрицательный
        return signOf(a.x) === undefined ? A.map(a, lower) : lower(signOf(a.x) < 0 ? A.neg(a.x) : a.x);
      default: return A.map(a, lower);
    }
  }

  const showNerdamer = printer((a, show) => {
    const call = (name, ...args) => `${name}(${args.map((x) => (typeof x === 'string' ? x : show(x))).join(',')})`;
    switch (a.t) {
      case 'num': return a.v;
      case 'sym': return nerdamerName(A.key(a));
      case 'const': return a.name === 'inf' ? 'Inf' : a.name;
      case 'abs': return call('abs', a.x);
      case 'fact': return call('factorial', a.x);
      case 'root': return call('sqrt', a.x);
      case 'fn': return call(NERD_FN[a.name] || a.name, a.x);
      case 'log': return call('log', a.x, a.base);
      case 'diff': return call('diff', a.x, a.v, a.n);
      case 'int': return a.lo ? call('defint', a.x, a.v, a.lo, a.hi) : call('integrate', a.x, a.v);
      case 'lim': return call('limit', a.x, a.v, a.to, SIDES[a.side]);
      default: throw new TypeError('nerdamer не понимает узел ' + a.t);
    }
  }, true);

  print.nerdamer = (ast) => showNerdamer(lower(ast));
  print.nerdamerName = nerdamerName;
  Calc.core.print = print;
})();
