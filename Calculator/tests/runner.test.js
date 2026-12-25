'use strict';
// Расчёт: пауза, лимит, устаревшие ответы, работа без Worker. Часы и worker поддельные; настоящий js/worker.js — в конце.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Calc = require('./load.js');
const { runner } = Calc.ui;
const { PAUSE, SLOW, LIMIT, GRACE, BOOT, LONGEST_PAUSE } = runner;
const { parse, print } = Calc.core;

function fakeClock() {
  let now = 0, ids = 0;
  const list = new Map();
  return {
    set(fn, ms) { list.set(++ids, { fn, at: now + ms }); return ids; },
    clear(id) { list.delete(id); },
    now: () => now,
    spend(ms) { now += ms; }, // поток занят: время идёт, таймеры стоят
    pass(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...list].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        list.delete(next[0]);
        now = Math.max(now, next[1].at);
        next[1].fn();
      }
      now = Math.max(now, end);
    },
  };
}
// ready: false — worker ещё грузится
function setup({ ready = true, create, solve = () => { throw new Error('в этом потоке считать не должны'); } } = {}) {
  const clock = fakeClock(), workers = [], log = [];
  const make = () => {
    const w = { sent: [], dead: false, postMessage(m) { w.sent.push(m); }, terminate() { w.dead = true; }, say(data) { w.onmessage?.({ data }); } };
    workers.push(w);
    if (ready) clock.set(() => w.say({ ready: true }), 0);
    return w;
  };
  const r = runner({ create: create || make, solve, clock });
  clock.pass(0);
  const ask = (name) => r.run(name, { angle: 'rad' }, { busy: () => log.push(`${name}…`), done: (x) => log.push(`${name}: ${x.kind}`) });
  return { clock, workers, log, r, ask, get w() { return workers.at(-1); } };
}

test('обычный ответ: одна задача после паузы, индикатора нет', () => {
  const s = setup();
  s.ask('a');
  s.clock.pass(PAUSE - 1);
  assert.equal(s.w.sent.length, 0);
  s.clock.pass(1);
  assert.deepEqual(s.w.sent, [{ id: 1, ast: 'a', options: { angle: 'rad' } }]);
  s.clock.pass(SLOW - 1);
  s.w.say({ id: 1, result: { kind: 'value' } });
  s.clock.pass(60000);
  assert.deepEqual(s.log, ['a: value']);
  assert.equal(s.workers.length, 1);
});

test('быстрый набор: считается только последнее', () => {
  const s = setup();
  for (const name of 'abcde') { s.ask(name); s.clock.pass(PAUSE - 50); }
  s.clock.pass(PAUSE);
  assert.deepEqual(s.w.sent.map((m) => m.ast), ['e']);
});

test('индикатор только после SLOW', () => {
  const s = setup();
  s.ask('a');
  s.clock.pass(PAUSE + SLOW - 1);
  assert.deepEqual(s.log, []);
  s.clock.pass(1);
  assert.deepEqual(s.log, ['a…']);
});

test('устаревший ответ не показывается', () => {
  const s = setup();
  s.ask('a');
  s.clock.pass(PAUSE);
  s.ask('b');
  s.w.say({ id: 1, result: { kind: 'solutions' } }); // пришёл уже после нового нажатия
  s.clock.pass(PAUSE);
  s.w.say({ id: 1, result: { kind: 'solutions' } }); // и ещё раз, повторно
  s.w.say({ id: 2, result: { kind: 'value' } });
  assert.deepEqual(s.log, ['b: value']);
  assert.equal(s.workers.length, 1, 'worker успел закончить, пересоздавать его незачем');
});

test('worker занят старой задачей: новая ждёт GRACE, потом worker заменяется', () => {
  const s = setup();
  s.ask('a');
  s.clock.pass(PAUSE);
  s.ask('b');
  s.clock.pass(PAUSE + GRACE - 1);
  assert.equal(s.workers.length, 1);
  assert.equal(s.w.sent.length, 1);
  s.clock.pass(1);
  assert.equal(s.workers.length, 2);
  assert.ok(s.workers[0].dead);
  assert.deepEqual(s.w.sent.map((m) => m.ast), ['b']);
  s.clock.pass(LIMIT - 1);
  s.w.say({ id: 2, result: { kind: 'value' } });
  assert.deepEqual(s.log, ['b…', 'b: value']);
});

test('старая задача закончила в отсрочку: новая уходит в тот же worker', () => {
  const s = setup();
  s.ask('a');
  s.clock.pass(PAUSE);
  s.ask('b');
  s.clock.pass(PAUSE + 100);
  s.w.say({ id: 1, result: { kind: 'solutions' } });
  s.clock.pass(GRACE);
  assert.equal(s.workers.length, 1);
  s.w.say({ id: 2, result: { kind: 'value' } });
  assert.equal(s.log.at(-1), 'b: value');
});

test('лимит: failed, worker пересоздан, следующая задача считается', () => {
  const s = setup();
  s.ask('a');
  s.clock.pass(PAUSE + LIMIT - 1);
  assert.deepEqual(s.log, ['a…']);
  s.clock.pass(1);
  assert.deepEqual(s.log, ['a…', 'a: failed']);
  assert.ok(s.workers[0].dead);
  s.ask('b');
  s.clock.pass(PAUSE);
  assert.equal(s.workers.length, 2);
  s.w.say({ id: 2, result: { kind: 'value' } });
  assert.equal(s.log.at(-1), 'b: value');
});

