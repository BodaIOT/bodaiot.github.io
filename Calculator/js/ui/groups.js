'use strict';
// Какие группы клавиш видны рядом при этой ширине. DOM здесь нет, раскладывает keyboard.js.
//
//   START                      начальное состояние { page, slot, extra }:
//     page     раскладка телефона: 'main', 'functions' или 'trig'
//     slot     что выбрано вкладками, когда функции и тригонометрия рядом не помещаются
//     extra    дополнительный столбец: 'calculus', 'letters' или null. На телефоне это такая же вкладка
//   plan(width, state)       → { single, columns: [{ id, units }], units, tabs, tab, tabsAt }
//     single   одна группа, обычная клавиатура телефона        units    ширина всех групп в клавишах
//     columns  группы слева направо и их ширина в клавишах; 'full' — основные действия в 9 колонок, 'main' — в 6, больше спрятано в меню
//     tabs     вкладки, tab — активная или null, tabsAt — номер колонки, над которой они стоят
//   choose(state, id, plan)  → новое состояние после нажатия вкладки или переключателя
//
// Кроме телефона, основные действия на месте всегда. Дополнительный столбец встаёт справа; не хватает ширины —
// сначала сжимаются основные действия, потом функции и тригонометрия сходятся в одну колонку с вкладками, а на самом
// узком экране столбец занимает её место. Колонка с вкладками всегда шириной в самую широкую группу.
(function () {
  const UNITS = { full: 9, main: 6, functions: 6, trig: 7, calculus: 5, letters: 7 };
  const SLOT = 7, NARROWEST = 44, GUTTER = 8; // самая узкая клавиша и промежуток между группами (--gutter в app.css), px
  const TABS = ['functions', 'trig'], EXTRAS = ['calculus', 'letters'], ORDER = ['main', ...TABS, ...EXTRAS];
  const START = { page: 'main', slot: 'functions', extra: null };

  const own = (id) => ({ id, units: UNITS[id] }), wide = (id) => ({ id, units: SLOT });
  // От лучшего к самому узкому
  function variants({ slot, extra }) {
    const both = TABS.map(own);
    if (!extra) return [[own('full'), ...both], [own('full'), wide(slot)], [own('main'), wide(slot)]];
    return [[own('full'), ...both, own(extra)], [own('main'), ...both, own(extra)], [own('main'), wide(slot), own(extra)],
      [own('full'), wide(extra)], [own('main'), wide(extra)]];
  }
  const sum = (columns) => columns.reduce((n, c) => n + c.units, 0);

  function plan(width, state) {
    const columns = variants(state).find((v) => (width - GUTTER * (v.length - 1)) / sum(v) >= NARROWEST);
    if (!columns) {
      const id = state.extra ?? state.page;
      return { single: true, columns: [own(id)], units: UNITS[id], tabs: ORDER, tab: id, tabsAt: 0 };
    }
    const ids = columns.map((c) => c.id), all = TABS.every((id) => ids.includes(id)), at = ids.indexOf(state.slot);
    return {
      single: false, columns, units: sum(columns), tabs: all ? [] : TABS,
      tab: all || at < 0 ? null : state.slot, tabsAt: all ? -1 : at < 0 ? columns.length - 1 : at,
    };
  }

  function choose(state, id, { single, columns }) {
    if (EXTRAS.includes(id)) return { ...state, extra: !single && state.extra === id ? null : id };
    // Столбец закрывается, только если стоит на месте выбранной группы
    const covered = single || !columns.some((c) => TABS.includes(c.id));
    return { page: id, slot: TABS.includes(id) ? id : state.slot, extra: covered ? null : state.extra };
  }

  Calc.ui.groups = { START, ORDER, TABS, EXTRAS, UNITS, GUTTER, NARROWEST, plan, choose };
})();
