'use strict';
// Сборка экрана: разделы и меню, редактор, поле ввода, расчёт, ответ, клавиатуры, история и настройки.
(function () {
  const { render, keyboard, physical, prefs, store, tips, tooltip } = Calc.ui;
  const $ = (id) => document.getElementById(id);
  const app = $('app'), entry = $('entry'), output = $('answer'), clear = $('clear');
  const KEEP = 2000; // столько ответ должен продержаться, чтобы попасть в историю
  const { PAUSE, needed } = Calc.ui.runner;

  // Страница открывается с пустым вводом (просьба пользователя). Прежние версии хранили его и список товаров: убираем
  const ed = Calc.editor.create();
  for (const key of ['draft', 'prices']) store.drop(key);
  Calc.ui.storage(() => sessionStorage).drop('draft');
  let field = null;

  // ---- Расчёт ----
  const here = document.currentScript.src;
  const newRunner = () => Calc.ui.runner({
    create() {
      const w = new Worker(new URL(`../worker.js${new URL(here).search}`, here));
      w.postMessage({ scripts: needed([...document.scripts].map((s) => s.src)) });
      return w;
    },
    solve: Calc.engine.solve,
  });
  const runner = newRunner();
  let kind = 'empty', warning = 0, keep = 0;
  let last = null, drawn = ''; // результат на экране; при какой ширине и каком размере формул он нарисован
  const metrics = () => `${entry.clientWidth} ${getComputedStyle(entry).getPropertyValue('--scale')}`;
  let solved = null; // ответ на экране: { rows, ast, result, angle }, пока не записан в историю

  // Ввод можно нарисовать — под ответом кнопка в «Графики»
  const plot = Calc.ui.parts.button('plot', () => { Calc.ui.graphs.add(plottable()); go('graphs'); }, Calc.ui.parts.sign('graphs', ''), document.createElement('span'));
  const plottable = () => Calc.tools.graphs.fromInput(ed.rows, prefs.value.angle);
  const plotWords = () => { plot.lastChild.textContent = Calc.i18n.t('graphs.plot'); };
  plotWords();
  plot.hidden = true;
  output.after(plot);

  function show(result) {
    plot.hidden = ['empty', 'busy', 'unsupported', 'incomplete'].includes(result.kind) || !plottable().length;
    if (result.kind === 'empty' && kind === 'empty') return;
    kind = result.kind;
    last = result;
    drawn = metrics();
    render.answer(output, result);
    output.parentElement.scrollTop = 0;
  }
  function record() {
    clearTimeout(keep);
    if (solved) history.add(solved.rows, solved.ast, solved.result, solved.angle);
    solved = null;
  }
  function solve() {
    clearTimeout(warning);
    clearTimeout(keep);
    solved = null;
    const { state, ast } = ed.read(), { angle } = prefs.value;
    if (state !== 'ready') {
      runner.cancel();
      if (state === kind) return; // то же предупреждение остаётся на месте
      show({ kind: 'empty' });
      // Предупреждение ждёт той же паузы, что и расчёт: иначе при наборе 1+2+3 оно мигало бы после каждого знака
      if (state !== 'empty') warning = setTimeout(show, PAUSE, { kind: state });
      return;
    }
    show({ kind: 'empty' }); // старый ответ под изменённым вводом не остаётся
    const rows = structuredClone(ed.rows);
    runner.run(ast, { angle }, {
      busy: () => show({ kind: 'busy' }),
      done(result) {
        show(result);
        solved = { rows, ast, result, angle };
        keep = setTimeout(record, KEEP);
      },
    });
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
  function wipe() { // стёрли случайно — задача ждёт в истории, даже недописанная
    record();
    if (!ed.isEmpty) history.keep(structuredClone(ed.rows), ed.read().ast, prefs.value.angle);
    run('clear');
  }

  // ---- Панели ----
  const history = Calc.ui.history(store);
  const upright = matchMedia('(orientation: portrait)'); // на горизонтальном экране меню и так сбоку
  const go = (section) => route.go(section);
  const sheet = Calc.ui.sheet(app, { ...Calc.ui.panels({
    history,
    prefs,
    close: () => route.close(),
    pick(past) {
      record();
      ed.load(past.rows);
      if (past.angle) prefs.set({ angle: past.angle }); // ответ должен получиться тот же
      changed();
    },
  }), pick: Calc.ui.picker.view(() => route.close()), menu: Calc.ui.menu.panel({ go, current: () => route.now.section }) }, () => route.close());

  // ---- Разделы ----
  const menu = Calc.ui.menu($('menu'), { go });
  const screens = Calc.ui.frames($('stage'), { calculator: $('section-calculator') }, {
    choose(request) { Calc.ui.picker.ask(request); route.open('pick'); },
    runner: newRunner,
  });
  const route = Calc.ui.route({
    history: window.history,
    location: window.location,
    allowed: (name) => ['history', 'settings'].includes(name) || (name === 'menu' && upright.matches) || (name === 'pick' && Calc.ui.picker.ready),
    show({ section, overlay }, before) {
      sheet.show(overlay, !!before);
      if (section === before?.section) return;
      kb?.release();
      menu.mark(section);
      screens.show(section);
      heading(section);
    },
  });
  function heading(section) {
    const { title } = Calc.ui.sections.find((s) => s.id === section);
    $('title').textContent = document.title = title;
  }
  window.addEventListener('popstate', route.popped);
  upright.addEventListener?.('change', () => { if (route.now.overlay === 'menu') route.close(); });
  window.addEventListener('storage', (e) => {
    if (e.key !== null && e.key !== Calc.ui.storage.PREFIX + 'history') return;
    store.fresh('history');
    if (sheet.current === 'history') sheet.refresh();
  });

  // ---- Клавиатуры ----
  let kb = null;
  tooltip.start();
  route.start();
  kb = keyboard($('keyboard'), {
    host: app,
    run,
    action(name) {
      if (name === 'angle') prefs.set({ angle: prefs.value.angle === 'rad' ? 'deg' : 'rad' });
      if (name === 'clear') wipe();
      if (name === 'history') { record(); route.open('history'); } // решённое только что уже должно быть в списке
    },
  });
  kb.setAngle(prefs.value.angle);
  prefs.watch(({ angle }, before) => {
    if (angle === before.angle) return;
    kb.setAngle(angle);
    solve();
  });

  // Язык сменили в настройках, в другой вкладке или в браузере. Набранное и открытая панель остаются
  Calc.i18n.watch(() => {
    if (route.now.overlay === 'pick') route.close(); // список единиц принадлежит разделу, а тот создаётся заново
    Calc.ui.translate();
    heading(route.now.section);
    menu.words();
    plotWords();
    kb.words();
    field?.draw();
    if (last) render.answer(output, last);
    screens.words();
    sheet.refresh();
  });

  for (const [id, word] of [['clear', 'chrome.clear'], ['settings', 'chrome.settings'], ['menu-button', 'chrome.menu']]) tooltip.add($(id), () => tips.of(word));
  clear.innerHTML = Calc.ui.icons.sign('clear');
  $('settings').innerHTML = Calc.ui.icons.sign('gear');
  $('settings').addEventListener('click', () => route.open('settings'));
  $('menu-button').innerHTML = Calc.ui.icons.sign('menu');
  $('menu-button').addEventListener('click', () => route.open('menu'));
  clear.addEventListener('click', wipe);

  document.addEventListener('keydown', (e) => { // при открытой панели сюда ничего не доходит: см. sheet.js
    if (route.now.section !== 'calculator') return; // в других разделах свои поля
    const what = physical(e), { menu, menuOwner } = kb;
    const focused = document.activeElement?.closest?.('button, a');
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
    new ResizeObserver(() => { // поворот экрана: курсор остаётся на виду, длинный ответ подгоняется заново
      if (!entry.clientWidth) return; // открыт другой раздел
      field.draw();
      if (!last || drawn === metrics()) return;
      drawn = metrics();
      render.answer(output, last);
    }).observe(entry);
    app.classList.add('ready');
  });
})();
