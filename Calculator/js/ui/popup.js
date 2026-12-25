'use strict';
// Меню долгого нажатия: плашка над клавишей, продолжается вниз на саму клавишу.
//
//   const menu = popup(host, button, items, { pick, close });   items — пункты из keys.js; host — рамка, за край которой нельзя
//   menu.move(x, y)     палец или мышь: выделить пункт; далеко от меню не выделен ни один
//   menu.release()      отпустили: ничего не сдвигали — меню остаётся, иначе выбрать выделенный и закрыть
//   menu.step(±1)       стрелки с клавиатуры      menu.choose()   выбрать выделенный
//   menu.contains(el), menu.close()
//   pick(пункт) вызывается после закрытия; close() — при любом закрытии.
(function () {
  const ITEM = 51, HEIGHT = 53.33, PAD = 3, EDGE = 5.67, GAP = 5.67; // размеры со скриншотов
  const SLIP = 8, REACH = 44; // насколько сдвинуть палец, чтобы это было движением; насколько можно промахнуться по высоте

  function popup(host, button, items, { pick, close }) {
    const area = host.getBoundingClientRect(), key = button.getBoundingClientRect();
    const width = Math.min(ITEM, (area.width - 2 * EDGE - 2 * PAD) / items.length);
    const total = width * items.length + 2 * PAD, tall = HEIGHT + 2 * PAD + 1;
    const keyLeft = key.left - area.left, keyTop = key.top - area.top;
    const left = Math.max(EDGE, Math.min(keyLeft + 1, area.width - EDGE - total));
    const top = Math.max(EDGE, keyTop - GAP - tall);
    const stemLeft = Math.max(left, keyLeft + 1), stemWidth = Math.min(key.width - 2, left + total - stemLeft);

    const el = document.createElement('div');
    el.className = 'popup';
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', button.getAttribute('aria-label'));
    const place = (node, x, y, w, h) => Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    const part = (className) => { const d = document.createElement('div'); d.className = className; el.append(d); return d; };
    place(part('popup-stem'), stemLeft, top + tall - 6, stemWidth, keyTop + key.height - top - tall + 5);
    const plate = part('popup-plate');
    place(plate, left, top, total, tall);
    // Прямой угол там, где плашка переходит в ножку
    plate.classList.toggle('from-left', stemLeft - left < 2);
    plate.classList.toggle('from-right', left + total - stemLeft - stemWidth < 2);
    const { tips, tooltip } = Calc.ui;
    const buttons = items.map((item) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'popup-item';
      b.tabIndex = -1;
      b.setAttribute('role', 'menuitem');
      b.setAttribute('aria-label', item.label);
      b.innerHTML = Calc.ui.icons.key(item.icon);
      b.addEventListener('click', (e) => { if (e.detail === 0) finish(item); }); // скринридер; палец и мышь ведёт keyboard.js
      tooltip.add(b, () => tips.key(item), { around: () => [plate, button] }); // подсказка не закрывает ни меню, ни клавишу
      plate.append(b);
      return b;
    });
    host.append(el);

    let chosen = -1, start = null, moved = false, open = true;
    function select(i) {
      if (i === chosen) return;
      buttons[chosen]?.classList.remove('selected');
      chosen = i;
      buttons[i]?.classList.add('selected');
    }
    function shut() {
      if (!open) return;
      open = false;
      el.remove();
      close();
    }
    function finish(item) { shut(); if (item) pick(item); }
    select(0);

    return {
      begin(x, y) { start = [x, y]; moved = false; },
      press(x, y) { start = [x, y]; moved = true; this.move(x, y); },
      move(x, y) {
        if (!moved && start && Math.hypot(x - start[0], y - start[1]) < SLIP) return;
        moved = true;
        const box = plate.getBoundingClientRect(), i = Math.floor((x - box.left - PAD) / width);
        const inside = y > box.top - REACH && y < key.bottom + REACH / 2 && x > box.left - REACH / 2 && x < box.right + REACH / 2;
        select(inside ? Math.max(0, Math.min(items.length - 1, i)) : -1);
      },
      release() { if (moved) finish(items[chosen]); },
      step(d) { select((chosen + d + items.length) % items.length); tooltip.point(buttons[chosen]); },
      choose() { finish(items[chosen]); },
      contains: (node) => el.contains(node),
      close: shut,
    };
  }

  Calc.ui.popup = popup;
})();
