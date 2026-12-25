'use strict';
// Экранная клавиатура: панель действий, вкладки, сетки клавиш, буквы, долгое нажатие.
//
//   const kb = Calc.ui.keyboard(el, { host, run, action });
//     run(команда)     команда редактора      action('history')   действия панели, которые клавиатура сама не делает
//     host             элемент, внутри которого показывается меню
//   kb.setAngle('rad' | 'deg')   надпись на клавише rad; само переключение приходит как action('angle')
//   kb.words()       сменился язык: подписи заново
//   kb.show('main' | 'functions' | 'trig' | 'calculus' | 'letters')
//   kb.release()     закрыть меню и прервать удержание: калькулятор уходит с экрана
//   kb.menu          открытое меню (popup.js) или null: его слушает физическая клавиатура
//
// На широком экране группы клавиш стоят рядом: сколько и какие, решает groups.js, здесь только разметка (arrange).
//
// КОГДА СРАБАТЫВАЕТ НАЖАТИЕ
//   Обычная клавиша — сразу при касании. Клавиша с меню и клавиши прокручиваемой вкладки — когда палец отпущен,
//   но если раньше коснулся второй палец, то в этот момент: порядок набора сохраняется, ничего не теряется.
//   Click нужен только клавиатуре и скринридеру: у пальца и мыши всё сделано по pointer-событиям.
(function () {
  const LONG = 350, REPEAT_AFTER = 420, REPEAT_EVERY = 65, FLASH = 90;
  const WHOLE = 500; // с такой ширины вся тригонометрия видна без прокрутки и в одиночку
  const { keys, icons, popup, groups, tips, tooltip } = Calc.ui;
  const { t } = Calc.i18n;

  function keyboard(el, { host, run, action }) {
    const known = new Map(); // кнопка → клавиша из keys.js
    let menu = null, menuOwner = null, page = 'main', lastTab = 'main', shift = false, angle = 'rad';
    let count = 1, narrow = true; // групп рядом; тригонометрия листается вбок

    const make = (tag, className, parent) => { const e = document.createElement(tag); e.className = className; parent?.append(e); return e; };
    function button(k, className, parent) {
      const b = make('button', className, parent);
      b.type = 'button';
      known.set(b, k);
      tooltip.add(b, () => tips.key(k, state(k)));
      return b;
    }
    // Что сейчас значит клавиша: от этого зависят и подпись, и подсказка
    const backToDigits = () => page === 'letters' && count < 2;
    const state = (k) => ({ angle, upper: shift && !!k.upper, digits: backToDigits() });
    function name(b, k) {
      const special = (shift && k.upper) || k.action === 'angle' || k.action === 'letters';
      b.setAttribute('aria-label', special ? tips.key(k, state(k)).title : k.label);
    }
    function words() {
      for (const [b, k] of known) name(b, k);
      for (const k of keys.panel) if (k.caption) panelButtons[k.id].lastChild.textContent = t(k.caption);
      tabs.setAttribute('aria-label', t('app.layouts'));
      for (const id of Object.keys(grids)) {
        const title = t(id === 'letters' ? 'app.letters' : `tabs.${id}.0`);
        captions[id].textContent = title;
        grids[id].setAttribute('aria-label', title);
      }
      for (const [b, k] of known) if (k.decimal) face(b, k);
    }

    // ---- Разметка ----
    const panel = make('div', 'panel', el);
    const panelButtons = {};
    for (const k of keys.panel) {
      const b = panelButtons[k.id] = button(k, 'panel-key', panel);
      b.innerHTML = icons.sign(k.icon);
      if (k.wide) b.classList.add('panel-wide');
      if (k.caption) make('span', 'panel-text', b);
    }
    const body = make('div', 'pages', el);
    const tabs = make('div', 'tabs', body);
    tabs.setAttribute('role', 'tablist');
    const tabButtons = {};
    for (const k of keys.tabs) {
      const b = tabButtons[k.id] = button(k, 'tab', tabs);
      b.id = `tab-${k.id}`;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', `page-${k.id}`);
      b.innerHTML = icons.tab(k.id);
    }
    const grids = {}, captions = {};
    for (const [id, layout] of Object.entries(keys.pages)) {
      const caption = captions[id] = make('div', 'caption', body); // название группы, над которой нет вкладок
      caption.setAttribute('aria-hidden', 'true'); // то же сказано в aria-label группы
      const frame = grids[id] = make('div', `page page-${id}`, body);
      frame.id = `page-${id}`;
      if (layout.scroll) { // у мыши нет жеста вбок, колесо прокручивает
        frame.addEventListener('wheel', (e) => {
          if (!narrow || e.deltaX || e.shiftKey) return;
          frame.scrollLeft += e.deltaY;
          e.preventDefault();
        }, { passive: false });
      }
      const grid = make('div', 'grid', frame);
      grid.style.setProperty('--columns', layout.columns);
      for (const row of layout.rows) {
        for (const k of row) {
          if (!k) { make('div', 'key', grid); continue; }
          const b = button(k, 'key', grid);
          if (k.digit) b.classList.add('digit');
          if (k.menu) { b.classList.add('has-menu'); b.setAttribute('aria-haspopup', 'menu'); }
          face(b, k);
        }
      }
    }
    // Что нарисовано на клавише; у букв зависит от Shift
    function face(b, k) {
      const upper = shift && k.upper;
      if (k.action === 'shift') b.innerHTML = icons.sign('shift');
      else b.innerHTML = icons.key(upper ? '@' + upper : k.decimal ? Calc.i18n.decimal : k.icon);
      // Не disabled: у серой клавиши тоже есть подсказка, её видно и мышью, и по Tab
      if (k.off && !upper) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      if (k.upper) name(b, k);
    }

    function show(id) {
      page = id;
      const letters = id === 'letters';
      if (!letters) lastTab = id;
      arrange();
    }
    // Расставить группы: какие видны, в каких колонках и что над ними
    function arrange() {
      const { columns, tabs: names, tab, letters } = groups.plan(count, { page, slot: lastTab }), many = count > 1;
      el.classList.toggle('many', many);
      el.classList.toggle('two-groups', count === 2); // вкладки начинаются сразу за действиями: место «Стереть» отнимаем у них
      el.style.setProperty('--units', groups.unitsOf(count));
      el.style.setProperty('--gutters', count - 1);
      body.style.gridTemplateColumns = many ? columns.map((c) => `minmax(0, ${c.units}fr)`).join(' ') : '';
      for (const [id, frame] of Object.entries(grids)) {
        const at = columns.findIndex((c) => c.id === id), tabbed = names.includes(id);
        frame.hidden = at < 0;
        frame.style.gridColumn = captions[id].style.gridColumn = String(at + 1);
        captions[id].hidden = !many || at < 1 || (at === columns.length - 1 && names.length > 0);
        frame.setAttribute('role', tabbed ? 'tabpanel' : 'group');
      }
      tabs.hidden = !names.length;
      tabs.style.gridColumn = String(columns.length);
      tabs.style.setProperty('--tabs-count', names.length);
      for (const [id, b] of Object.entries(tabButtons)) {
        b.hidden = !names.includes(id);
        b.setAttribute('aria-selected', String(id === tab));
      }
      narrow = !many && el.clientWidth < WHOLE;
      grids.trig.classList.toggle('page-scroll', narrow);
      for (const b of grids.trig.querySelectorAll('button')) if (narrow) b.dataset.scroll = ''; else delete b.dataset.scroll;
      // Рядом с другими группами у букв четыре ряда, как у всех, в одиночку пять
      const { columns: across, span, wide } = keys.pages.letters, own = many ? wide.span : span;
      grids.letters.firstChild.style.setProperty('--columns', many ? wide.columns : across);
      for (const b of grids.letters.querySelectorAll('button')) b.style.gridColumn = `span ${own(known.get(b))}`;
      // Одна группа: кнопка меняет буквы на цифры. Несколько: цифры и так на виду, кнопка просто нажата
      panelButtons.letters.innerHTML = icons.sign(letters && !many ? '123' : 'abc');
      name(panelButtons.letters, known.get(panelButtons.letters));
      if (many) panelButtons.letters.setAttribute('aria-pressed', String(letters)); else panelButtons.letters.removeAttribute('aria-pressed');
    }
    function resize() {
      const width = el.clientWidth;
      if (!width) return; // открыт другой раздел
      const next = groups.fit(width);
      if (next === count && narrow === (next === 1 && width < WHOLE)) return;
      count = next;
      arrange();
    }
    function setShift(on) {
      shift = on;
      for (const [b, k] of known) {
        if (k.upper) face(b, k);
        if (k.action === 'shift') b.setAttribute('aria-pressed', String(on));
      }
    }
    function setAngle(mode) {
      angle = mode;
      for (const [b, k] of known) {
        if (k.action !== 'angle') continue;
        b.innerHTML = icons.key(mode);
        name(b, k);
      }
    }

    // ---- Нажатие ----
    function fire(k) {
      if (k.tab) return show(k.tab);
      if (k.action === 'letters') return show(page === 'letters' ? lastTab : 'letters');
      if (k.action === 'shift') return setShift(!shift);
      if (k.action) return action(k.action);
      if (k.off && !(shift && k.upper)) return undefined;
      return run(shift && k.upper ? k.upper : k.run);
    }

    const touches = new Map(); // pointerId → нажатие
    function flash(b) {
      b.classList.add('pressed');
      return () => setTimeout(() => b.classList.remove('pressed'), FLASH);
    }
    function openMenu(b, k) {
      menu?.close();
      const calm = () => { b.classList.remove('open'); b.setAttribute('aria-expanded', 'false'); menu = menuOwner = null; };
      menu = popup(host, b, k.menu, { pick: fire, close: calm });
      menuOwner = b;
      b.classList.add('open');
      b.setAttribute('aria-expanded', 'true');
      return menu;
    }
    function stop(id) {
      const t = touches.get(id);
      if (!t) return null;
      clearTimeout(t.timer);
      clearInterval(t.repeat);
      t.calm?.();
      touches.delete(id);
      return t;
    }
    // Второй палец: всё, что ждало отпускания, срабатывает сейчас
    function settle() {
      for (const [id, t] of [...touches]) {
        if (t.menu) { stop(id); menu?.close(); } else if (t.waits) { stop(id); fire(t.k); }
      }
    }

    function down(e) {
      if (menu && !touches.size) { // меню осталось открытым: выбор пункта или нажатие мимо
        if (menu.contains(e.target)) {
          touches.set(e.pointerId, { menu });
          menu.press(e.clientX, e.clientY);
        } else menu.close();
        e.preventDefault();
        swallow = !e.target.closest?.('.popup');
        return;
      }
      swallow = false;
      const b = e.target.closest?.('button');
      if (!b || !known.has(b) || b.getAttribute('aria-disabled')) return;
      if (el.contains(document.activeElement)) document.activeElement.blur();
      const k = known.get(b);
      if (e.pointerType === 'mouse' && e.button !== 0) {
        if (e.button !== 2 || !k.menu) return;
        touches.set(e.pointerId, { menu: openMenu(b, k) });
        menu.begin(e.clientX, e.clientY);
        return;
      }
      settle();
      if (k.onClick) { touches.set(e.pointerId, { b, k, calm: flash(b) }); return; }
      const t = { b, k, x: e.clientX, y: e.clientY, calm: flash(b) };
      touches.set(e.pointerId, t);
      if (k.menu) {
        t.waits = true;
        try { b.setPointerCapture(e.pointerId); } catch { /* указатель уже отпущен */ }
        t.timer = setTimeout(() => {
          t.waits = false;
          t.calm();
          t.calm = null;
          t.menu = openMenu(b, k);
          t.menu.begin(t.x, t.y);
        }, LONG);
      } else if ('scroll' in b.dataset) t.waits = true;
      else {
        fire(k);
        if (k.repeat) t.timer = setTimeout(() => { fire(k); t.repeat = setInterval(() => fire(k), REPEAT_EVERY); }, REPEAT_AFTER);
      }
    }
    function move(e) {
      const t = touches.get(e.pointerId);
      if (!t) return;
      if (t.menu) { t.menu.move(e.clientX, e.clientY); return; }
      if (!t.waits) return;
      const r = t.b.getBoundingClientRect(), slack = 14;
      const away = e.clientX < r.left - slack || e.clientX > r.right + slack || e.clientY < r.top - slack || e.clientY > r.bottom + slack;
      if (away) stop(e.pointerId); // передумал: увёл палец с клавиши
      else { t.x = e.clientX; t.y = e.clientY; }
    }
    function up(e) {
      const t = stop(e.pointerId);
      if (!t) return;
      if (t.menu) { if (t.menu === menu) t.menu.release(); } else if (t.waits) fire(t.k);
    }
    function cancel(e) {
      const t = stop(e.pointerId);
      if (t?.menu && t.menu === menu) menu.close();
    }
    let swallow = false; // нажатие закрыло меню: его click не должен ставить курсор в формулу
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', cancel);
    document.addEventListener('click', (e) => { if (swallow && e.detail) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
    const release = () => { for (const id of [...touches.keys()]) stop(id); menu?.close(); };
    window.addEventListener('blur', release);
    let size = `${innerWidth}×${innerHeight}`;
    window.addEventListener('resize', () => { // меню привязано к месту клавиши
      const now = `${innerWidth}×${innerHeight}`;
      if (size !== now) release();
      size = now;
    });
    document.addEventListener('visibilitychange', release);

    // Клавиши не забирают фокус при нажатии: иначе Enter и пробел нажимали бы их ещё раз
    host.addEventListener('mousedown', (e) => { if (e.target.closest('button, a')) e.preventDefault(); });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (known.has(b) && (e.detail === 0 || known.get(b).onClick)) fire(known.get(b));
    });
    host.addEventListener('contextmenu', (e) => {
      if (e.target.closest('input, textarea, a')) return; // вставка и «открыть в новой вкладке»
      e.preventDefault();
      const b = document.activeElement; // клавиша меню на клавиатуре
      if (!touches.size && !menu && e.button !== 2 && known.get(b)?.menu) openMenu(b, known.get(b));
    });

    count = groups.fit(el.clientWidth);
    show('main');
    new ResizeObserver(resize).observe(el);
    setShift(false);
    setAngle('rad');
    words();
    return { show, setAngle, words, release, get menu() { return menu; }, get menuOwner() { return menuOwner; } };
  }

  Calc.ui.keyboard = keyboard;
})();
