'use strict';
// Поле раздела «Экраны»: прямоугольники в одном масштабе, у каждого уголок с номером. Что и где рисовать — js/tools/screens.js.
//
//   const board = Calc.ui.monitors.stage({ pick(i), drag(i, экран), done() });
//   board.el; board.draw({ list, active, align, unit }, { smooth })     smooth — прямоугольники переезжают плавно
//
// Пока тянут уголок, масштаб и начало рисунка прежние (view): под рукой ничего не прыгает. Отпустили — done(), и вызывающий
// рисует заново с smooth. Уголок совпал с чужим — кружок стоит рядом, на стороне своего экрана (badges), а тянется так же.
(function () {
  const { t } = Calc.i18n;
  const { make, button } = Calc.ui.parts;
  const tool = Calc.tools.screens;
  const PAD = 30, GAP = 34, STEP = 27, MAGNET = 8; // px: поля, между экранами, между кружками, прилипание

  function stage(on) {
    const el = make('div', 'mon-stage');
    let data = null, view = null, rects = [], at = [], shown = [], grab = null, fresh = true, eased = 0;
    const parts = Array.from({ length: tool.COUNT }, (_, i) => {
      const area = make('div', `mon-screen mon-${i + 1}`), corner = button(`mon-corner mon-${i + 1}`, () => {}, make('span', 'mon-badge', String(i + 1)));
      area.addEventListener('click', () => on.pick(i));
      corner.addEventListener('focus', () => { if (!grab && data.active !== i) on.pick(i); });
      corner.addEventListener('keydown', (e) => key(e, i));
      corner.addEventListener('pointerdown', (e) => down(e, corner));
      corner.addEventListener('pointermove', move);
      for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) corner.addEventListener(name, up);
      return { area, corner };
    });
    el.append(...parts.map((p) => p.area), ...parts.map((p) => p.corner));

    const units = (s) => (data.unit === 'cm' ? tool.size(s) : s);
    function draw(next, { smooth = false } = {}) {
      data = next;
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      shown = data.list.flatMap((s, i) => (units(s) ? [i] : []));
      const sizes = shown.map((i) => units(data.list[i]));
      if (!grab && sizes.length) view = tool.view(sizes, data.align, { w, h, pad: PAD, gap: GAP });
      const placed = sizes.length ? tool.layout(sizes, data.align, view) : [], first = Math.max(0, shown.indexOf(data.active)), spots = tool.badges(placed, first, STEP);
      el.classList.toggle('smooth', smooth && !fresh && !grab);
      if (smooth) eased = performance.now();
      fresh = false;
      const order = [...placed.keys()].sort((a, b) => placed[b].w * placed[b].h - placed[a].w * placed[a].h); // меньший выше: по нему можно попасть
      rects = []; at = [];
      parts.forEach(({ area, corner }, i) => {
        const k = shown.indexOf(i);
        area.hidden = corner.hidden = k < 0;
        if (k < 0) return;
        const r = rects[i] = placed[k], spot = at[i] = spots[k];
        Object.assign(area.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${Math.max(2, r.w)}px`, height: `${Math.max(2, r.h)}px`, zIndex: order.indexOf(k) + 1 });
        area.classList.toggle('active', i === data.active);
        Object.assign(corner.style, { left: `${spot.x}px`, top: `${spot.y}px`, zIndex: i === data.active ? 20 : 10 + i });
        corner.classList.toggle('active', i === data.active);
        corner.setAttribute('aria-label', t('screens.handle', { n: i + 1 }));
      });
    }

    // ---- Перетаскивание ----
    function down(e, corner) {
      if (e.button || grab) return;
      const box = el.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
      // Области нажатия соседних кружков перекрываются: берём ближайший
      const i = shown.slice().sort((a, b) => Math.hypot(at[a].x - x, at[a].y - y) - Math.hypot(at[b].x - x, at[b].y - y))[0];
      try { corner.setPointerCapture(e.pointerId); } catch { /* указатель уже отпущен */ }
      grab = { i, id: e.pointerId, x: e.clientX, y: e.clientY, from: data.list[i], w: rects[i].w, h: rects[i].h };
      el.classList.remove('smooth');
      el.classList.add('dragging');
      if (data.active !== i) on.pick(i);
      parts[i].corner.focus({ preventScroll: true });
    }
    function move(e) {
      if (e.pointerId !== grab?.id) return;
      const by = data.align === 'center' ? 2 : 1, { scale } = view; // от центра экран растёт в обе стороны
      const x = (grab.w + (e.clientX - grab.x) * by) / scale, y = (grab.h + (e.clientY - grab.y) * by) / scale;
      if (e.clientX === grab.x && e.clientY === grab.y && !grab.moved) return;
      grab.moved = true;
      on.drag(grab.i, tool.stretch(grab.from, x, y, { unit: data.unit, near: e.altKey ? 0 : MAGNET / scale }));
    }
    function up(e) {
      if (e.pointerId !== grab?.id) return;
      grab = null;
      el.classList.remove('dragging');
      on.done();
    }
    function key(e, i) {
      const step = { ArrowLeft: ['w', -1], ArrowRight: ['w', 1], ArrowUp: ['h', -1], ArrowDown: ['h', 1] }[e.key];
      if (!step || e.altKey || e.ctrlKey || e.metaKey || grab) return;
      e.preventDefault();
      on.drag(i, tool.nudge(data.list[i], ...step, { unit: data.unit, fast: e.shiftKey }));
    }

    new ResizeObserver(() => { if (data && !grab) draw(data, { smooth: performance.now() - eased < 300 }); }).observe(el);
    return { el, draw };
  }

  Calc.ui.monitors = { stage };
})();
