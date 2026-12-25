'use strict';
// Раздел «Валюты»: пересчёт по курсу ЦБ РФ и курсы всех валют к рублю. Разбор, загрузка и поиск в js/tools/currency.js.
// Курсы загружаются при открытии раздела и по кнопке, сами по себе никогда. Всё пришедшее вставляется текстом.
(function () {
  const TEXT = {
    head: 'Перевод', refresh: 'Обновить', busy: 'Обновляем…', all: 'Курсы к рублю', swap: 'Поменять валюты местами', pick: 'Валюта',
    search: 'Найти: код или название', nothing: 'Ничего не нашлось', number: 'Нужно число', negative: 'Сумма нужна без минуса',
    loadingTitle: 'Загружаем курсы ЦБ РФ', loadingText: 'Обычно это занимает секунду.',
    errorTitle: 'Не удалось загрузить курсы', errorText: 'Проверьте интернет и попробуйте ещё раз.', retry: 'Повторить',
    failed: 'Не удалось обновить курсы, показаны последние сохранённые.',
    source: 'Источник: ЦБ РФ, данные получены через ', site: 'cbr-xml-daily.ru', link: 'https://www.cbr-xml-daily.ru/',
    date: (day) => `Курс ЦБ РФ на ${day}`,
    ahead: 'ЦБ публикует курс на следующий день накануне.',
    loaded: (when) => `Загружено ${when}`,
    today: (time) => `сегодня в ${time}`, before: (day, time) => `${day} в ${time}`,
    field: (name, computed) => (computed ? `${name}: результат` : `${name}: сумма`),
    unit: (name) => `Валюта: ${name}. Выбрать другую`,
    per: (nominal) => `за ${nominal}`,
    same: (a, exact, b) => `${a} ${exact ? '=' : '≈'} ${b}`,
    list: (...parts) => parts.join(', '),
  };
  const LANG = 'ru';
  // Даты словами. День курса — просто число в календаре, часовой пояс его не двигает
  const longDay = (options) => new Intl.DateTimeFormat(LANG, { day: 'numeric', month: 'long', ...options });
  const rateDay = (date) => longDay({ year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`)).replace(/\s*г\.$/, '');
  const localDate = (t) => [t.getFullYear(), t.getMonth() + 1, t.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  function moment(ms, now) {
    const t = new Date(ms), time = new Intl.DateTimeFormat(LANG, { hour: '2-digit', minute: '2-digit' }).format(t);
    return localDate(t) === localDate(now) ? TEXT.today(time) : TEXT.before(longDay().format(t), time);
  }

  const { store, storage } = Calc.ui;
  const { make, button, sign, put, pair: fields, options, speaker } = Calc.ui.parts;
  const { currency, pair } = Calc.tools;
  const { read, format, fraction, order, NBSP } = Calc.tools.number;
  const KEY = 'currency', START = { a: 'USD', b: currency.HOME, text: '100' };
  const money = (v) => format(v, { pad: true });
  const amount = (code, text) => `${text}${NBSP}${code}`;

  Calc.ui.screens.currency = ({ body, column, choose }) => {
    let p = pair.clean(store.get(KEY), (code) => /^[A-Z]{3}$/.test(code), START), built = null;
    const rates = currency.rates({ fetch: (...all) => window.fetch(...all), now: () => Date.now(), store, changed: () => draw() });
    const { state } = rates;
    function set(next) { p = next; store.set(KEY, p); draw(); }

    // ---- Поля ----
    const again = button('head-button', () => rates.refresh());
    const both = fields(TEXT, {
      type: (side, text) => set(pair.type(p, side, text)),
      swap: () => set(pair.swap(p)),
      pick(side) {
        const all = currency.codes(state.data);
        choose({
          title: TEXT.pick, current: p[side], choose: (code) => set(pair.pick(p, side, code)),
          items: all.map((code) => ({ id: code, name: currency.nameOf(state.data, code), code })),
          find: (query) => currency.find(all, state.data, query),
        });
      },
    });
    const warning = make('p', 'warning', TEXT.failed), status = make('p', 'tool-note');
    const link = make('a', 'link', TEXT.site);
    Object.assign(link, { href: TEXT.link, target: '_blank', rel: 'noopener noreferrer' });
    const about = make('div', '', warning, status, make('p', 'tool-note', TEXT.source, link));

    // ---- Курсы ----
    const search = make('input', 'search');
    Object.assign(search, { type: 'search', placeholder: TEXT.search, autocomplete: 'off', maxLength: 40, enterKeyHint: 'done', spellcheck: false });
    search.setAttribute('aria-label', TEXT.search);
    search.addEventListener('input', () => build());
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !matchMedia('(hover: hover)').matches) search.blur(); });
    // Строка списка — курс к рублю, поэтому рубль в паре остаётся, а меняется вторая валюта
    const list = options((code) => { const side = p.a === currency.HOME ? 'b' : p.b === currency.HOME ? 'a' : pair.other(p.side); if (p[side] !== code) set(pair.pick(p, side, code)); });
    const empty = make('p', 'pick-empty', TEXT.nothing);
    const table = make('div', '', make('div', 'search-bar', search), list.el, empty);
    const place = make('div', '');
    const quiet = make('p', 'quiet'), say = speaker(quiet);

    function build() {
      built = state.data;
      const shown = currency.find(currency.codes(state.data).filter((c) => c !== currency.HOME), state.data, search.value);
      list.fill(shown.map((code) => {
        const { nominal } = currency.entry(state.data, code);
        return { id: code, name: currency.nameOf(state.data, code), note: nominal === '1' ? code : `${code}, ${TEXT.per(format(read(nominal)))}` };
      }));
      for (const code of shown) list.value(code, `${currency.entry(state.data, code).value}${NBSP}₽`);
      empty.hidden = shown.length > 0;
      mark();
    }
    function mark() { list.mark(p.a === currency.HOME ? p.b : p.b === currency.HOME ? p.a : pair.to(p), 'chosen'); }
    function hint(title, text, ...more) { return make('div', 'hint', sign('currency', 'hint-icon'), make('p', 'hint-title', title), make('p', 'hint-text', text), ...more); }

    function rule(from, to) {
      const line = (x, y) => { const v = currency.convert(state.data, x, y, fraction(1n)), text = format(v, { long: true }); return TEXT.same(amount(x, '1'), !order(read(text), v), amount(y, text)); };
      return TEXT.list(line(from, to), line(to, from));
    }
    let view = '';
    function draw(silent) {
      const { data, busy, failed } = state;
      if (data) p = pair.clean(p, (code) => !!currency.rateOf(data, code), START); // валюты больше нет у ЦБ
      const from = pair.from(p), to = pair.to(p), value = read(p.text);
      const bad = value === null ? TEXT.number : value && value.n < 0n ? TEXT.negative : '';
      const result = data && value && !bad ? money(currency.convert(data, from, to, value)) : '';
      const part = (side) => {
        const name = currency.nameOf(data, p[side]), typed = side === p.side;
        return { title: name, code: p[side], text: typed ? p.text : result, computed: !typed, label: TEXT.field(name, !typed), unitLabel: TEXT.unit(name), bad: typed && !!bad, locked: !data };
      };
      both.draw({ a: part('a'), b: part('b'), note: bad || (data ? rule(from, to) : ''), bad });

      again.disabled = busy;
      put(again, busy ? TEXT.busy : TEXT.refresh);
      again.hidden = !data;
      about.hidden = !data;
      warning.hidden = !failed || busy;
      const next = data ? 'data' : busy ? 'busy' : 'error';
      if (data) {
        const now = new Date();
        put(status, [TEXT.date(rateDay(data.date)), TEXT.loaded(moment(state.loaded, now))].join('. ') + '.' + (data.date > localDate(now) ? ` ${TEXT.ahead}` : ''));
        if (built !== data) build(); else mark();
      }
      if (next !== view) {
        const key = document.activeElement?.matches?.('.retry');
        view = next;
        place.replaceChildren(data ? table : busy ? hint(TEXT.loadingTitle, TEXT.loadingText) : hint(TEXT.errorTitle, TEXT.errorText, button('add retry', () => rates.refresh(), TEXT.retry)));
        if (key && data) both.el.querySelector('input').focus();
      }
      say(data ? (result ? TEXT.same(amount(from, p.text.trim()), true, amount(to, result)) : bad) : busy ? '' : TEXT.errorTitle, silent === true);
    }

    body.classList.add('split');
    column.append(
      make('div', 'pane pane-main', make('div', 'pane-inner', make('div', 'tool-head', make('h2', 'tool-title', TEXT.head), again), both.el, about)),
      make('div', 'pane pane-side', make('div', 'pane-inner', make('div', 'tool-head', make('h2', 'tool-title', TEXT.all)), place)),
      quiet,
    );
    window.addEventListener('storage', (e) => { if (e.key === storage.PREFIX + currency.KEY) rates.reread(); });
    return { show() { rates.open(); } };
  };
})();
