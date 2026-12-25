'use strict';
// «Графики»: очередь поиска особых точек, DOM нет. Сам поиск в tools/graphs-points.js, точные значения — решатель в Worker.
//
//   const search = Calc.ui.graphsSearch({ runner: () => Calc.ui.runner(…), found(groups, задача) });
//   search.start({ lines, box, size, values, angle })     прежний поиск отменяется
//       lines: [{ id, color, base, model }]   base — до подстановки ползунков, model — после
//   search.now(задача)                 то же сразу, если прошлый раз занял немного: → группы или null
//   search.stop()                      отменить
// Ответ приходит вместе со своей задачей: к этому времени на поле может быть уже другое.
//
// Группа: { key, kind: 'cross' | 'zeros' | 'start' | 'peaks', title, colors, points, notes, extra }.
// Считаем порциями, чтобы страница не замирала; когда точки найдены, решатель по одной паре даёт точные значения.
(function () {
  const G = Calc.tools.graphs, P = G.points, { t } = Calc.i18n;
  const SLICE = 10, LIVE = 14, REMEMBER = 80, HEAVY = 400; // мс на порцию; мс, при которых считаем на каждом кадре; ответов решателя; мс
  const TITLE = { cross: 'graphs.points', zeros: 'graphs.zeros', start: 'graphs.start', peaks: 'graphs.peaks' };

  let runner = null; // один на страницу: worker долго загружается
  const solved = new Map();

  function tasksOf({ lines, box, size }) {
    const out = [];
    const task = (kind, a, b, find) => out.push({ kind, a, b, key: `${kind} ${a.id} ${b?.id ?? ''}`, find });
    lines.forEach((a, i) => { for (const b of lines.slice(0, i)) task('cross', b, a, () => P.meet(b.model, a.model, box, size)); });
    for (const a of lines) task('zeros', a, null, () => P.meet(a.model, P.AXIS.x, box, size));
    for (const a of lines) task('start', a, null, () => P.meet(a.model, P.AXIS.y, box, size));
    for (const a of lines) task('peaks', a, null, () => P.peaks(a.model, box, size));
    return out;
  }
  // Сбой на одной паре не должен отнимать точки у остальных: о ней молчим на экране, но не в консоли
  function attempt(task) { try { return task.find(); } catch (e) { console.error(e); return null; } }
  const letters = (task, values) => JSON.stringify([task.a, task.b].filter(Boolean).flatMap((l) => l.base.letters).map((k) => [k, values[k]]));
  const question = (task, { values, angle }) => `${angle} ${JSON.stringify([task.a.base.rel, task.b?.base.rel ?? 0])} ${letters(task, values)}`;

  function group(task, r, job) {
    const same = r.same ?? '', answer = task.kind === 'cross' || task.kind === 'zeros' ? solved.get(question(task, job)) : undefined;
    let { points } = r, extra = [], infinite = false;
    if (answer && !same) ({ points, extra, infinite } = P.match(points, answer, [task.a.model, task.b?.model ?? P.AXIS.x], job.box, job.size, job.angle));
    const notes = [];
    if (same && task.kind === 'cross') notes.push(t(same === 'all' ? 'graphs.sameAll' : 'graphs.samePart'));
    if (points.length && infinite) notes.push(t('graphs.infinite')); else if (r.many) notes.push(t('graphs.many'));
    return { key: task.key, kind: task.kind, title: t(TITLE[task.kind]), colors: [task.a, task.b].filter(Boolean).map((l) => l.color), points: same === 'all' ? [] : points, notes, extra: extra.slice(0, 12) };
  }
  const shown = (g) => g.points.length || g.notes.length || g.extra.length;

  function graphsSearch({ runner: create, found }) {
    let timer = 0, id = 0, cost = Infinity;

    function assemble(tasks, results, job) {
      found(tasks.map((task, i) => results[i] && group(task, results[i], job)).filter((g) => g && shown(g)), job);
    }
    function ask(tasks, results, job, mine) {
      const queue = tasks.map((task, i) => [task, results[i]]).filter(([task, r]) => r && (task.kind === 'cross' || task.kind === 'zeros') && !r.same && !solved.has(question(task, job)));
      (function next() {
        const pair = queue.shift();
        if (!pair || mine !== id) return;
        runner ??= create();
        const [task] = pair, start = performance.now(), key = question(task, job);
        runner.run(P.exactly(task.a.base, task.b?.base ?? P.AXIS.x, job.values), { angle: job.angle }, {
          busy() {},
          done(result) {
            if (solved.size >= REMEMBER) solved.delete(solved.keys().next().value);
            solved.set(key, result);
            if (mine !== id) return;
            assemble(tasks, results, job);
            if (!(runner.inline && performance.now() - start > HEAVY)) next(); // без Worker долгий расчёт держал бы страницу
          },
        });
      })();
    }
    function stop() { clearTimeout(timer); id++; runner?.cancel(); }

    function start(job) {
      stop();
      const mine = id, tasks = tasksOf(job), results = [];
      let spent = 0;
      (function go() {
        const from = performance.now();
        while (results.length < tasks.length && performance.now() - from < SLICE) results.push(attempt(tasks[results.length]));
        spent += performance.now() - from;
        if (mine !== id) return;
        const busy = results.length < tasks.length;
        if (busy) { timer = setTimeout(go, 0); return; }
        cost = spent;
        assemble(tasks, results, job);
        ask(tasks, results, job, mine);
      })();
    }
    function now(job) {
      if (cost > LIVE) return null;
      stop();
      const from = performance.now(), tasks = tasksOf(job), results = tasks.map(attempt);
      cost = performance.now() - from;
      return tasks.map((task, i) => results[i] && group(task, results[i], job)).filter((g) => g && shown(g));
    }
    return { start, now, stop, get empty() { return cost === Infinity; } };
  }

  Calc.ui.graphsSearch = graphsSearch;
})();
