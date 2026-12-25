'use strict';
// Панель поверх экрана: история, настройки и выехавшее меню разделов.
//
//   const sheet = Calc.ui.sheet(host, views, close);      host — #app; views: { имя: { title, side, fill(place) } }
//     side: 'left' — выезжает слева и не закрывает экран целиком (меню)
//     close()  просьба закрыть: стрелка, Escape, нажатие мимо
//     fill рисует содержимое: place = { body, extra } — тело и место для кнопки справа в шапке; может вернуть
//     { escape(), key(e) } — escape: true, если Escape обработан внутри (закрыл подтверждение); key получает остальные
//     нажатия: до самой панели keydown не доходит
//   sheet.show(name, animated)   показать панель, null — убрать; открыть и закрыть просят у route.js
//   sheet.current                имя открытой панели или null
//   sheet.refresh()              нарисовать содержимое заново (изменилось в другой вкладке или сменился язык)
//
// Пока панель открыта, остальной экран inert, а нажатия клавиш дальше панели не идут: в редактор ничего не попадёт.
// На телефоне панель закрывает экран, на широком стоит у края, остальное затемнено (.scrim): размеры в app.css.
// Жест и кнопка «назад» описаны в route.js: он решает, какая панель открыта, здесь она только показывается.
(function () {
  const LEAVE = 170; // мс, как в app.css
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), a[href]';

  function sheet(host, views, close) {
    let current = null, el = null, scrim = null, view = null, opener = null;

    function mount(name, animated) {
      current = name;
      opener = document.activeElement?.matches?.('button:focus-visible') ? document.activeElement : null;
      el = document.createElement('section');
      const left = views[name].side === 'left';
      el.className = `sheet sheet-${name}${left ? ' sheet-left' : ''}`;
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.tabIndex = -1;
      el.innerHTML = `<header class="header"><button type="button" class="header-button header-back">${Calc.ui.icons.sign(left ? 'menu' : 'left')}</button><h2></h2><div class="header-extra"></div></header><div class="sheet-body"></div>`;
      el.querySelector('.header-back').addEventListener('click', close);
      scrim = document.createElement('div');
      scrim.className = 'scrim';
      scrim.addEventListener('click', close);
      if (animated && !calm.matches) for (const part of [el, scrim]) part.classList.add('entering');
      fill();
      for (const other of host.children) if (!other.matches('.sheet, .scrim')) other.inert = true;
      host.append(scrim, el);
      el.focus({ preventScroll: true });
      document.addEventListener('keydown', keydown, true);
    }
    function fill() {
      const { title, side } = views[current];
      el.setAttribute('aria-label', title);
      el.querySelector('h2').textContent = title;
      el.querySelector('.header-back').setAttribute('aria-label', Calc.i18n.t(side === 'left' ? 'app.closeMenu' : 'app.back'));
      const body = el.querySelector('.sheet-body'), extra = el.querySelector('.header-extra');
      body.replaceChildren();
      extra.replaceChildren();
      view = views[current].fill({ body, extra });
    }
    function unmount() {
      const old = [el, scrim];
      document.removeEventListener('keydown', keydown, true);
      for (const other of host.children) if (!other.matches('.sheet, .scrim')) other.inert = false;
      current = el = scrim = view = null;
      for (const part of old) {
        part.inert = true;
        part.classList.remove('entering');
        part.classList.add('leaving');
        if (calm.matches) part.remove(); else setTimeout(() => part.remove(), LEAVE);
      }
      opener?.focus();
      opener = null;
    }

    function show(name, animated = true) {
      if (name === current) return;
      if (current) unmount();
      if (name) mount(name, animated);
    }

    function keydown(e) {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!view?.escape?.()) close();
      } else if (e.key === 'Tab') { // по кругу внутри панели
        const list = [...el.querySelectorAll(FOCUSABLE)].filter((n) => n.type !== 'radio' || n.checked), now = document.activeElement;
        const edge = !el.contains(now) || now === (e.shiftKey ? list[0] : list.at(-1)) || (now === el && e.shiftKey);
        if (!edge) return;
        e.preventDefault();
        list.at(e.shiftKey ? -1 : 0)?.focus();
      } else view?.key?.(e);
    }

    // Прокрутка и выбранная кнопка настроек остаются: язык меняют с клавиатуры стрелками, и фокус не должен пропасть
    function refresh() {
      if (!current) return;
      const body = el.querySelector('.sheet-body'), scroll = body.scrollTop, { name, value } = document.activeElement ?? {};
      const inside = el.contains(document.activeElement);
      fill();
      body.scrollTop = scroll;
      if (inside && !el.contains(document.activeElement)) ([...body.querySelectorAll('input')].find((n) => name && n.name === name && n.value === value) || el).focus({ preventScroll: true });
    }

    return { show, refresh, get current() { return current; } };
  }

  Calc.ui.sheet = sheet;
})();
