'use strict';
// Случайные данные с фиксированным зерном: одно зерно — всегда одни и те же задачи.
//
//   const r = rng(42); r.int(-5, 5); r.pick(['a', 'b']); r.chance(0.3); r.real(0, 1)
//   randomTree(r, { depth: 4 })            случайное дерево из всех узлов AST (для разбора и печати)
//   randomExpression(r, { depth: 3, vars }) вычислимое выражение без редких узлов (для сверки значений)
//   cases(2000)                            число случаев с учётом CALC_CASES
//   check({ seed, count, make, test, show })  прогон: у каждого случая своё зерно seed + i; при падении
//       в сообщении зерно и задача. Повторить один случай: CALC_SEED=<зерно> npm test
const { ast: A, print } = require('../load.js').core;

function rng(seed) { // mulberry32
  let s = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0; // соседние зёрна не должны давать похожие начала
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    real: (lo, hi) => lo + next() * (hi - lo),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
  };
}

const cases = (n) => Math.max(1, Math.round(n * Number(process.env.CALC_CASES || 1)));

function check({ seed, count, make, test, show = (x) => print(x) }) {
  const only = process.env.CALC_SEED;
  const seeds = only ? [Number(only)] : Array.from({ length: cases(count) }, (_, i) => seed + i);
  for (const s of seeds) {
    const task = make(rng(s));
    try { test(task); } catch (e) {
      const at = e.stack.indexOf('\n    at ');
      e.message = `зерно ${s}, задача: ${show(task)}\n${e.message}`;
      e.stack = e.message + (at < 0 ? '' : e.stack.slice(at)); // раннер печатает stack
      throw e;
    }
  }
}

const SYMBOLS = [A.sym('x'), A.sym('x'), A.sym('y'), A.sym('S'), A.sym('C'), A.sym('x', '1'), A.sym('a', 'ab'), A.sym('α'), A.sym('λ', 'n')];

function leaf(r) {
  switch (r.int(0, 5)) {
    case 0: case 1: return A.num(r.int(0, 20));
    case 2: return A.num(`${r.int(0, 99)}.${r.int(0, 999)}`);
    case 3: return A.constant(r.pick(A.CONSTANTS));
    default: return r.pick(SYMBOLS);
  }
}

function randomTree(r, { depth = 4, top = true } = {}) {
  const sub = () => randomTree(r, { depth: depth - 1, top: false });
  if (top && r.chance(0.25)) {
    const rel = () => A.rel(r.pick(A.RELATIONS), sub(), sub());
    return r.chance(0.5) ? rel() : A.system(Array.from({ length: r.int(2, 4) }, () => (r.chance(0.85) ? rel() : sub())));
  }
  if (depth <= 0 || r.chance(0.1)) return leaf(r);
  const v = () => r.pick(SYMBOLS);
  const many = () => Array.from({ length: r.int(2, 4) }, sub);
  switch (r.int(0, 19)) {
    case 0: case 1: return A.add(...many());
    case 2: case 3: return A.mul(...many());
    case 4: return A.neg(sub());
    case 5: case 6: return A.div(sub(), sub(), r.chance(0.3));
    case 7: case 8: return A.pow(sub(), sub());
    case 9: return A.root(sub(), r.chance(0.5) ? 2 : sub());
    case 10: return A.abs(sub());
    case 11: return A.fact(sub());
    case 12: return A.pct(sub());
    case 13: return r.chance(0.6) ? A.mixed(r.int(0, 30), r.int(0, 9), r.int(1, 9)) : A.mixed(sub(), sub(), sub());
    case 14: return A.fn(r.pick(A.FUNCTIONS), sub());
    case 15: return A.log(r.chance(0.3) ? 10 : sub(), sub());
    case 16: return A.deg(sub(), ...r.pick([[], [sub()], [sub(), sub()]]));
    case 17: return A.diff(sub(), v(), r.chance(0.5) ? 1 : sub());
    case 18: return r.chance(0.5) ? A.int(sub(), v()) : A.int(sub(), v(), sub(), sub());
    default: return A.lim(sub(), v(), sub(), r.pick(['both', '+', '-']));
  }
}

const BASIC = ['sin', 'cos', 'tan', 'arcsin', 'arccos', 'arctan', 'arccot', 'sinh', 'cosh', 'tanh', 'arsinh', 'arcosh', 'artanh', 'ln', 'exp', 'cot', 'sec', 'csc', 'sign'];

function randomExpression(r, { depth = 3, vars = ['x', 'y'], functions = BASIC } = {}) {
  const sub = (d = depth - 1) => randomExpression(r, { depth: d, vars, functions });
  if (depth <= 0 || r.chance(0.1)) {
    if (r.chance(0.55)) return A.sym(r.pick(vars));
    return r.pick([() => A.num(r.int(1, 9)), () => A.num(r.int(1, 9)), () => A.num(`${r.int(0, 9)}.${r.int(1, 9)}`), () => A.constant('pi'), () => A.constant('e')])();
  }
  switch (r.int(0, 15)) {
    case 0: case 1: return A.add(sub(), sub());
    case 2: return A.sub(sub(), sub());
    case 3: case 4: return A.mul(sub(), sub());
    case 5: case 6: return A.div(sub(), sub());
    case 7: return A.neg(sub());
    case 8: return A.pow(sub(), r.pick([2, 3, -1, -2]));
    case 9: return A.pow(sub(), A.div(r.int(1, 5), r.int(2, 5)));
    case 10: return r.chance(0.5) ? A.sqrt(sub()) : A.root(sub(), r.int(3, 5));
    case 11: return A.abs(sub());
    case 12: return A.log(r.pick([2, 3, 10]), sub());
    case 13: return r.pick([() => A.pct(sub()), () => A.mixed(r.int(1, 9), r.int(1, 5), r.int(2, 9)), () => A.deg(r.int(1, 90), r.int(0, 59)), () => A.fact(r.int(0, 6))])();
    default: return A.fn(r.pick(functions), sub());
  }
}

module.exports = { rng, cases, check, randomTree, randomExpression };
