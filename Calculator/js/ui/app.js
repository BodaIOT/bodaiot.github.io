'use strict';
// Сборка экрана: редактор, поле ввода, ответ, экранная и физическая клавиатура.
// Этап 9 заменит здесь расчёт (сейчас он идёт прямо в странице) и подключит историю и настройки.
(function () {
  const { render, keyboard, physical } = Calc.ui;
  const $ = (id) => document.getElementById(id);
  const app = $('app'), entry = $('entry'), output = $('answer'), clear = $('clear');
  const DELAY = 150; // пауза после последнего нажатия

  const ed = Calc.editor.create();
  let angle = 'rad', field = null, timer = 0;

  function solve() {
    clearTimeout(timer);
    const { state, ast } = ed.read();
    // Старый ответ под изменённым вводом не остаётся
    render.answer(output, { kind: state === 'ready' ? 'empty' : state }, { ast });
    if (state !== 'ready') return;
    timer = setTimeout(() => {
      let result;
      try { result = Calc.engine.solve(ast, { angle }); } catch (e) { console.error(e); result = { kind: 'failed' }; }
      render.answer(output, result, { ast });
      output.parentElement.scrollTop = 0;
    }, DELAY);
  }
  let shown = '';
  function changed() {
    field?.draw();
    entry.classList.toggle('filled', !ed.isEmpty);
    clear.hidden = ed.isEmpty;
    const now = JSON.stringify(ed.rows);
    if (now === shown) return; // курсор передвинулся, задача та же
    shown = now;
    solve();
  }
  const run = (command) => { ed.run(command); changed(); };

  const kb = keyboard($('keyboard'), {
    host: app,
    run,
    action(name) {
      if (name !== 'angle') return; // история: этап 9
      angle = angle === 'rad' ? 'deg' : 'rad';
      kb.setAngle(angle);
      solve();
    },
  });

  clear.innerHTML = Calc.ui.icons.sign('clear');
  $('settings').innerHTML = Calc.ui.icons.sign('gear');
  clear.addEventListener('click', () => run('clear'));

  document.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, textarea, select')) return;
    const what = physical(e), { menu, menuOwner } = kb;
    const focused = document.activeElement?.closest?.('button');
    const press = e.key === 'Enter' || e.key === ' ';
    if (menu) { // в открытом меню стрелки выбирают пункт
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
      if (step || press || what?.escape) {
        e.preventDefault();
        if (step) menu.step(step); else if (press) menu.choose(); else menu.close();
        return;
      }
      if (what) { menu.close(); menuOwner?.blur(); }
    }
    // Клавиша выбрана клавишей Tab: Enter и пробел нажимают её. После набора с клавиатуры выбор снимается
    if (focused && press) return;
    if (!what) { if (e.key === ' ') e.preventDefault(); return; }
    if (what.escape) return;
    e.preventDefault();
    focused?.blur();
    if (what.run) ed.run(what.run); else ed.type(what.type);
    changed();
  });

  render.ready.then(() => {
    field = render.input($('field'), ed);
    changed();
    new ResizeObserver(() => field.draw()).observe(entry); // поворот экрана: курсор остаётся на виду
    app.classList.add('ready');
  });
})();
