'use strict';
// Раздел «Валюты»: пересчёт по курсу ЦБ РФ и курсы всех валют к рублю. Разбор, загрузка и поиск в js/tools/currency.js.
// Курсы загружаются при открытии раздела и по кнопке, сами по себе никогда. Всё пришедшее вставляется текстом.
(function () {
  const { i18n } = Calc, { t } = i18n;
  const SITE = { name: 'cbr-xml-daily.ru', link: 'https://www.cbr-xml-daily.ru/' };
  let query = ''; // что ищут в списке курсов: переживает смену языка
  // Даты словами. День курса — просто число в календаре, часовой пояс его не двигает
  const longDay = (options) => new Intl.DateTimeFormat(i18n.locale, { day: 'numeric', month: 'long', ...options });
  function rateDay(date) { // без хвоста «г.» после года
    const parts = longDay({ year: 'numeric', timeZone: 'UTC' }).formatToParts(new Date(`${date}T00:00:00Z`));
    return parts.slice(0, parts.map((p) => p.type).lastIndexOf('year') + 1).map((p) => p.value).join('');
  }
  const localDate = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  function moment(ms, now) {
    const at = new Date(ms), time = new Intl.DateTimeFormat(i18n.locale, { timeStyle: 'short' }).format(at);
    return localDate(at) === localDate(now) ? t('currency.loadedToday', { time }) : t('currency.loadedBefore', { day: longDay().format(at), time });
  }

  const { store, storage } = Calc.ui;
  const { make, button, sign, put, pair: fields, options, speaker } = Calc.ui.parts;
  const { currency, pair } = Calc.tools;
  const { read, parse, format, stored, shown, fraction, order, NBSP } = Calc.tools.number;
  const KEY = 'currency', START = { a: 'USD', b: currency.HOME, text: '100' };
  const same = (a, exact, b) => t('pair.same', { a, sign: exact ? '=' : '≈', b });
  const money = (v) => format(v, { pad: true });
  const amount = (code, text) => `${text}${NBSP}${code}`;

  Calc.ui.screens.currency = ({ body, column, choose, signal }) => {
    let p = pair.clean(store.get(KEY), (code) => /^[A-Z]{3}$/.test(code), START), built = null;
    p.text = shown(p.text);
    const rates = currency.rates({ fetch: (...all) => window.fetch(...all), now: () => Date.now(), store, changed: () => draw() });
    const { state } = rates;
    function set(next) { p = next; store.set(KEY, { ...p, text: stored(p.text) }); draw(); }

    // ---- Поля ----
    const again = button('head-button', () => rates.refresh());
    const both = fields({ swap: t('currency.swap') }, {
      type: (side, text) => set(pair.type(p, side, text)),
      swap: () => set(pair.swap(p)),
      pick(side) {
        const all = currency.codes(state.data);
        choose({
          title: t('currency.pick'), current: p[side], choose: (code) => set(pair.pick(p, side, code)),
          items: all.map((code) => ({ id: code, name: currency.nameOf(state.data, code), code })),
          find: (query) => currency.find(all, state.data, query),
        });
      },
    });
    const warning = make('p', 'warning', t('currency.failed')), status = make('p', 'tool-note');
    const link = make('a', 'link', SITE.name);
    Object.assign(link, { href: SITE.link, target: '_blank', rel: 'noopener noreferrer' });
    const about = make('div', '', warning, status, make('p', 'tool-note', t('currency.source'), link));

    // ---- Курсы ----
    const search = make('input', 'search');
    Object.assign(search, { type: 'search', placeholder: t('pair.search'), autocomplete: 'off', maxLength: 40, enterKeyHint: 'done', spellcheck: false });
    search.setAttribute('aria-label', t('pair.search'));
    search.value = query;
    search.addEventListener('input', () => { query = search.value; build(); });
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !matchMedia('(hover: hover)').matches) search.blur(); });
    // Строка списка — курс к рублю, поэтому рубль в паре остаётся, а меняется вторая валюта
    const list = options((code) => { const side = p.a === currency.HOME ? 'b' : p.b === currency.HOME ? 'a' : pair.other(p.side); if (p[side] !== code) set(pair.pick(p, side, code)); });
    const empty = make('p', 'pick-empty', t('pair.nothing'));
    const table = make('div', '', make('div', 'search-bar', search), list.el, empty);
    const place = make('div', '');
    const quiet = make('p', 'quiet'), say = speaker(quiet);

    function build() {
      built = state.data;
      const found = currency.find(currency.codes(state.data).filter((c) => c !== currency.HOME), state.data, search.value);
      list.fill(found.map((code) => {
        const { nominal } = currency.entry(state.data, code);
        return { id: code, name: currency.nameOf(state.data, code), note: nominal === '1' ? code : `${code}, ${t('currency.per', { n: format(parse(nominal)) })}` };
      }));
      for (const code of found) list.value(code, t('currency.rate', { n: shown(currency.entry(state.data, code).value) }));
      empty.hidden = found.length > 0;
      mark();
    }
    function mark() { list.mark(p.a === currency.HOME ? p.b : p.b === currency.HOME ? p.a : pair.to(p), 'chosen'); }
    function hint(title, text, ...more) { return make('div', 'hint', sign('currency', 'hint-icon'), make('p', 'hint-title', title), make('p', 'hint-text', text), ...more); }

    function rule(from, to) {
      const line = (x, y) => { const v = currency.convert(state.data, x, y, fraction(1n)), text = format(v, { long: true }); return same(amount(x, '1'), !order(read(text), v), amount(y, text)); };
      return `${line(from, to)}${i18n.semi} ${line(to, from)}`;
    }
    let view = '';
    function draw(silent) {
      const { data, busy, failed } = state;
      if (data) p = pair.clean(p, (code) => !!currency.rateOf(data, code), START); // валюты больше нет у ЦБ
      const from = pair.from(p), to = pair.to(p), value = read(p.text);
      const bad = value === null ? t('pair.number') : value && value.n < 0n ? t('currency.negative') : '';
      const result = data && value && !bad ? money(currency.convert(data, from, to, value)) : '';
      const part = (side) => {
        const name = currency.nameOf(data, p[side]), typed = side === p.side;
        return { title: name, code: p[side], text: typed ? p.text : result, computed: !typed, label: t(typed ? 'currency.value' : 'pair.result', { name }), unitLabel: t('currency.unit', { name }), bad: typed && !!bad, locked: !data };
      };
      both.draw({ a: part('a'), b: part('b'), note: bad || (data ? rule(from, to) : ''), bad });

      again.disabled = busy;
      put(again, t(busy ? 'currency.busy' : 'currency.refresh'));
      again.hidden = !data;
      about.hidden = !data;
      warning.hidden = !failed || busy;
      const next = data ? 'data' : busy ? 'busy' : 'error';
      if (data) {
        const now = new Date();
        put(status, [t('currency.date', { day: rateDay(data.date) }), moment(state.loaded, now), ...(data.date > localDate(now) ? [t('currency.ahead')] : [])].join(' '));
        if (built !== data) build(); else mark();
      }
      if (next !== view) {
        const key = document.activeElement?.matches?.('.retry');
        view = next;
        place.replaceChildren(data ? table : busy ? hint(t('currency.loadingTitle'), t('currency.loadingText')) : hint(t('currency.errorTitle'), t('currency.errorText'), button('add retry', () => rates.refresh(), t('currency.retry'))));
        if (key && data) both.el.querySelector('input').focus();
      }
      say(data ? (result ? same(amount(from, p.text.trim()), true, amount(to, result)) : bad) : busy ? '' : t('currency.errorTitle'), silent === true);
    }

    body.classList.add('split');
    column.append(
      make('div', 'pane pane-main', make('div', 'pane-inner', make('div', 'tool-head', make('h2', 'tool-title', t('currency.head')), again), both.el, about)),
      make('div', 'pane pane-side', make('div', 'pane-inner', make('div', 'tool-head', make('h2', 'tool-title', t('currency.all'))), place)),
      quiet,
    );
    window.addEventListener('storage', (e) => { if (e.key === storage.PREFIX + currency.KEY) rates.reread(); }, { signal });
    return { show() { rates.open(); } };
  };
})();
