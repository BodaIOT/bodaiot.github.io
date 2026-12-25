'use strict';
// Раскладка клавиатуры раздела «Графики»: клавиши калькулятора, но y и «;» под рукой, а вместо истории «Готово». DOM нет.
//
//   Calc.ui.graphsKeys    { pages, full, tabs, toggles, panel }, устройство как у Calc.ui.keys
(function () {
  const { keys } = Calc.ui, { t } = Calc.i18n;
  const named = (k) => Object.defineProperty(k, 'label', { get() { return t(`${this.word}.0`, { name: this.name }); }, enumerable: true, configurable: true });
  const key = (icon, run, word, more) => named({ id: icon, icon, run, word: `graphs.keys.${word}`, ...more });
  const letter = (c) => key(`@${c}`, c, c === 'x' || c === 'y' ? c : 'letter', { name: c });
  const withMenu = (...menu) => named({ ...menu[0], menu });
  const semi = key(';', ';', 'semi');

  const { main } = keys.pages;
  const percent = main.rows.flat().find((k) => k.id === '%');
  const x = withMenu(...['x', 'a', 'b', 'k', 'n', 'm'].map(letter)), y = withMenu(letter('y'), semi, percent);
  // Клетка с x, y, z и клетка «%» основной страницы
  const compact = main.rows.map((row) => row.map((k) => (k.id === '@x' ? x : k === percent ? y : k)));
  const spare = [semi, withMenu(...['a', 'b', 'c', 'k', 'r'].map(letter))];
  const full = keys.full.rows.map((row) => { let n = 0; return row.map((k) => k ?? spare[n++]); });

  const panel = keys.panel.map((k) => {
    if (k.id === 'history') return named({ id: 'done', icon: 'check', action: 'done', word: 'graphs.keys.done', onClick: true });
    if (k.id === 'enter') return named({ id: 'enter', icon: 'enter', action: 'enter', word: 'graphs.keys.enter' });
    if (k.id === 'wipe') return named({ id: 'wipe', icon: 'wipe', action: 'clear', word: 'graphs.keys.wipe' });
    return k;
  });

  Calc.ui.graphsKeys = { ...keys, pages: { ...keys.pages, main: { ...main, rows: compact } }, full: { ...keys.full, rows: full }, panel };
})();
