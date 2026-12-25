'use strict';
// Применяет настройки к странице. Подключён в <head> после стилей: тема и цвет стоят до первой отрисовки.
// Здесь же создаются общие для страницы Calc.ui.store и Calc.ui.prefs.
(function () {
  const store = Calc.ui.store = Calc.ui.storage(() => localStorage);
  const prefs = Calc.ui.prefs = Calc.ui.settings(store);
  const root = document.documentElement, system = matchMedia('(prefers-color-scheme: dark)');
  const bar = document.querySelector('meta[name="theme-color"]');
  const relative = !!window.CSS?.supports?.('color', 'oklch(from red l c h)');

  function apply() {
    const { theme, accent } = prefs.value;
    root.dataset.theme = theme === 'system' ? (system.matches ? 'dark' : 'light') : theme;
    root.style.setProperty('--accent', accent);
    const color = (name) => getComputedStyle(root).getPropertyValue(name).trim();
    if (!relative) root.style.setProperty('--accent-ui', Calc.ui.settings.visible(accent, color('--page')));
    bar.content = color('--header');
  }
  apply();
  prefs.watch(apply);
  if (system.addEventListener) system.addEventListener('change', apply); else system.addListener(apply); // Safari до 14
  window.addEventListener('storage', (e) => { if (e.key === Calc.ui.storage.PREFIX + 'settings' || e.key === null) prefs.reload(); });
})();
