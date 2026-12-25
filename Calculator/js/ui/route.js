'use strict';
// Разделы и «назад»: какой раздел открыт и какая панель поверх него. DOM здесь нет, поэтому проверяется в Node.
//
//   sections                     разделы по порядку меню: { id, title, about }; первый открывается без # в адресе
//   sectionOf('#prices')         имя раздела; пустое и незнакомое — первый раздел
//   addressOf('prices')          '#prices'
//   screens                      содержимое разделов: screens.prices = (place) => ({ show, hide }), см. screens.js
//   const nav = Calc.ui.route({ history, location, allowed, show });
//     allowed(имя)               можно ли сейчас такую панель (меню сбоку на горизонтальном экране не выезжает)
//     show(now, before)          нарисовать: { section, overlay }; первый вызов из start(), before там null
//   nav.start(), nav.go(раздел), nav.open(панель), nav.close(), nav.popped() — на событие popstate, nav.now
//
// ОДНА ЗАПИСЬ ИСТОРИИ БРАУЗЕРА НА ОДИН ШАГ
//   Раздел лежит в адресе, панель в history.state, и видно всегда то, что сказано в записи. Поэтому «назад», «вперёд»
//   и перезагрузка возвращают и раздел, и панель.
//   Переход из выехавшего меню заменяет запись меню записью раздела: «назад» ведёт в прежний раздел, а не в меню.
//   Закрытие панели снимает её запись через history.back(). Он срабатывает не сразу: leaving значит, что popstate ещё
//   не пришёл. Всё, что успели открыть за это время, видно сразу, а в историю попадает, когда он придёт.
(function () {
  const KEY = 'calculatorSheet';
  const sections = [
    { id: 'calculator', title: 'Калькулятор' },
    { id: 'prices', title: 'Цены', about: 'Здесь можно будет сравнить товары по цене за единицу.' },
    { id: 'converter', title: 'Конвертер', about: 'Здесь можно будет переводить единицы: длину, массу, время, скорость и другие.' },
    { id: 'currency', title: 'Валюты', about: 'Здесь можно будет переводить валюты по курсу ЦБ РФ.' },
  ];
  const MAIN = sections[0].id;
  function sectionOf(hash) {
    const id = String(hash || '').replace(/^#/, '').toLowerCase();
    return sections.some((s) => s.id === id) ? id : MAIN;
  }
  const addressOf = (id) => `#${id}`;

  function route({ history, location, allowed = () => true, show }) {
    let now = null, leaving = false;
    const marked = () => history.state?.[KEY];
    const at = () => {
      const name = marked();
      return { section: sectionOf(location.hash), overlay: typeof name === 'string' && allowed(name) ? name : null };
    };
    function change(section, overlay) {
      const before = now;
      if (before && before.section === section && before.overlay === overlay) return;
      now = { section, overlay };
      show(now, before);
    }
    function write(how) {
      const url = now.section === MAIN ? `${location.pathname}${location.search}` : addressOf(now.section);
      try { history[how](now.overlay ? { [KEY]: now.overlay } : null, '', url); } catch { /* останется без «назад» */ }
    }

    function open(name) {
      if (now.overlay || !allowed(name)) return;
      change(now.section, name);
      if (!leaving) write('pushState');
    }
    function close() {
      if (!now.overlay) return;
      change(now.section, null);
      if (marked() && !leaving) { leaving = true; history.back(); }
    }
    function go(section) {
      if (section === now.section) { close(); return; }
      const instead = !!now.overlay && !!marked();
      change(section, null);
      if (!leaving) write(instead ? 'replaceState' : 'pushState');
    }
    function popped() {
      if (!leaving) { const next = at(); change(next.section, next.overlay); return; }
      leaving = false;
      const wanted = now, real = at();
      if (real.section !== wanted.section) { now = { ...wanted, overlay: null }; write('pushState'); now = wanted; }
      if (wanted.overlay) write('pushState'); // успели открыть снова
    }
    return { start() { const { section, overlay } = at(); change(section, overlay); }, go, open, close, popped, get now() { return now; } };
  }

  Object.assign(Calc.ui, { route, sections, sectionOf, addressOf, screens: {} });
})();
