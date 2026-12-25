'use strict';
// Расчёт, не мешающий набору. DOM здесь нет, проверяется в Node с поддельными worker и часами.
//
//   const runner = Calc.ui.runner({ create, solve });
//     create()   новый Worker с js/worker.js; исключение — Worker запрещён (file://), считаем в этом же потоке
//     solve      Calc.engine.solve для этого случая
//   runner.run(ast, options, { busy, done })   заменяет прежнюю задачу, о ней ничего больше не придёт
//     busy()         считает дольше SLOW          done(result)   ответ; вышло время или сбой — { kind: 'failed' }
//   runner.cancel()                            задача больше не нужна
//   runner.inline                              true: расчёт идёт в этом потоке
//
// Worker начинает расчёт через PAUSE после последнего нажатия и не может прерваться на полпути. Поэтому:
//   дольше LIMIT                      worker уничтожается и создаётся заново, ответ failed
//   занят устаревшей задачей          новая ждёт его GRACE, потом он тоже уничтожается: чаще всего он успевает закончить,
//                                     а новый worker должен заново загрузить библиотеку
//   не загрузился (ошибка или BOOT)   считаем в этом потоке
// В этом потоке расчёт прервать нечем (у ядра свои пределы, до 2,5 с), зато пауза растёт вслед за длительностью
// прошлого расчёта: пока набирают длинное уравнение, он не начинается.
(function () {
  const PAUSE = 150, SLOW = 300, LIMIT = 4000, GRACE = 300, BOOT = 15000, LONGEST_PAUSE = 900, PAINT = 40;
  const FAILED = { kind: 'failed' };
  const CLOCK = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id), now: () => performance.now() };

  function runner({ create, solve, clock = CLOCK }) {
    let job = null; // нужная сейчас задача: { id, ast, options, on, started, timers }
    let worker = null, ready = false, running = 0, guard = 0; // running — номер задачи в worker, guard — предел загрузки или расчёта
    let inline = false, last = 0, ids = 0;

    function cancel() {
      if (!job) return;
      for (const t of Object.values(job.timers)) clock.clear(t);
      job = null;
    }
    function finish(result) {
      const { on } = job;
      cancel();
      on.done(result);
    }

    // ---- Worker ----
    function kill() {
      clock.clear(guard);
      if (worker) { worker.onmessage = worker.onerror = null; worker.terminate(); }
      worker = null;
      ready = false;
      running = 0;
    }
    function spawn() {
      kill();
      if (job) clock.clear(job.timers.grace);
      try { worker = create(); } catch { return giveUp(); }
      worker.onmessage = ({ data }) => {
        if (data.broken) return giveUp();
        if (data.ready) { ready = true; clock.clear(guard); return pump(); }
        if (data.id !== running) return undefined;
        clock.clear(guard);
        running = 0;
        if (job?.id === data.id) return finish(data.result);
        return pump();
      };
      worker.onerror = (e) => { // свои исключения worker присылает ответом, сюда попадает только сбой самого worker
        e?.preventDefault?.();
        if (!ready) return giveUp();
        return restart();
      };
      guard = clock.set(giveUp, BOOT);
      return undefined;
    }
    function restart() {
      const mine = job && job.id === running;
      spawn();
      if (mine) finish(FAILED);
    }
    function giveUp() {
      kill();
      inline = true;
      if (job?.started) compute();
    }
    function pump() {
      if (!job?.started || !ready || running) return;
      clock.clear(job.timers.grace);
      running = job.id;
      guard = clock.set(restart, LIMIT);
      worker.postMessage({ id: job.id, ast: job.ast, options: job.options });
    }

    // ---- В этом потоке ----
    function compute() {
      const mine = job;
      if (last > SLOW) mine.on.busy(); // во время расчёта страница не рисует: индикатор нужен заранее
      mine.timers.start = clock.set(() => {
        const start = clock.now();
        let result;
        try { result = solve(mine.ast, mine.options); } catch (e) { console.error(e); result = FAILED; }
        last = clock.now() - start;
        finish(result);
      }, last > SLOW ? PAINT : 0);
    }

    function launch() {
      job.started = true;
      if (inline) return compute();
      job.timers.slow = clock.set(() => job.on.busy(), SLOW);
      if (running) job.timers.grace = clock.set(spawn, GRACE);
      return pump();
    }

    spawn();
    return {
      run(ast, options, on) {
        cancel();
        job = { id: ++ids, ast, options, on, started: false, timers: {} };
        job.timers.pause = clock.set(launch, inline ? Math.min(LONGEST_PAUSE, Math.max(PAUSE, last * 1.5)) : PAUSE);
      },
      cancel,
      get inline() { return inline; },
    };
  }

  // Какие из скриптов страницы нужны worker: ядро без редактора и экрана
  const needed = (list) => list.filter((src) => /\/(vendor\/|js\/(namespace\.js|core\/|engine\/))/.test('/' + src));

  Calc.ui.runner = Object.assign(runner, { needed, PAUSE, SLOW, LIMIT, GRACE, BOOT, LONGEST_PAUSE });
})();
