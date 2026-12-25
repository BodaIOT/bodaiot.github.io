'use strict';
// Сколько групп клавиш видно рядом и какие. DOM здесь нет, раскладывает keyboard.js.
//
//   fit(width)                      сколько групп помещается: 1–4
//   plan(count, { page, slot })     → { columns: [{ id, units }], tabs: [id, …], tab, letters }
//     page     что выбрал пользователь: вкладка или 'letters'        slot   последняя выбранная вкладка
//     columns  группы слева направо и их ширина в клавишах           tabs   вкладки; пусто, если видно всё
//     tab      активная вкладка или null
//
// Одна группа — обычная клавиатура телефона. Больше — первые группы стоят на месте всегда, а в последней колонке
// вкладки переключают остальные: клавиши, которые уже нашёл глазами, не переезжают. Поэтому последняя колонка
// всегда шириной в самую широкую группу. Буквы занимают её же, цифры остаются под рукой; когда видны все четыре
// группы, буквы встают на место тригонометрии.
(function () {
  const ORDER = ['main', 'functions', 'trig', 'calculus'];
  const UNITS = { main: 6, functions: 6, trig: 7, calculus: 5, letters: 7 };
  const WIDEST = 7, GUTTER = 8; // px между группами, как --gutter в app.css
  // Самая узкая клавиша, px. На повёрнутом телефоне вторая группа важнее ширины
  const NARROWEST = { 4: 48, 3: 48, 2: 44 };

  const pinned = (count) => (count >= ORDER.length ? ORDER : ORDER.slice(0, count - 1));
  const unitsOf = (count) => pinned(count).reduce((n, id) => n + UNITS[id], 0) + (count < ORDER.length ? WIDEST : 0);
  function fit(width) {
    for (const count of [4, 3, 2]) if ((width - GUTTER * (count - 1)) / unitsOf(count) >= NARROWEST[count]) return count;
    return 1;
  }
  function plan(count, { page, slot = 'main' }) {
    const letters = page === 'letters', chosen = letters ? slot : page;
    if (count === 1) return { columns: [{ id: page, units: UNITS[page] }], tabs: letters ? [] : ORDER, tab: letters ? null : page, letters };
    if (count >= ORDER.length) {
      return { columns: ORDER.map((id) => (letters && id === 'trig' ? 'letters' : id)).map((id) => ({ id, units: UNITS[id] })), tabs: [], tab: null, letters };
    }
    const fixed = pinned(count), tabs = ORDER.slice(count - 1), tab = tabs.includes(chosen) ? chosen : tabs[0];
    return { columns: [...fixed.map((id) => ({ id, units: UNITS[id] })), { id: letters ? 'letters' : tab, units: WIDEST }], tabs, tab: letters ? null : tab, letters };
  }

  Calc.ui.groups = { fit, plan, unitsOf, ORDER, GUTTER };
})();
