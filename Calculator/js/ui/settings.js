'use strict';
// Настройки: тема, акцентный цвет, углы, язык. Только данные, на страницу их применяет theme.js.
//
//   const settings = Calc.ui.settings(store);
//   settings.value                 { theme: 'light' | 'dark' | 'system', accent: '#rrggbb', angle: 'rad' | 'deg',
//                                  language: 'auto' | 'ru' | 'en' }, не менять; 'auto' — как в браузере, см. i18n.resolve
//   settings.set({ angle: 'deg' }, { keep: false })   keep: false — применить, но не записывать (цвет ещё выбирают)
//   settings.reload()              другая вкладка изменила настройки
//   settings.watch(fn)             fn(value, прежнее) после каждого изменения
//
// Режим rad/deg хранится только здесь: и клавиша на клавиатуре, и панель настроек меняют это значение.
(function () {
  const DEFAULTS = { theme: 'dark', accent: '#eb1e77', angle: 'rad', language: 'auto' };
  const ACCENTS = [ // цвет и ключ его названия: colors.pink
    ['#eb1e77', 'pink'], ['#bf0c34', 'red'], ['#d95f0e', 'orange'], ['#c28a00', 'amber'], ['#2e8b3d', 'green'],
    ['#00838f', 'teal'], ['#1f6feb', 'blue'], ['#7b3fe4', 'violet'], ['#d0278c', 'fuchsia'],
  ];
  const CHECK = {
    theme: (v) => ['light', 'dark', 'system'].includes(v),
    accent: (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v),
    angle: (v) => v === 'rad' || v === 'deg',
    language: (v) => v === 'auto' || Calc.i18n.langs.includes(v),
  };
  // Негодное поле заменяется прежним значением, остальные сохраняются
  function clean(saved, base = DEFAULTS) {
    const out = { ...base };
    for (const k in CHECK) if (saved && typeof saved === 'object' && CHECK[k](saved[k])) out[k] = k === 'accent' ? saved[k].toLowerCase() : saved[k];
    return out;
  }

  // Цвет для тонких элементов в браузерах без oklch(from …): отодвинуть от фона, пока контраст не станет 3 : 1.
  // Там, где oklch(from …) есть, то же делает theme.css.
  const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const light = (rgb) => rgb.map((v) => (v / 255 <= 0.04045 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [light(channels(a)), light(channels(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  function visible(accent, page) {
    const from = channels(accent), to = light(channels(page)) > 0.18 ? 0 : 255;
    for (let k = 0; ; k += 0.05) {
      const hex = '#' + from.map((v) => Math.round(v + (to - v) * Math.min(k, 1)).toString(16).padStart(2, '0')).join('');
      if (k >= 1 || contrast(hex, page) >= 3) return hex;
    }
  }

  function settings(store) {
    const watchers = [];
    let value = clean(store.get('settings'));
    function change(next) {
      const before = value;
      if (Object.keys(DEFAULTS).every((k) => before[k] === next[k])) return;
      value = next;
      for (const fn of watchers) fn(value, before);
    }
    return {
      get value() { return value; },
      set(part, { keep = true } = {}) {
        const next = clean(part, value);
        if (keep) store.set('settings', next);
        change(next);
      },
      reload() { store.fresh('settings'); change(clean(store.get('settings'))); },
      watch(fn) { watchers.push(fn); },
    };
  }

  Calc.ui.settings = Object.assign(settings, { DEFAULTS, ACCENTS, visible, contrast });
})();
