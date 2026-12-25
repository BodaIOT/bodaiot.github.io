'use strict';
// «Графики»: очередь поиска точек. Ответ приходит позже кадра, поэтому важно, к какой задаче он относится.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const G = Calc.tools.graphs, { parse } = Calc.core;

const line = (id, s) => { const base = G.classify(parse(s)); return { id, color: `c${id}`, base, model: G.fix(base, {}) }; };
const job = (sign, ...list) => ({ sign, lines: list.map((s, i) => line(i + 1, s)), box: { x0: -5, x1: 5, y0: -5, y1: 5 }, size: 0.02, values: {}, angle: 'rad' });
const until = async (ok) => { for (let i = 0; i < 400 && !ok(); i++) await pause(5); assert.ok(ok()); };
const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });
// Решатель без Worker, который отвечает с опозданием и на cancel не обращает внимания
const slow = (wait) => () => ({ run(ast, opts, on) { setTimeout(() => on.done(Calc.engine.solve(ast, opts)), wait); }, cancel() {} });

test('ответ назван своей задачей, десятичные точки раньше точных', async () => {
  const got = [], search = Calc.ui.graphsSearch({ runner: slow(5), found: (groups, { sign }) => got.push([sign, groups]) });
  search.start(job('A', 'y=x^2', 'y=2'));
  await until(() => got.at(-1)?.[1].some((g) => g.kind === 'cross' && g.points[0].exactX));
  assert.ok( got.every(([sign]) => sign === 'A'));
  const cross = (i) => got.at(i)[1].find((g) => g.kind === 'cross').points;
  assert.equal(cross(0).length, 2);
  assert.ok(!cross(0)[0].exactX);
  assert.equal(Calc.core.print(cross(-1)[0].exactX), '-sqrt(2)');
});

test('сбой на одной паре не отнимает точки у остальных', async () => {
  const got = [], search = Calc.ui.graphsSearch({ runner: slow(5), found: (groups) => got.push(groups) });
  const broken = job('A', 'y=x^2', 'y=x'), { error } = console;
  broken.lines.push({ ...broken.lines[0], id: 3, get model() { throw new RangeError('сбой'); } });
  const said = [];
  console.error = (e) => said.push(e);
  try { search.start(broken); await until(() => got.length); } finally { console.error = error; }
  assert.ok(said.length); // молчать о сбое нельзя
  assert.equal(got[0].find((g) => g.kind === 'cross').points.length, 2);
});

test('опоздавший ответ не выдаёт прежние точки за новые', async () => {
  const got = [], search = Calc.ui.graphsSearch({ runner: slow(30), found: (groups, { sign }) => got.push([sign, groups.filter((g) => g.kind === 'cross').length]) });
  search.start(job('A', 'y=x^2', 'y=3x'));
  await until(() => got.length); // десятичные готовы, решатель ещё думает
  search.stop(); // формулу удалили
  const before = got.length;
  await pause(120);
  assert.equal(got.length, before);
  search.start(job('B', 'y=3x'));
  await until(() => got.length > before);
  assert.deepEqual(got.slice(before).map(([s, n]) => [s, n]), got.slice(before).map(() => ['B', 0]));
});
