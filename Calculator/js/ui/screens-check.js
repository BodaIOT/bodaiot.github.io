'use strict';
// Проверка на весь экран: полосы в один физический пиксель и сплошные цвета. Ничего не мигает: картинка меняется только по
// нажатию, не чаще STEP, удержание клавиши не листает.
//
//   Calc.ui.monitors.check.open('lines' | 'fills'), check.close()
// Нет Fullscreen API (iPhone) или браузер отказал — то же самое поверх страницы. Выход: Escape, крестик в подсказке, «назад» Android.
(function () {
  const { t } = Calc.i18n;
  const { make, button, sign } = Calc.ui.parts;
  const FILLS = { white: '#fff', black: '#000', red: '#f00', green: '#0f0', blue: '#00f', gray: '#808080' };
  const ALL = { lines: ['vertical', 'horizontal'], fills: Object.keys(FILLS) };
  const HINT = 2800, STEP = 250; // мс: подсказка на виду, самая частая смена
  let now = null;

  // Канва ровно в физические пиксели: браузер сам говорит, сколько их (devicePixelContentBox), иначе считаем через dpr
  function paint(canvas, name, box) {
    const rate = window.devicePixelRatio || 1, bounds = canvas.getBoundingClientRect();
    const w = canvas.width = Math.max(1, box?.inlineSize ?? Math.round(bounds.width * rate)), h = canvas.height = Math.max(1, box?.blockSize ?? Math.round(bounds.height * rate));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = FILLS[name] ?? '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#000';
    if (name === 'vertical') for (let x = 0; x < w; x += 2) ctx.fillRect(x, 0, 1, h);
    if (name === 'horizontal') for (let y = 0; y < h; y += 2) ctx.fillRect(0, y, w, 1);
  }

  function open(kind) {
    close();
    const list = ALL[kind], opener = document.activeElement, app = document.getElementById('app');
    const canvas = make('canvas', 'mon-canvas'), title = make('p', 'mon-hint-title'), note = make('p', ''), off = button('mon-icon', close, sign('cross', ''));
    off.setAttribute('aria-label', t('screens.check.close'));
    const tip = make('div', 'mon-hint', make('div', 'mon-hint-text', title, note), off), el = make('div', 'mon-check', canvas, tip);
    el.tabIndex = -1;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', t('screens.check.title'));
    title.setAttribute('role', 'status');
    let at = 0, last = 0, timer = 0, box = null, full = false;

    function wake() {
      el.classList.remove('calm');
      clearTimeout(timer);
      timer = setTimeout(() => el.classList.add('calm'), HINT);
    }
    function show() {
      paint(canvas, list[at], box);
      title.textContent = t(`screens.check.${list[at]}`);
      note.textContent = `${kind === 'lines' ? `${t('screens.check.good')} ` : ''}${t('screens.check.help')}`;
      wake();
    }
    function step(by) {
      const time = performance.now();
      if (time - last < STEP) return;
      last = time;
      at = (at + by + list.length) % list.length;
      show();
    }
    el.addEventListener('click', (e) => { if (!off.contains(e.target)) step(1); });
    let spot = '';
    el.addEventListener('pointermove', (e) => { const next = `${e.clientX} ${e.clientY}`; if (spot && next !== spot && e.pointerType === 'mouse') wake(); spot = next; });
    function key(e) {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'Tab') { e.preventDefault(); wake(); off.focus(); return; }
      if (e.target === off && (e.key === 'Enter' || e.key === ' ')) return;
      const by = { ArrowRight: 1, ArrowDown: 1, ' ': 1, Enter: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[e.key];
      if (!by) return;
      e.preventDefault();
      if (!e.repeat) step(by);
    }
    const changed = () => { if (document.fullscreenElement === el) full = true; else if (full) close(); };
    const watch = new ResizeObserver((entries) => { box = entries[0].devicePixelContentBoxSize?.[0] ?? null; paint(canvas, list[at], box); });
    document.addEventListener('keydown', key, true);
    document.addEventListener('fullscreenchange', changed);
    app.inert = true;
    document.body.append(el);
    try { watch.observe(canvas, { box: 'device-pixel-content-box' }); } catch { watch.observe(canvas); } // Safari такого не знает
    show();
    el.focus({ preventScroll: true });
    try { el.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {}); } catch { /* останется поверх страницы */ }

    now = () => {
      now = null;
      clearTimeout(timer);
      watch.disconnect();
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('fullscreenchange', changed);
      if (document.fullscreenElement === el) document.exitFullscreen().catch(() => {});
      el.remove();
      app.inert = false;
      opener?.focus?.({ preventScroll: true });
    };
  }
  function close() { now?.(); }

  Calc.ui.monitors.check = { open, close };
})();
