'use strict';
// Рамка раздела: место под содержимое, показ и скрытие. Содержимое описывает сам раздел.
//
//   Calc.ui.screens.prices = (place) => ({ show() {}, hide() {} });
//     Вызывается один раз, когда раздел впервые открыли. place = { body, column }: column — колонка удобной ширины,
//     обычно всё кладётся в неё; body — весь раздел, он и прокручивается. show и hide необязательны, зовутся при каждом
//     открытии и уходе. Раздел прячется, а не удаляется: набранное в нём остаётся.
//   const frames = Calc.ui.frames(stage, { calculator: section });   готовые разделы; frames.show('prices')
//
// Нет записи в Calc.ui.screens — раздел показывает заглушку.
(function () {
  const { icons, sections, screens } = Calc.ui;
  const make = (className, parent, tag = 'div') => { const el = document.createElement(tag); el.className = className; parent.append(el); return el; };

  function stub(column, { id, title, about }) {
    const box = make('blank', column);
    make('blank-icon', box).innerHTML = icons.sign(id);
    make('blank-title', box, 'p').textContent = `${title}: скоро`;
    make('blank-text', box, 'p').textContent = about;
  }

  function frames(stage, ready) {
    const open = Object.fromEntries(Object.entries(ready).map(([id, el]) => [id, { el }]));
    let current = null;
    function create(id) {
      const section = sections.find((s) => s.id === id), el = make('section', stage, 'section');
      el.id = `section-${id}`;
      el.setAttribute('aria-labelledby', 'title');
      const body = make('section-body', el), column = make('section-column', body);
      return { el, ...(screens[id] ? screens[id]({ body, column }) : stub(column, section)) };
    }
    return {
      show(id) {
        if (id === current) return;
        open[current]?.hide?.();
        current = id;
        open[id] ??= create(id);
        for (const [name, { el }] of Object.entries(open)) el.hidden = name !== id;
        open[id].show?.();
      },
    };
  }

  Calc.ui.frames = frames;
})();
