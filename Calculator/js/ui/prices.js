'use strict';
// Раздел «Сравнение цен»: список товаров и сравнение. Расчёт и слова в js/tools/prices.js, здесь только экран.
//
// Строки списка не пересоздаются при вводе: меняются тексты под полями, поэтому курсор и прокрутка остаются на месте.
// Скринридеру сравнение сообщается одной фразой и только после паузы во вводе (.quiet), сама таблица молчит.
(function () {
  const { icons, store } = Calc.ui;
  const { clean, compare, names, speech, blank, LIMIT, LONG } = Calc.tools.prices;
  const KEY = 'prices', SAY = 1200; // мс тишины перед объявлением результата
  let count = 0;

  function make(tag, className, ...children) { const el = document.createElement(tag); el.className = className; el.append(...children); return el; }
  function button(className, onclick, ...children) {
    const b = make('button', className, ...children);
    b.type = 'button';
    b.addEventListener('click', onclick);
    return b;
  }
  const sign = (name, className) => { const el = make('span', className); el.innerHTML = icons.sign(name); return el; };
  // Число с подписью: такое же поле подойдёт и другим разделам
  function field(title, placeholder) {
    const input = make('input', 'field-input');
    Object.assign(input, { type: 'text', inputMode: 'decimal', autocomplete: 'off', maxLength: LONG, placeholder, enterKeyHint: 'next', spellcheck: false });
    return { input, el: make('label', 'field', make('span', 'field-title', title), input) };
  }
  // Цена двумя кусками, чтобы перенос был только между ними
  const price = (lines, className) => make('span', className, ...lines.flatMap((text, i) => (i ? [' ', make('span', 'price-also', text)] : [make('span', 'price-main', text)])));

  Calc.ui.screens.prices = ({ body, column }) => {
    let items = clean(store.get(KEY)), rows = [], say = 0, said = '';

    // ---- Список ----
    function createRow() {
      const id = `price-${++count}`;
      const cost = field('Стоимость, ₽', '0'), amount = field('Номинал', 'г, мл, шт.');
      const row = { cost: cost.input, amount: amount.input, number: make('span', 'product-number'), note: make('p', 'product-note'), badge: make('span', 'badge') };
      row.drop = button('product-drop', () => remove(rows.indexOf(row)));
      row.drop.innerHTML = icons.sign('cross');
      row.note.id = id;
      row.badge.hidden = true;
      row.el = make('li', 'product', row.number, cost.el, amount.el, row.drop, make('div', 'product-price', row.note, row.badge));
      row.el.dataset.keep = ''; // целиком остаётся над экранной клавиатурой, см. screens.js
      for (const name of ['cost', 'amount']) {
        row[name].setAttribute('aria-describedby', id);
        row[name].addEventListener('input', () => { items[rows.indexOf(row)][name] = row[name].value; changed(); });
        row[name].addEventListener('keydown', (e) => move(e, rows.indexOf(row), name));
      }
      return row;
    }
    // Экран по списку items: добавляет и убирает строки, поле с тем же текстом не трогает
    function sync() {
      while (rows.length > items.length) rows.pop().el.remove();
      while (rows.length < items.length) { const row = createRow(); rows.push(row); list.append(row.el); }
      rows.forEach((row, i) => {
        const name = `Товар ${i + 1}`;
        row.number.textContent = i + 1;
        row.cost.setAttribute('aria-label', `${name}: стоимость в рублях`);
        row.amount.setAttribute('aria-label', `${name}: номинал`);
        row.drop.setAttribute('aria-label', `Удалить товар ${i + 1}`);
        for (const key of ['cost', 'amount']) if (row[key].value !== items[i][key]) row[key].value = items[i][key];
      });
      draw();
    }
    function changed() { store.set(KEY, items); draw(); }

    function focus(i, name) {
      const row = rows[i], target = row[name].hidden ? row.cost : row[name];
      target.focus({ preventScroll: true });
      if (name !== 'drop') target.select();
      row.el.scrollIntoView({ block: 'nearest' });
    }
    function add() {
      if (items.length >= LIMIT) return;
      items.push(blank());
      store.set(KEY, items);
      sync();
      focus(items.length - 1, 'cost');
    }
    function remove(i) {
      const row = rows[i], active = document.activeElement;
      const name = ['cost', 'amount', 'drop'].find((k) => row[k] === active);
      if (items.length === 1) items[0] = blank(); // последняя строка остаётся, но пустая
      else {
        if (name) focus(i + 1 < rows.length ? i + 1 : i - 1, name); // до удаления: иначе телефон спрячет клавиатуру
        items.splice(i, 1);
        rows.splice(i, 1);
        row.el.remove();
      }
      store.set(KEY, items);
      sync();
      if (name && items.length === 1) focus(0, name);
    }
    function move(e, i, name) {
      if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        if (name === 'cost') focus(i, 'amount');
        else if (i + 1 < rows.length) focus(i + 1, 'cost');
        else if (items[i].cost.trim() || items[i].amount.trim()) add();
        else focus(i, 'cost'); // пустой последний товар: второй пустой не нужен
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const to = i + (e.key === 'ArrowDown' ? 1 : -1);
        if (rows[to]) focus(to, name);
      }
    }

    // ---- «Очистить» с подтверждением на месте заголовка ----
    const head = make('div', 'tool-head');
    const wipe = button('head-button', () => ask(document.activeElement === wipe), 'Очистить');
    const heading = make('h2', 'tool-title', 'Товары');
    function calm() { head.replaceChildren(heading, wipe); head.removeAttribute('role'); head.removeAttribute('aria-label'); }
    function ask(byKey) {
      const no = button('choice', () => { const key = document.activeElement === no; calm(); if (key) wipe.focus(); }, 'Отмена');
      const yes = button('choice choice-main', () => {
        items = clean();
        store.set(KEY, items);
        calm();
        sync();
        focus(0, 'cost');
      }, 'Удалить');
      head.replaceChildren(make('p', 'tool-question', 'Удалить все товары?'), no, yes);
      head.setAttribute('role', 'group');
      head.setAttribute('aria-label', 'Удалить все товары?');
      if (byKey) no.focus();
    }
    head.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !wipe.isConnected) { calm(); wipe.focus(); } });
    calm();

    // ---- Результат ----
    const list = make('ol', 'products');
    const plus = button('add', add, sign('plus', 'add-icon'), make('span', '', 'Добавить товар'));
    const outcome = make('div', 'outcome');
    const quiet = make('p', 'quiet');
    quiet.setAttribute('role', 'status');

    function hint(title, text) { return [make('div', 'hint', sign('prices', 'hint-icon'), make('p', 'hint-title', title), make('p', 'hint-text', text))]; }
    const units = 'Номинал у всех товаров должен быть в одних единицах: в граммах, миллилитрах или штуках.';
    function results(report) {
      const { rows: priced, best, worst, order } = report;
      if (!report.ready) return hint('Сравним цену за единицу', `Введите стоимость и номинал хотя бы двух товаров, например 1000 ₽ за 100. ${units}`);
      const lead = priced[best[0]].lines;
      if (report.ready === 1) return hint(`${names(best)}: ${lead[0]}`, `Чтобы сравнить, заполните ещё один товар. ${units}`);

      const out = [];
      if (worst.length) {
        out.push(make('div', 'verdict',
          make('p', 'verdict-title', best.length > 1 ? 'Выгоднее всего, цена одинаковая' : 'Выгоднее всего'),
          make('p', 'verdict-name', names(best)),
          price(lead, 'verdict-price'),
          make('p', 'verdict-note', make('b', 'good', report.saving.replace(/^./, (c) => c.toUpperCase())), ' выгоднее самого дорогого')));
        out.push(make('dl', 'facts',
          make('div', 'fact', make('dt', '', worst.length > 1 ? 'Самые дорогие' : 'Самый дорогой'), make('dd', '', make('b', '', names(worst)), price(priced[worst[0]].lines, 'fact-price'), make('span', 'fact-note', make('b', 'bad', report.dearer), ' дороже лучшего'))),
          make('div', 'fact', make('dt', '', 'Разница'), make('dd', '', price(report.gap, 'fact-price')))));
      } else {
        out.push(make('div', 'verdict',
          make('p', 'verdict-title', 'Ничья'),
          make('p', 'verdict-name', 'Цена одинаковая'),
          price(lead, 'verdict-price'),
          make('p', 'verdict-note', names(best))));
      }
      if (worst.length) {
        out.push(make('h3', 'tool-title rank-title', 'От дешёвого к дорогому'), make('ol', 'ranks', ...order.map(({ index, place, dearer, share }) => {
          const { lines, best: top, worst: last } = priced[index], bar = make('span', 'rank-bar');
          bar.style.setProperty('--share', share);
          return make('li', `rank${top ? ' top' : last ? ' last' : ''}`, make('span', 'rank-place', String(place)), make('span', 'rank-name', names([index])), make('span', 'rank-price', lines.at(-1)), make('span', 'rank-note', dearer ? `${dearer} дороже лучшего` : 'лучшая цена'), bar);
        })));
      }
      if (report.skipped.length) out.push(make('p', 'tool-note', `Не сравниваются, заполнены не до конца: ${names(report.skipped, 'товары', 'товар')}.`));
      out.push(make('p', 'tool-note', units));
      return out;
    }

    function draw() {
      const report = compare(items);
      rows.forEach((row, i) => {
        const { state, note, lines, best, worst, field: wrong } = report.rows[i];
        row.note.replaceChildren(...(lines ? [price(lines, 'price')] : [note || 'Цена за единицу']));
        row.note.className = `product-note ${state}`;
        row.badge.hidden = !best && !worst;
        row.badge.textContent = best ? 'Лучшая цена' : worst ? 'Худшая цена' : '';
        row.badge.className = `badge ${best ? 'good' : 'bad'}`;
        for (const key of ['cost', 'amount']) if (wrong === key) row[key].setAttribute('aria-invalid', 'true'); else row[key].removeAttribute('aria-invalid');
        row.drop.hidden = rows.length === 1 && state === 'empty';
      });
      wipe.hidden = report.rows.every((r) => r.state === 'empty') && rows.length <= 2;
      plus.disabled = items.length >= LIMIT;
      outcome.replaceChildren(...results(report));
      clearTimeout(say);
      const text = speech(report);
      if (text !== said) say = setTimeout(() => { quiet.textContent = said = text; }, SAY);
    }

    body.classList.add('split');
    column.append(
      make('div', 'pane pane-main', make('div', 'pane-inner', head, list, make('div', 'add-bar', plus))),
      make('div', 'pane pane-side', make('div', 'pane-inner', make('div', 'tool-head', make('h2', 'tool-title', 'Результат')), outcome)),
      quiet,
    );
    sync();
    clearTimeout(say); // при открытии молчим
    said = speech(compare(items));

    window.addEventListener('storage', (e) => { // список изменили в другой вкладке
      if (e.key !== null && e.key !== Calc.ui.storage.PREFIX + KEY) return;
      store.fresh(KEY);
      items = clean(store.get(KEY));
      sync();
    });
    return {};
  };
})();
