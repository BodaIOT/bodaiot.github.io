'use strict';
// Подсказка при наведении мыши и при выборе клавишей Tab. Слова в tips.js, внешний вид в app.css (.tip).
//
//   const { tooltip } = Calc.ui;
//   tooltip.add(el, () => tips.key(k), { side: 'right', around })    что показать; вызывается при каждом показе, поэтому язык
//                       и состояние клавиши всегда нынешние. side — с какой стороны пробовать сначала (обычно сверху)
//                       around() — элементы, которые нельзя закрывать, кроме самого el (меню долгого нажатия)
//   tooltip.point(el)   показать у элемента без мыши и фокуса: пункт меню, выбранный стрелками
//   tooltip.hide()
//
// КОГДА ВИДНА
//   Мышь стоит на элементе HOVER, у каждой следующей клавиши отсчёт заново: пока человек работает, ничего не мешает.
//   Выбор с клавиатуры (Tab, стрелки в меню) — через FOCUS.
//   Любое нажатие мыши или клавиши прячет подсказку и отменяет ожидание. Нажатая клавиша покажет подсказку, только когда мышь уйдёт и вернётся. Пальцем и пером не вызывается.
// У элемента нет title: системная подсказка была бы второй. Скринридер читает её через aria-describedby, это ставится
// сразу при фокусе, без паузы.
(function () {
  const HOVER = 2000, FOCUS = 400; // мс
  const GAP = 8, EDGE = 6; // px до клавиши и до края экрана
  const known = new WeakMap(); // элемент → { tip, side, around }
  let box = null, host = null, target = null, timer = 0;
  const make = (className, text) => { const el = document.createElement('p'); el.className = className; el.textContent = text; return el; };

  function write() {
    const { title, text, lines, more, off } = known.get(target).tip();
    box.replaceChildren(make('tip-title', title), make('tip-text', text));
    for (const { rows, label } of lines) {
      const line = make('tip-line', '');
      line.append(Calc.ui.render.formula(rows, { mode: 'alt', size: 15, label }));
      box.append(line);
    }
    if (off) box.append(make('tip-off', off));
    if (more) box.append(make('tip-more', more));
  }
  function describe() { write(); target.setAttribute('aria-describedby', box.id); }

  // Место рядом с элементом: первая сторона, где подсказка помещается; ничего не поместилось — где больше места
  function place() {
    const { side = 'top', around } = known.get(target);
    const area = host.getBoundingClientRect(), own = target.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
    const all = [own, ...(around?.() ?? []).map((el) => el.getBoundingClientRect())];
    const keep = { left: Math.min(...all.map((r) => r.left)), top: Math.min(...all.map((r) => r.top)), right: Math.max(...all.map((r) => r.right)), bottom: Math.max(...all.map((r) => r.bottom)) };
    const room = { top: keep.top - area.top - h, bottom: area.bottom - keep.bottom - h, right: area.right - keep.right - w, left: keep.left - area.left - w };
    const order = [side, 'top', 'bottom', 'right', 'left'], fits = order.find((s) => room[s] >= GAP + EDGE) ?? order.slice(1).sort((a, b) => room[b] - room[a])[0];
    const x = { right: keep.right + GAP, left: keep.left - GAP - w }[fits] ?? (own.left + own.right - w) / 2;
    const y = { top: keep.top - GAP - h, bottom: keep.bottom + GAP }[fits] ?? (own.top + own.bottom - h) / 2;
    const inside = (v, lo, hi) => Math.max(lo + EDGE, Math.min(v, hi - EDGE));
    box.style.left = `${Math.round(inside(x, area.left, area.right - w) - area.left)}px`;
    box.style.top = `${Math.round(inside(y, area.top, area.bottom - h) - area.top)}px`;
  }
  function show() {
    if (!target?.isConnected || target.closest('[inert]')) return leave();
    describe();
    box.classList.add('shown');
    return place();
  }
  function hide() {
    clearTimeout(timer);
    box?.classList.remove('shown');
  }
  function leave() {
    hide();
    if (target?.getAttribute('aria-describedby') === box.id) target.removeAttribute('aria-describedby');
    target = null;
  }
  function enter(el, pause) {
    leave();
    target = el;
    timer = setTimeout(show, pause);
  }

  function start() {
    host = document.getElementById('app');
    box = document.createElement('div');
    box.className = 'tip';
    box.id = 'tip';
    box.setAttribute('role', 'tooltip');
    host.append(box);
    const owner = (node) => { for (let el = node; el instanceof Element; el = el.parentElement) if (known.has(el)) return el; return null; };
    document.addEventListener('pointerover', (e) => {
      const el = e.pointerType === 'mouse' && !e.buttons ? owner(e.target) : null;
      if (el === target) return;
      if (el) enter(el, HOVER); else leave();
    });
    document.documentElement.addEventListener('pointerleave', leave);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('wheel', hide, { capture: true, passive: true });
    document.addEventListener('focusin', (e) => {
      if (!known.has(e.target) || !e.target.matches(':focus-visible')) return;
      enter(e.target, FOCUS);
      describe();
    });
    document.addEventListener('focusout', (e) => { if (e.target === target) leave(); });
    window.addEventListener('blur', hide);
    window.addEventListener('resize', hide);
  }

  Calc.ui.tooltip = {
    start,
    add(el, tip, options) { known.set(el, { tip, ...options }); },
    point(el) { enter(el, FOCUS); },
    hide,
  };
})();
