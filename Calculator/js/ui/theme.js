'use strict';
// Применяет настройки к странице. Подключён в <head> после стилей: тема, цвет и язык стоят до первой отрисовки.
// Здесь же создаются общие для страницы Calc.ui.store и Calc.ui.prefs.
//
//   Calc.ui.translate()   слова в разметке Calculator.html: data-text="ключ" и data-label="ключ" (aria-label). Вызывается
//                         сразу после разметки, до тяжёлых скриптов, и после смены языка. Самих слов в разметке нет:
//                         на чужом языке они успели бы мелькнуть.
(function () {
  const store = Calc.ui.store = Calc.ui.storage(() => localStorage);
  const prefs = Calc.ui.prefs = Calc.ui.settings(store);
  const root = document.documentElement, system = matchMedia('(prefers-color-scheme: dark)');
  const bar = document.querySelector('meta[name="theme-color"]');
  const relative = !!window.CSS?.supports?.('color', 'oklch(from red l c h)');

  function translate() {
    for (const el of document.querySelectorAll('[data-text]')) el.textContent = Calc.i18n.t(el.dataset.text);
    for (const el of document.querySelectorAll('[data-label]')) el.setAttribute('aria-label', Calc.i18n.t(el.dataset.label));
  }
  function apply() {
    const { theme, accent, language } = prefs.value;
    Calc.i18n.use(Calc.i18n.resolve(language, navigator.languages?.length ? navigator.languages : [navigator.language]));
    root.lang = Calc.i18n.lang;
    root.dataset.theme = theme === 'system' ? (system.matches ? 'dark' : 'light') : theme;
    root.style.setProperty('--accent', accent);
    const color = (name) => getComputedStyle(root).getPropertyValue(name).trim();
    if (!relative) root.style.setProperty('--accent-ui', Calc.ui.settings.visible(accent, color('--page')));
    bar.content = color('--header');
  }
  apply();
  document.title = Calc.i18n.t('sections.calculator');
  Calc.ui.translate = translate;
  prefs.watch(apply);
  window.addEventListener('languagechange', apply); // язык браузера сменили при открытой странице
  if (system.addEventListener) system.addEventListener('change', apply); else system.addListener(apply); // Safari до 14
  window.addEventListener('storage', (e) => { if (e.key === Calc.ui.storage.PREFIX + 'settings' || e.key === null) prefs.reload(); });
})();
