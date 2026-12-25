'use strict';
// Язык интерфейса: русский или английский. DOM здесь нет. Ядро, редактор и worker о языке не знают.
//
//   const { t, count } = Calc.i18n;
//   t('prices.add')                      текст на нынешнем языке. Вызывать при рисовании, а не при загрузке файла: язык меняют на ходу
//   t('prices.drop', { n: 3 })           с подстановкой вместо {n}
//   count('history.more', 5)             форма по числу; само число тоже подставляется как {n}
//   i18n.lang, decimal, group, semi      'ru' | 'en'; десятичный знак; разделитель разрядов; знак между числами в скобках
//   i18n.locale, names                   для дат; названия языков, каждое на своём языке
//   i18n.resolve('auto', navigator.languages)   'ru', если первый язык браузера русский, иначе 'en'; 'ru' и 'en' как есть
//   i18n.use('en'), i18n.watch(fn)       сменить язык; fn() после каждой смены
//
// Новый текст: одинаковый ключ в ru.js и en.js. Забыли — упадёт tests/i18n.test.js. Без use() язык русский (тесты, галерея).
(function () {
  const NBSP = '\u00a0';
  const LANGS = {
    ru: { decimal: ',', group: NBSP, semi: ';', locale: 'ru' },
    en: { decimal: '.', group: ',', semi: ',', locale: 'en-US' },
  };
  const { words } = Calc.i18n, watchers = [];
  let lang = 'ru';

  const RULES = {
    ru(n) { const ten = n % 10, hundred = n % 100; return ten === 1 && hundred !== 11 ? 'one' : ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14) ? 'few' : 'many'; },
    en: (n) => (n === 1 ? 'one' : 'other'),
  };
  const plural = (n, from = lang) => RULES[from](Math.abs(n));

  const find = (path, from = lang) => path.split('.').reduce((o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined), words[from]);
  const fill = (text, params) => (params ? text.replace(/\{(\w+)\}/g, (all, k) => (Object.hasOwn(params, k) ? params[k] : all)) : text);
  function t(path, params) {
    const text = find(path);
    return typeof text === 'string' ? fill(text, params) : path;
  }
  const count = (path, n, params) => t(`${path}.${plural(n)}`, { n, ...params });

  function resolve(choice, languages) {
    if (Object.hasOwn(LANGS, choice)) return choice;
    return /^ru\b/i.test(languages?.[0] ?? '') ? 'ru' : 'en';
  }
  function use(next) {
    if (next === lang || !Object.hasOwn(LANGS, next)) return;
    lang = next;
    for (const fn of watchers) fn();
  }

  Object.assign(Calc.i18n, { t, count, find, fill, plural, resolve, use, watch(fn) { watchers.push(fn); }, names: { ru: 'Русский', en: 'English' }, langs: Object.keys(LANGS) });
  Object.defineProperty(Calc.i18n, 'lang', { get: () => lang });
  for (const k of ['decimal', 'group', 'semi', 'locale']) Object.defineProperty(Calc.i18n, k, { get: () => LANGS[lang][k] });
})();
