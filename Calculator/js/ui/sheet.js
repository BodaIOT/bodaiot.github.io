'use strict';
// Панель поверх экрана: история и настройки открываются в ней.
//
//   const sheet = Calc.ui.sheet(host, views);      host — #app; views: { имя: { title, fill(place) } }
//     fill рисует содержимое: place = { body, extra } — тело и место для кнопки справа в шапке; может вернуть
//     { escape() } — true, если Escape обработан внутри (закрыл подтверждение)
//   sheet.open(name), sheet.close(), sheet.current   имя открытой панели или null
//   sheet.refresh()                                  нарисовать содержимое заново (изменилось в другой вкладке)
//
// Пока панель открыта, остальной экран inert, а нажатия клавиш дальше панели не идут: в редактор ничего не попадёт.
// Жест и кнопка «назад»: открытие добавляет запись в историю браузера, и видно всегда то, что в ней сказано.
// Поэтому «вперёд» и перезагрузка возвращают панель. Закрытие крестиком или Escape снимает запись через history.back(),
// он срабатывает не сразу: leaving значит, что его popstate ещё не пришёл.
(function () {
  const KEY = 'calculatorSheet', LEAVE = 170; // мс, как в app.css
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const FOCUSABLE = 'button:not([disabled]), input:not([disabled])';

  function sheet(host, views) {
    let current = null, el = null, view = null, opener = null, leaving = false;
    const marked = () => window.history.state?.[KEY];
    const push = (name) => { try { window.history.pushState({ [KEY]: name }, ''); } catch { /* без жеста «назад» */ } };

    function mount(name, animated = true) {
      current = name;
      opener = document.activeElement?.matches?.('button:focus-visible') ? document.activeElement : null;
      el = document.createElement('section');
      el.className = `sheet sheet-${name}`;
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-label', views[name].title);
      el.tabIndex = -1;
      el.innerHTML = `<header class="header"><button type="button" class="header-button header-back" aria-label="Назад">${Calc.ui.icons.sign('left')}</button><h2></h2><div class="header-extra"></div></header><div class="sheet-body"></div>`;
      el.querySelector('h2').textContent = views[name].title;
      el.querySelector('.header-back').addEventListener('click', close);
      if (animated && !calm.matches) el.classList.add('entering');
      fill();
      for (const other of host.children) if (!other.classList.contains('sheet')) other.inert = true;
      host.append(el);
      el.focus({ preventScroll: true });
      document.addEventListener('keydown', keydown, true);
    }
    function fill() {
      const body = el.querySelector('.sheet-body'), extra = el.querySelector('.header-extra');
      body.replaceChildren();
      extra.replaceChildren();
      view = views[current].fill({ body, extra });
    }
    function unmount() {
      const old = el;
      document.removeEventListener('keydown', keydown, true);
      for (const other of host.children) if (other !== old) other.inert = false;
      current = el = view = null;
      old.inert = true;
      old.classList.replace('entering', 'leaving') || old.classList.add('leaving');
      if (calm.matches) old.remove(); else setTimeout(() => old.remove(), LEAVE);
      opener?.focus();
      opener = null;
    }

    function open(name) {
      if (current) return;
      mount(name);
      if (!leaving) push(name);
    }
    function close() {
      if (!current) return;
      unmount();
      if (marked() && !leaving) { leaving = true; window.history.back(); }
    }
    window.addEventListener('popstate', () => {
      const name = marked();
      if (leaving) {
        leaving = false;
        if (current && !name) push(current); // успели открыть снова
        return;
      }
      if (current && current !== name) unmount();
      if (!current && Object.hasOwn(views, name ?? '')) mount(name);
    });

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
      }
    }

    if (Object.hasOwn(views, marked() ?? '')) mount(marked(), false);
    return { open, close, refresh() { if (current) fill(); }, get current() { return current; } };
  }

  Calc.ui.sheet = sheet;
})();
