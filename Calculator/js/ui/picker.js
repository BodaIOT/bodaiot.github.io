'use strict';
// Список выбора поверх экрана: единица измерения, валюта. Сама панель — sheet.js, «назад» — route.js.
//
//   picker.ask({ title, items, current, choose, find })   что показать; открывает панель вызывающий: place.choose в screens.js
//     items    [{ id, name, note, code }]      choose(id) — после закрытия панели
//     find     (запрос) → id подходящих по порядку; есть find — сверху поле поиска
//   picker.ready                                есть что показать (после перезагрузки страницы уже нет)
//   picker.view(close)                          вид для Calc.ui.sheet
(function () {
  const TEXT = { search: 'Найти: код или название', nothing: 'Ничего не нашлось' };
  const { make, options } = Calc.ui.parts;
  let request = null;

  const view = (close) => ({
    get title() { return request.title; },
    fill({ body }) {
      const { items, current, choose, find } = request;
      const list = options((id) => { close(); choose(id); });
      const empty = make('p', 'pick-empty', TEXT.nothing);
      const byId = new Map(items.map((item) => [item.id, item]));
      function show(ids) {
        list.fill(ids.map((id) => byId.get(id)));
        if (ids.includes(current)) list.mark(current, 'chosen');
        empty.hidden = ids.length > 0;
      }
      let search = null;
      if (find) {
        search = make('input', 'search');
        Object.assign(search, { type: 'search', placeholder: TEXT.search, autocomplete: 'off', maxLength: 40, enterKeyHint: 'done', spellcheck: false });
        search.setAttribute('aria-label', TEXT.search);
        search.addEventListener('input', () => { show(find(search.value)); body.scrollTop = 0; });
        body.append(make('div', 'search-bar', search));
      }
      body.append(list.el, empty);
      show(items.map((item) => item.id));
      function key(e) { // стрелки ходят по списку, Enter в поиске выбирает первую строку
        const all = list.buttons(), at = all.indexOf(document.activeElement);
        if (e.key === 'Enter' && e.target === search && search.value.trim() && !e.isComposing) { e.preventDefault(); all[0]?.click(); return; }
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        if (at === 0 && step < 0 && search) search.focus(); else all[at < 0 ? 0 : at + step]?.focus();
      }
      setTimeout(() => { // после того, как панель встала и взяла фокус
        if (!body.isConnected) return;
        const chosen = list.el.querySelector('.chosen');
        if (!search) chosen?.scrollIntoView({ block: 'center' });
        if (!matchMedia('(hover: hover)').matches) return; // на телефоне поле открыло бы клавиатуру
        (search ?? chosen)?.focus({ preventScroll: true });
      });
      return { key };
    },
  });

  Calc.ui.picker = { ask(what) { request = what; }, get ready() { return !!request; }, view };
})();