test('отменённая задача: ответа и индикатора нет, зависший worker всё равно заменяется', () => {
  const s = setup();
  s.ask('a');
  s.clock.pass(PAUSE);
  s.r.cancel();
  s.clock.pass(LIMIT);
  assert.deepEqual(s.log, []);
  assert.equal(s.workers.length, 2);
  s.r.cancel();
});

test('загрузка worker в лимит расчёта не входит', () => {
  const s = setup({ ready: false });
  s.ask('a');
  s.clock.pass(LIMIT + 3000);
  assert.deepEqual(s.log, ['a…']);
  s.w.say({ ready: true });
  assert.equal(s.w.sent.length, 1);
  s.clock.pass(LIMIT - 1);
  s.w.say({ id: 1, result: { kind: 'value' } });
  assert.equal(s.log.at(-1), 'a: value');
});

test('Worker запрещён, сломан или не загрузился: считаем в этом потоке', () => {
  const solve = (ast) => ({ kind: 'value', ast });
  const denied = setup({ create: () => { throw new Error('SecurityError'); }, solve });
  assert.equal(denied.r.inline, true);
  denied.ask('a');
  denied.clock.pass(PAUSE);
  assert.deepEqual(denied.log, ['a: value']);

  for (const fail of [(s) => s.w.say({ broken: 'сеть' }), (s) => s.w.onerror({}), (s) => s.clock.pass(BOOT)]) {
    const s = setup({ ready: false, solve });
    s.ask('a');
    s.clock.pass(PAUSE);
    fail(s);
    s.clock.pass(0);
    assert.equal(s.log.at(-1), 'a: value');
    assert.ok(s.workers[0].dead);
    assert.equal(s.r.inline, true);
  }
});

test('сбой самого worker во время расчёта: failed и новый worker', () => {
  const s = setup();
  s.ask('a');
  s.clock.pass(PAUSE);
  s.w.onerror({});
  s.clock.pass(0);
  assert.deepEqual(s.log, ['a: failed']);
  assert.equal(s.workers.length, 2);
  assert.equal(s.r.inline, false);
});

test('в этом потоке: долгий расчёт удлиняет паузу, набор её сбрасывает, исключение даёт failed', () => {
  let clock, count = 0, cost = 2000;
  const s = setup({ create: () => { throw new Error(); }, solve: (ast) => { count++; clock.spend(cost); if (ast === 'bad') throw new Error('проверка'); return { kind: 'value' }; } });
  clock = s.clock;
  s.ask('a');
  clock.pass(PAUSE);
  assert.equal(count, 1);
  for (const name of 'bcd') { s.ask(name); clock.pass(LONGEST_PAUSE - 1); }
  assert.equal(count, 1, 'пока набирают, расчёт не начинается');
  clock.pass(1);
  assert.deepEqual(s.log.slice(-1), ['d…'], 'индикатор до расчёта');
  cost = 10;
  clock.pass(100);
  assert.deepEqual(s.log, ['a: value', 'd…', 'd: value']);
  s.ask('e');
  clock.pass(PAUSE);
  assert.equal(s.log.at(-1), 'e: value', 'быстрый расчёт возвращает обычную паузу');
  const { error } = console;
  console.error = () => {};
  try { s.ask('bad'); clock.pass(PAUSE); } finally { console.error = error; }
  assert.equal(s.log.at(-1), 'bad: failed');
});

// Настоящий worker.js с теми файлами, которые ему пришлёт страница.
test('worker: ядра без редактора и экрана хватает, ответ проходит через postMessage', () => {
  const root = path.join(__dirname, '..'), out = [];
  const list = runner.needed(Calc.scripts().map((x) => x.src));
  assert.ok(list.length > 10 && list.every((src) => /\?v=/.test(src) && !/editor|\/ui\//.test(src)), list.join());
  const self = vm.createContext({ console, performance, structuredClone });
  vm.runInContext('globalThis.self = globalThis', self);
  self.postMessage = (m) => out.push(structuredClone(m));
  const read = (src) => fs.readFileSync(path.join(root, src.replace(/\?.*/, '')), 'utf8');
  self.importScripts = (...all) => { for (const src of all) vm.runInContext(read(src), self); };
  vm.runInContext(read('js/worker.js'), self);
  self.onmessage({ data: { scripts: list } });
  assert.deepEqual(out.pop(), { ready: true });
  for (const [text, angle, want] of [['sin(30)', 'deg', '1/2'], ['x^2-5x+6=0', 'rad', 'x=2 x=3'], ['x+y=3;x-y=1', 'rad', 'x=2; y=1'], ['x^2-1', 'rad', '(x-1)*(x+1)']]) {
    self.onmessage({ data: { id: 7, ast: parse(text), options: { angle } } });
    const { id, result } = out.pop();
    assert.equal(id, 7);
    assert.equal(result.main.map(print).join(' '), want, text);
    assert.deepEqual(JSON.parse(JSON.stringify(result)), JSON.parse(JSON.stringify(Calc.engine.solve(parse(text), { angle }))), text);
  }
  self.importScripts = () => { throw new Error('нет сети'); };
  self.onmessage({ data: { scripts: list } });
  assert.match(out.pop().broken, /нет сети/);
});
