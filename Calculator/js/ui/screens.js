'use strict';
// Рамка раздела: место под содержимое, показ и скрытие. Содержимое описывает сам раздел.
//
//   Calc.ui.screens.prices = (place) => ({ show() {}, hide() {} });
//     Вызывается один раз, когда раздел впервые открыли. place = { body, column, choose, signal }: column — колонка удобной ширины,
//     обычно всё кладётся в неё; body — весь раздел, он и прокручивается. show и hide необязательны, зовутся при каждом
//     открытии и уходе. Раздел прячется, а не удаляется: набранное в нём остаётся.
//     signal — прерывается, когда раздел создаётся заново (сменился язык): addEventListener на window вешать с ним.
//     choose(запрос) открывает поверх экрана список выбора, см. picker.js. runner() — ещё один расчёт в Worker («Графики»).
//   const frames = Calc.ui.frames(stage, { calculator: section }, { choose });   готовые разделы; frames.show('prices')
//     frames.words()   сменился язык: открытые разделы создаются заново. Набранное они берут из хранилища
//
// Экранная клавиатура телефона ложится поверх страницы. Раздел (--covered у .section-body) заканчивается над ней, а поле
// с курсором прокручивается на вид вместе с ближайшим предком data-keep. Панель поверх раздела берёт ту же --covered.
(function () {
  const { screens } = Calc.ui;
  const make = (className, parent, tag = 'div') => { const el = document.createElement(tag); el.className = className; parent.append(el); return el; };

  // Сколько px снизу закрыла экранная клавиатура. Меньше 60 — это панели браузера, увеличенная щипком страница не в счёт
  function watchKeyboard(stage) {
    const view = window.visualViewport;
    if (!view) return;
    let before = 0;
    const update = () => {
      const hidden = stage.getBoundingClientRect().bottom - view.offsetTop - view.height;
      const covered = hidden > 60 && view.scale < 1.05 ? Math.round(hidden) : 0;
      if (covered === before) return;
      before = covered;
      stage.parentElement.style.setProperty('--covered', `${covered}px`);
      const field = document.activeElement;
      if (covered && field?.matches('.section-body input')) (field.closest('[data-keep]') || field).scrollIntoView({ block: 'nearest' });
    };
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
  }

  function frames(stage, ready, tools = {}) {
    watchKeyboard(stage);
    const open = Object.fromEntries(Object.entries(ready).map(([id, el]) => [id, { el }]));
    let current = null;
    function create(id) {
      const el = make('section', stage, 'section');
      el.id = `section-${id}`;
      el.setAttribute('aria-labelledby', 'title');
      return fill(id, el);
    }
    function fill(id, el) {
      const body = make('section-body', el), column = make('section-column', body), stop = new AbortController();
      return { el, stop, ...screens[id]({ body, column, signal: stop.signal, ...tools }) };
    }
    const scrolls = (el) => [...el.querySelectorAll('.section-body, .pane')];
    return {
      show(id) {
        if (id === current) return;
        open[current]?.hide?.();
        current = id;
        open[id] ??= create(id);
        for (const [name, { el }] of Object.entries(open)) el.hidden = name !== id;
        open[id].show?.();
      },
      words() {
        for (const [id, { el, stop, hide }] of Object.entries(open)) {
          if (!stop) continue; // калькулятор переводит себя сам
          const at = scrolls(el).map((part) => part.scrollTop);
          if (id === current) hide?.();
          stop.abort();
          el.replaceChildren();
          open[id] = fill(id, el);
          if (id === current) open[id].show?.();
          scrolls(el).forEach((part, i) => { part.scrollTop = at[i]; });
        }
      },
    };
  }

  Calc.ui.frames = frames;
})();
