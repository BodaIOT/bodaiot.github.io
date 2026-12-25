'use strict';
// AST: конструкторы узлов, обход, сравнение. Полный список узлов — docs/ARCHITECTURE.md, раздел «AST».
//
// Узлы создавайте конструкторами: они держат единый (канонический) вид, на который рассчитаны
// сравнение, печать и «parse(print(ast)) даёт то же дерево»:
//   - num хранит неотрицательное число строкой; отрицательное это neg(num): num(-2) → neg(num('2'));
//   - add и mul плоские: add(add(a, b), c) → add(a, b, c); с одним аргументом возвращают сам аргумент;
//   - вычитание: add(a, neg(b)); минус у mixed и deg вынесен наружу: (−2) 3/8 → neg(mixed(2, 3, 8)).
// Все слоты (n у pow и root, v у diff/int/lim, d/m/s у deg…) — узлы, а не строки и не числа.
// Конструкторы принимают вместо узла число JS: pow(x, 2).
//
//   freeVars(ast)     → ['a', 'x', 'x_1'] — ключи свободных переменных по алфавиту (см. key)
//   children(ast)     → массив дочерних узлов
//   map(ast, fn)      → копия, где каждый дочерний узел заменён на fn(child); сам узел пересобран конструктором
//   some(ast, test)   → есть ли в дереве узел, для которого test(node) истинно
//   equal(a, b)       → одинаковы ли деревья (вид дроби inline не важен, порядок слагаемых важен)
//   rational(ast)     → { p, q } (BigInt, q > 0, дробь сокращена), если это точное рациональное число, иначе null
//   toRadians(ast)    → переписывает выражение режима deg в равное ему выражение в радианах
(function () {
  const SLOTS = {
    num: [], sym: [], const: [], add: ['args'], mul: ['args'],
    neg: ['x'], abs: ['x'], fact: ['x'], pct: ['x'], div: ['a', 'b'], mixed: ['n', 'a', 'b'],
    pow: ['x', 'n'], root: ['x', 'n'], fn: ['x'], log: ['base', 'x'], deg: ['d', 'm', 's'],
    rel: ['l', 'r'], system: ['rows'],
    diff: ['x', 'v', 'n'], int: ['x', 'v', 'lo', 'hi'], lim: ['x', 'v', 'to'],
  };
  const TRIG = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc'];
  const ARC = TRIG.map((f) => 'arc' + f);
  const HYP = TRIG.map((f) => f + 'h');
  const ARH = HYP.map((f) => 'ar' + f);
  const FUNCTIONS = [...TRIG, ...ARC, ...HYP, ...ARH, 'ln', 'exp', 'sign'];
  const CONSTANTS = ['pi', 'e', 'inf', 'i'];
  const RELATIONS = ['=', '<', '>', '<=', '>='];

  // '1.5e-7' → '0.00000015'; '.5' → '0.5'; '5.' → '5'
  function decimal(text) {
    const m = /^(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(text);
    if (!m || !(m[1] + m[2])) throw new TypeError('Не число: ' + text);
    let [, int, frac] = m;
    const e = Number(m[3] || 0);
    if (Math.abs(e) > 5000) throw new RangeError('Слишком большой порядок: ' + text);
    if (e > 0) { frac = frac.padEnd(e, '0'); int += frac.slice(0, e); frac = frac.slice(e); }
    if (e < 0) { int = int.padStart(-e, '0'); frac = int.slice(e) + frac; int = int.slice(0, e); }
    if (m[3]) { int = int.replace(/^0+(?=\d)/, ''); frac = frac.replace(/0+$/, ''); }
    return (int || '0') + (frac ? '.' + frac : '');
  }

  function num(v) {
    const s = String(v);
    return s[0] === '-' ? neg(num(s.slice(1))) : { t: 'num', v: decimal(s) };
  }
  const node = (x) => (typeof x === 'number' || typeof x === 'bigint' ? num(x) : x);
  function sym(name, sub) { return sub ? { t: 'sym', name, sub: String(sub) } : { t: 'sym', name }; }
  function constant(name) {
    if (!CONSTANTS.includes(name)) throw new TypeError('Нет константы ' + name);
    return { t: 'const', name };
  }
  function nary(t, empty) {
    return (...args) => {
      const flat = args.map(node).flatMap((a) => (a.t === t ? a.args : [a]));
      return flat.length === 0 ? num(empty) : flat.length === 1 ? flat[0] : { t, args: flat };
    };
  }
  const add = nary('add', 0);
  const mul = nary('mul', 1);
  const unary = (t) => (x) => ({ t, x: node(x) });
  const neg = unary('neg');
  const abs = unary('abs');
  const fact = unary('fact');
  const pct = unary('pct');
  const sub = (a, b) => add(a, neg(b));
  function div(a, b, inline) {
    const r = { t: 'div', a: node(a), b: node(b) };
    if (inline) r.inline = true;
    return r;
  }
  function mixed(n, a, b) {
    n = node(n);
    return n.t === 'neg' ? neg(mixed(n.x, a, b)) : { t: 'mixed', n, a: node(a), b: node(b) };
  }
  const pow = (x, n) => ({ t: 'pow', x: node(x), n: node(n) });
  const root = (x, n) => ({ t: 'root', x: node(x), n: node(n) });
  const sqrt = (x) => root(x, 2);
  function fn(name, x) {
    if (!FUNCTIONS.includes(name)) throw new TypeError('Нет функции ' + name);
    return { t: 'fn', name, x: node(x) };
  }
  const log = (base, x) => ({ t: 'log', base: node(base), x: node(x) });
  function deg(d, m, s) {
    d = node(d);
    if (d.t === 'neg') return neg(deg(d.x, m, s));
    if (s !== undefined && m === undefined) throw new TypeError('Секунды без минут');
    const r = { t: 'deg', d };
    if (m !== undefined) r.m = node(m);
    if (s !== undefined) r.s = node(s);
    return r;
  }
  function rel(op, l, r) {
    if (!RELATIONS.includes(op)) throw new TypeError('Нет отношения ' + op);
    return { t: 'rel', op, l: node(l), r: node(r) };
  }
  const system = (rows) => ({ t: 'system', rows });
  const diff = (x, v, n = 1) => ({ t: 'diff', x: node(x), v, n: node(n) });
  function int(x, v, lo, hi) {
    const r = { t: 'int', x: node(x), v };
    if (lo !== undefined) { r.lo = node(lo); r.hi = node(hi); }
    return r;
  }
  const lim = (x, v, to, side = 'both') => ({ t: 'lim', x: node(x), v, to: node(to), side });

  function children(a) {
    const slots = SLOTS[a.t];
    if (!slots) throw new TypeError('Неизвестный узел ' + a.t);
    return slots.flatMap((k) => (a[k] === undefined ? [] : a[k]));
  }

  function map(a, f) {
    const o = (x) => (x === undefined ? undefined : f(x));
    switch (a.t) {
      case 'num': case 'sym': case 'const': return a;
      case 'add': return add(...a.args.map((x) => f(x)));
      case 'mul': return mul(...a.args.map((x) => f(x)));
      case 'neg': case 'abs': case 'fact': case 'pct': return { t: a.t, x: f(a.x) };
      case 'div': return div(f(a.a), f(a.b), a.inline);
      case 'mixed': return mixed(f(a.n), f(a.a), f(a.b));
      case 'pow': return pow(f(a.x), f(a.n));
      case 'root': return root(f(a.x), f(a.n));
      case 'fn': return fn(a.name, f(a.x));
      case 'log': return log(f(a.base), f(a.x));
      case 'deg': return deg(f(a.d), o(a.m), o(a.s));
      case 'rel': return rel(a.op, f(a.l), f(a.r));
      case 'system': return system(a.rows.map((x) => f(x)));
      case 'diff': return diff(f(a.x), f(a.v), f(a.n));
      case 'int': return int(f(a.x), f(a.v), o(a.lo), o(a.hi));
      case 'lim': return lim(f(a.x), f(a.v), f(a.to), a.side);
      default: throw new TypeError('Неизвестный узел ' + a.t);
    }
  }

  const some = (a, test) => test(a) || children(a).some((c) => some(c, test));

  function equal(a, b) {
    if (a.t !== b.t || a.v?.t !== b.v?.t) return false;
    for (const k of ['name', 'sub', 'op', 'side']) if (a[k] !== b[k]) return false;
    if (a.t === 'num') return a.v === b.v;
    return SLOTS[a.t].every((k) => {
      if (a[k] === undefined || b[k] === undefined) return a[k] === b[k];
      const [p, q] = [[a[k]].flat(), [b[k]].flat()];
      return p.length === q.length && p.every((x, i) => equal(x, q[i]));
    });
  }

  // Имя переменной в значениях numeric и в freeVars: 'x' или 'x_1'.
  const key = (s) => (s.sub ? s.name + '_' + s.sub : s.name);

  function freeVars(ast) {
    const found = new Set();
    (function visit(a, bound) {
      if (a.t === 'sym') { if (!bound.includes(key(a))) found.add(key(a)); return; }
      if (a.t === 'diff') { visit(a.x, bound); visit(a.n, bound); return; } // производная зависит от точки
      if (a.t === 'int' && a.lo === undefined) { visit(a.x, bound); return; }
      if (a.t === 'int' || a.t === 'lim') {
        visit(a.x, [...bound, key(a.v)]);
        for (const k of ['lo', 'hi', 'to']) if (a[k]) visit(a[k], bound);
        return;
      }
      children(a).forEach((c) => visit(c, bound));
    })(ast, []);
    return [...found].sort();
  }

  const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a < 0n ? -a : a; };
  function ratio(p, q) {
    if (q === 0n) return null;
    const g = gcd(p, q) * (q < 0n ? -1n : 1n);
    return { p: p / g, q: q / g };
  }
  const MAX_POWER = 64n;
  function rational(a) {
    const all = (list) => { const r = []; for (const x of list) { const v = rational(x); if (!v) return null; r.push(v); } return r; };
    switch (a.t) {
      case 'num': {
        const [i, f = ''] = a.v.split('.');
        return ratio(BigInt(i + f), 10n ** BigInt(f.length));
      }
      case 'neg': { const r = rational(a.x); return r && { p: -r.p, q: r.q }; }
      case 'pct': { const r = rational(a.x); return r && ratio(r.p, r.q * 100n); }
      case 'add': { const r = all(a.args); return r && r.reduce((s, x) => ratio(s.p * x.q + x.p * s.q, s.q * x.q)); }
      case 'mul': { const r = all(a.args); return r && r.reduce((s, x) => ratio(s.p * x.p, s.q * x.q)); }
      case 'div': { const r = all([a.a, a.b]); return r && ratio(r[0].p * r[1].q, r[0].q * r[1].p); }
      case 'mixed': return rational(add(a.n, div(a.a, a.b)));
      case 'pow': {
        const r = all([a.x, a.n]);
        if (!r || r[1].q !== 1n) return null;
        const [{ p, q }, { p: n }] = r;
        if (n > MAX_POWER || n < -MAX_POWER || (p === 0n && n <= 0n)) return null;
        return n >= 0n ? ratio(p ** n, q ** n) : ratio(q ** -n, p ** -n);
      }
      default: return null;
    }
  }

  // Режим deg: аргумент sin…csc в градусах, ответ arcsin…arccsc в градусах.
  // Знак ° внутри аргумента тригонометрии ничего не меняет (sin(30°) = sin(30)), вне его 30° = 30·π/180.
  // Производные, интегралы и пределы всегда в радианах и остаются как есть.
  function toRadians(ast) {
    const PI = constant('pi');
    return (function go(a, angle) {
      if (a.t === 'diff' || a.t === 'int' || a.t === 'lim') return a;
      if (a.t === 'fn' && TRIG.includes(a.name)) return fn(a.name, div(mul(go(a.x, true), PI), 180));
      if (a.t === 'fn' && ARC.includes(a.name)) return div(mul(180, fn(a.name, go(a.x, false))), PI);
      if (a.t === 'deg' && angle) {
        const parts = [go(a.d, false)];
        if (a.m) parts.push(div(go(a.m, false), 60));
        if (a.s) parts.push(div(go(a.s, false), 3600));
        return add(...parts);
      }
      const linear = ['add', 'mul', 'neg', 'div', 'pct', 'abs', 'mixed'].includes(a.t);
      return map(a, (c) => go(c, angle && linear));
    })(ast, false);
  }

  Calc.core.ast = {
    num, sym, constant, add, sub, mul, neg, abs, fact, pct, div, mixed, pow, root, sqrt, fn, log, deg,
    rel, system, diff, int, lim,
    children, map, some, equal, key, freeVars, rational, toRadians,
    SLOTS, FUNCTIONS, CONSTANTS, RELATIONS, TRIG, ARC, HYP, ARH,
  };
})();
