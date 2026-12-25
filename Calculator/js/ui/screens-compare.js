'use strict';
// Вкладка «Сравнение» раздела «Экраны»: поле, карточки, итог словами, готовые размеры. Расчёт в js/tools/screens.js.
//
//   const view = Calc.ui.monitors.compare({ state, choose });
//     view.main, view.side     содержимое двух частей      view.draw({ smooth })     нарисовать по state
//     view.put(экран)          добавить экран или, если их уже четыре, поставить вместо выбранного
// state живёт в screens-section.js, пока открыта страница. У экрана кроме чисел: own — это «Мой экран»; raw — текст поля, в котором
// набирают или ошиблись; bad — ошибки по полям. Ошибка не портит рисунок: он стоит на последнем верном числе.
(function () {
  const { t } = Calc.i18n;
  const { make, button, sign, put, field, hint, segments, speaker } = Calc.ui.parts;
  const tool = Calc.tools.screens, { words, say } = tool;
  const FIELDS = ['w', 'h', 'ratio', 'd', 'cw', 'ch'];

  function compare({ state, choose }) {
    const { list } = state;
    // ---- Числа в полях ----
    function values(s) {
      const c = tool.size(s);
      return { w: String(s.w), h: String(s.h), ratio: tool.named(s.w, s.h).exact, d: s.d ? say(s.d, 2) : '', cw: c ? say(c.w, 1) : '', ch: c ? say(c.h, 1) : '' };
    }
    const only = ({ w, h, d, lock }) => ({ w, h, d, lock, own: false, raw: {}, bad: {} });
    function type(i, name, text) {
      const s = list[i], before = values(s), { screen, error } = tool.edit(s, name, text);
      if (screen) {
        Object.assign(s, screen, { own: false });
        const now = values(s);
        for (const key of FIELDS) if (key !== name && now[key] !== before[key]) { delete s.raw[key]; delete s.bad[key]; } // пересчитано заново
      }
      s.raw[name] = text;
      if (error) s.bad[name] = error; else delete s.bad[name];
      draw({ smooth: true });
    }
    function leave(i, name) { // ушли из поля: верное записывается как положено, пустое возвращается к прежнему
      const s = list[i];
      if (!s || s.bad[name] || !(name in s.raw)) return;
      delete s.raw[name];
      draw();
    }

    // ---- Поле ----
    const board = Calc.ui.monitors.stage({
      pick,
      drag(i, screen) { list[i] = only(screen); state.active = i; draw(); },
      done() { draw({ smooth: true }); },
    });
    const align = segments(t('screens.align'), [['corner', t('screens.corner'), t('screens.cornerShort')], ['center', t('screens.center'), t('screens.centerShort')], ['side', t('screens.side')]], state.align, (v) => { state.align = v; draw({ smooth: true }); });
    const unit = segments(t('screens.unit'), [['cm', t('screens.inCm'), t('screens.inCmShort')], ['px', t('screens.inPx'), t('screens.inPxShort')]], state.unit, (v) => { state.unit = v; draw({ smooth: true }); });
    const readout = make('p', 'mon-readout');
    const lack = make('span', ''), enter = button('choice', () => { const i = list.findIndex((s) => !s.d); pick(i); cards[i].fields.d.input.focus(); }, t('screens.enter'));
    const missing = make('div', 'mon-missing', lack, enter);
    const heading = make('h2', 'tool-title', t('screens.against')), outcome = make('ul', 'mon-verdict');

    // ---- Карточки ----
    const cards = [], box = make('ol', 'mon-cards');
    function pick(i) {
      if (state.active === i) return;
      state.active = i;
      draw();
    }
    function createCard() {
      const card = { fields: {} }, at = () => cards.indexOf(card), id = `mon-error-${cards.length}`;
      card.badge = make('span', 'mon-badge');
      card.title = make('span', 'mon-title');
      card.sum = make('span', 'mon-sum');
      card.head = button('mon-head', () => pick(at()), card.badge, card.title, card.sum);
      card.drop = button('mon-icon', () => remove(at()), sign('cross', ''));
      hint(card.drop, () => t('screens.drop', { n: at() + 1 }));
      for (const [name, title, mode] of [['w', t('screens.w'), 'numeric'], ['h', t('screens.h'), 'numeric'], ['ratio', t('screens.ratio'), 'text'], ['d', t('screens.d'), 'decimal'], ['cw', t('screens.cw'), 'decimal'], ['ch', t('screens.ch'), 'decimal']]) {
        const f = card.fields[name] = field(title, { mode, placeholder: '—' });
        f.title = name === 'd' ? t('screens.inches') : title; // вслух — словом, а не знаком
        f.input.setAttribute('aria-describedby', id);
        f.input.addEventListener('input', () => type(at(), name, f.input.value));
        f.input.addEventListener('blur', () => leave(at(), name));
      }
      const change = (fn) => () => { const i = at(); list[i] = { ...only(fn(list[i])), own: list[i].own }; draw({ smooth: true }); };
      card.lock = button('mon-icon', change(tool.lock));
      hint(card.lock, () => t(list[at()]?.lock ? 'screens.unlock' : 'screens.lock'));
      card.turn = button('mon-icon', change(tool.turn), sign('turn', ''));
      hint(card.turn, () => t('screens.turn'));
      card.error = make('p', 'mon-error bad');
      card.error.id = id;
      card.facts = make('span', '');
      const { w, h, ratio, d, cw, ch } = card.fields;
      card.body = make('div', 'mon-body', w.el, card.lock, h.el, ratio.el, card.turn, d.el, cw.el, make('span', 'mon-by', '×'), ch.el, card.error,
        make('div', 'mon-foot', card.facts, button('head-button', () => presets(at()), t('screens.preset'))));
      card.el = make('li', 'mon-card', make('div', 'mon-top', card.head, card.drop), card.body);
      card.body.dataset.keep = '';
      return card;
    }
    function drawCard(card, s, i) {
      const now = values(s), open = i === state.active;
      card.el.className = `mon-card mon-${i + 1}${open ? ' open' : ''}`;
      put(card.badge, String(i + 1));
      put(card.title, s.own ? `${t('screens.own')}, ${words.pixels(s)}` : words.pixels(s));
      put(card.sum, [s.d ? words.diagonal(s.d) : '', s.d ? words.size(s) : '', words.ratio(s) || now.ratio].filter(Boolean).join(' · '));
      card.head.setAttribute('aria-label', `${t('screens.one', { n: i + 1 })}: ${card.title.textContent}, ${card.sum.textContent}`);
      card.head.setAttribute('aria-expanded', String(open));
      card.drop.hidden = list.length === 1;
      card.drop.refresh();
      card.body.hidden = !open;
      for (const name of FIELDS) {
        const { input, title } = card.fields[name], text = s.raw[name] ?? now[name];
        if (input.value !== text) input.value = text;
        input.setAttribute('aria-label', t('screens.of', { n: i + 1, name: title }));
        if (s.bad[name]) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      }
      const wrong = FIELDS.map((name) => s.bad[name]).find(Boolean);
      put(card.error, wrong ? t(`screens.errors.${wrong}`) : '');
      card.lock.classList.toggle('on', !!s.lock);
      card.lock.setAttribute('aria-pressed', String(!!s.lock));
      const icon = s.lock ? 'lock' : 'unlock';
      if (card.icon !== icon) card.lock.replaceChildren(sign(card.icon = icon, ''));
      card.lock.refresh();
      put(card.facts, [words.ratio(s), s.d ? words.density(s) : '', words.mega(s), s.d && Calc.i18n.lang === 'en' ? words.inches(s) : ''].filter(Boolean).join(' · '));
    }

    // ---- Добавить, заменить, удалить ----
    const plus = button('add mon-add', () => presets(list.length < tool.COUNT ? -1 : state.active));
    function presets(i) { // -1 — новый экран
      const items = [{ id: 'custom', name: t('screens.custom'), note: t('screens.customNote') }, ...tool.presets.map(tool.describe)];
      const ids = items.map((item) => item.id), s = list[i], now = s && tool.presets.find((p) => p.w === s.w && p.h === s.h && p.d === s.d);
      choose({
        title: i < 0 ? t('screens.add') : t('screens.replace', { n: i + 1 }), items, current: now?.id, hint: t('screens.find'),
        find: (query) => tool.search(ids, query),
        choose(id) {
          const p = tool.presets.find((q) => q.id === id) ?? { w: 1920, h: 1080, d: null };
          set({ w: p.w, h: p.h, d: p.d, lock: null }, i);
          if (id === 'custom') cards[state.active].fields.w.input.select();
        },
      });
    }
    function set(screen, i = -1) {
      if (i < 0) { list.push(null); i = list.length - 1; }
      list[i] = { ...only(screen), own: !!screen.own };
      state.active = i;
      draw({ smooth: true });
      cards[i].el.scrollIntoView({ block: 'nearest' });
    }
    function remove(i) {
      const focused = cards[i].el.contains(document.activeElement);
      list.splice(i, 1);
      if (state.active > i || state.active >= list.length) state.active--;
      if (typeof state.fit.target === 'number' && (state.fit.target > i || state.fit.target >= list.length)) state.fit.target = Math.max(0, state.fit.target - 1);
      draw({ smooth: true });
      if (focused) cards[Math.min(i, list.length - 1)].head.focus();
    }

    const fit = Calc.ui.monitors.fit({ state, choose });
    const quiet = make('p', 'quiet'), speak = speaker(quiet);

    function draw({ smooth = false, silent = false } = {}) {
      while (cards.length > list.length) cards.pop().el.remove();
      while (cards.length < list.length) { const card = createCard(); cards.push(card); box.append(card.el); }
      cards.forEach((card, i) => drawCard(card, list[i], i));
      board.draw({ list, active: state.active, align: state.align, unit: state.unit }, { smooth });

      const s = list[state.active], none = state.unit === 'cm' ? list.flatMap((x, i) => (x.d ? [] : [i + 1])) : [];
      const measured = state.unit === 'cm' && s.d;
      put(readout, `${t('screens.one', { n: state.active + 1 })}: ${measured ? words.size(s) : words.pixels(s)} · ${words.ratio(s) || tool.named(s.w, s.h).name}`);
      missing.hidden = !none.length;
      missing.classList.toggle('alone', none.length === list.length);
      put(lack, t(none.length > 1 ? 'screens.needMany' : 'screens.needOne', { n: none.join(', ') }));

      const lines = list.slice(1).map((x, i) => tool.verdict(list[0], x, i + 1));
      heading.hidden = !lines.length;
      outcome.replaceChildren(...(lines.length ? lines.map(({ who, text }, i) => make('li', `mon-${i + 2}`, make('b', '', who), Calc.i18n.lang === 'en' ? ': ' : ' ', text)) : [make('li', 'mon-alone', t('screens.alone'))]));
      put(plus, list.length < tool.COUNT ? t('screens.add') : t('screens.replace', { n: state.active + 1 }));
      speak(lines.map(({ who, text }) => t('screens.said', { who, text })).join('. '), silent);
      fit.draw();
    }

    return {
      main: [make('div', 'mon-bar', align.el, unit.el), make('div', 'mon-field', board.el, missing), readout, make('div', 'mon-outcome', heading, outcome), quiet],
      side: [make('div', 'tool-head', make('h2', 'tool-title', t('screens.list'))), box, plus, fit.el],
      draw,
      put: (screen) => set(screen, list.length < tool.COUNT ? -1 : state.active),
    };
  }

  Calc.ui.monitors.compare = compare;
})();
