'use strict';
// Раздел «Экраны»: две вкладки, «Сравнение» (screens-compare.js) и «Мой экран» (screens-mine.js).
// Набранное живёт, пока открыта страница: раздел создаётся заново при смене языка и берёт его из state.
(function () {
  const { t } = Calc.i18n;
  const { make, segments } = Calc.ui.parts;
  const { monitors } = Calc.ui;
  const state = {
    tab: 'compare', align: 'corner', unit: 'cm', active: 0,
    list: Calc.tools.screens.start().map((s) => ({ ...s, own: false, raw: {}, bad: {} })),
    fit: { open: false, picture: { w: 1080, h: 1920 }, target: 0, other: { w: 1920, h: 1080 }, raw: {}, bad: {} },
  };

  Calc.ui.screens.screens = ({ body, column, choose, signal }) => {
    let open = false;
    const compare = monitors.compare({ state, choose });
    const mine = monitors.mine({ state, signal, send(screen) { compare.put(screen); tabs.set('compare'); go('compare'); } });
    const pane = (kind, name, children) => { const el = make('div', `pane pane-${kind}`, make('div', 'pane-inner', ...children)); el.dataset.tab = name; return el; };
    const panes = [pane('main', 'compare', compare.main), pane('side', 'compare', compare.side), pane('main', 'mine', mine.main), pane('side', 'mine', mine.side)];
    function go(tab) {
      if (state.tab === 'mine' && open) mine.hide();
      state.tab = tab;
      for (const el of panes) el.hidden = el.dataset.tab !== tab;
      body.scrollTop = 0;
      if (tab === 'mine' && open) mine.show();
      if (tab === 'compare') compare.draw({ silent: true });
    }
    const tabs = segments(t('screens.tabs'), [['compare', t('screens.compare')], ['mine', t('screens.mine')]], state.tab, go);
    body.classList.add('split', 'monitors');
    column.append(make('div', 'mon-tabs', tabs.el), ...panes);
    go(state.tab);
    return {
      show() { open = true; if (state.tab === 'mine') mine.show(); },
      hide() { open = false; if (state.tab === 'mine') mine.hide(); },
    };
  };
})();
