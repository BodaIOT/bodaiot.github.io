'use strict';
// Общие части разделов «Конвертер» и «Валюты»: два поля с единицами и список, где каждая строка — кнопка.
//
//   make(tag, className, ...children), button(className, onclick, ...children), sign(name, className)
//   const p = pair({ swap: 'Поменять единицы местами', negate: 'Сменить знак' }, { type(side, text), pick(side), swap(), negate() })
//     p.el; p.draw({ a, b, note, bad, signed })     a, b: { title, code, text, computed, label, unitLabel, bad, locked }
//     signed — нужна кнопка «±»: на цифровой клавиатуре телефона минуса нет
//     поле, где текст не изменился, не трогается: курсор остаётся на месте
//   const o = options(onclick)              o.el; o.fill([{ id, name, note, code }]) — строки заново
//     o.value(id, text), o.mark(id, class)  правка на месте: фокус и прокрутка не теряются; id: null снимает отметку
//     у строки может быть group: перед первой строкой группы встаёт её заголовок
//   field(title, { mode, placeholder })     поле с подписью: { el, input }; mode — вид клавиатуры телефона
//   segments(label, [[значение, текст, короткий текст]], value, onchange)   выбор одного: { el, set(value) }; короткий — где узко
//   hint(button, () => title)               имя кнопки-значка вслух и подсказкой; сменилось — button.refresh()
//   speaker(el)(text)                       скажет скринридеру после паузы, повтор не говорит
(function () {
  const { icons, tooltip } = Calc.ui;
  const { LONG } = Calc.tools.pair;
  const SAY = 1200;

  function make(tag, className, ...children) { const el = document.createElement(tag); el.className = className; el.append(...children); return el; }
  function button(className, onclick, ...children) {
    const b = make('button', className, ...children);
    b.type = 'button';
    b.addEventListener('click', onclick);
    return b;
  }
  const sign = (name, className) => { const el = make('span', className); el.innerHTML = icons.sign(name); return el; };
  const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  function ease(input) {
    let entered = false;
    input.addEventListener('focus', () => { entered = true; });
    // Первое нажатие выделяет всё: новое число набирают сразу, не стирая старое
    input.addEventListener('click', () => { if (entered && input.selectionStart === input.selectionEnd) input.select(); entered = false; });
    input.addEventListener('blur', () => { entered = false; });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      if (matchMedia('(hover: hover)').matches) input.select(); else input.blur(); // «Готово» убирает клавиатуру телефона
    });
  }
  function field(title, { mode = 'decimal', placeholder = '' } = {}) {
    const input = make('input', 'field-input');
    Object.assign(input, { type: 'text', inputMode: mode, autocomplete: 'off', maxLength: LONG, placeholder, enterKeyHint: 'done', spellcheck: false });
    ease(input);
    return { input, el: make('label', 'field', make('span', 'field-title', title), input) };
  }
  let groups = 0;
  function segments(label, list, value, onchange) {
    const name = `segments-${++groups}`;
    const el = make('div', 'segments', ...list.map(([id, text, short]) => {
      const input = make('input', 'choice-input');
      Object.assign(input, { type: 'radio', name, value: id, checked: id === value });
      input.addEventListener('change', () => onchange(id));
      if (short) input.setAttribute('aria-label', text);
      return make('label', 'segment-label', input, make('span', 'segment', ...(short ? [make('span', 'segment-long', text), make('span', 'segment-short', short)] : [text])));
    }));
    el.setAttribute('role', 'radiogroup');
    el.setAttribute('aria-label', label);
    return { el, set(next) { for (const input of el.querySelectorAll('input')) input.checked = input.value === next; } };
  }

  function side(name, on) {
    const title = make('span', 'field-title'), input = make('input', 'field-input'), code = make('span', 'unit-code');
    Object.assign(input, { type: 'text', inputMode: 'decimal', autocomplete: 'off', maxLength: LONG, enterKeyHint: 'done', spellcheck: false });
    const unit = button('unit', () => on.pick(name), code, sign('down', 'unit-more'));
    unit.setAttribute('aria-haspopup', 'dialog');
    input.addEventListener('input', () => on.type(name, input.value));
    ease(input);
    return {
      input,
      el: make('div', `pair-row pair-${name}`, make('label', 'field', title, input), unit),
      draw(v) {
        put(title, v.title);
        put(code, v.code);
        if (input.value !== v.text) input.value = v.text;
        input.placeholder = v.computed ? '—' : '0'; // нет ответа — это не ноль
        input.setAttribute('aria-label', v.label);
        unit.setAttribute('aria-label', v.unitLabel);
        unit.disabled = !!v.locked;
        if (v.bad) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      },
    };
  }

  // Кнопка из одного значка: подпись вслух и подсказкой
  function named(el, title) { el.setAttribute('aria-label', title); tooltip.add(el, () => ({ title, text: '', lines: [] })); }

  function hint(el, title) {
    el.refresh = () => el.setAttribute('aria-label', title());
    el.refresh();
    tooltip.add(el, () => ({ title: title(), text: '', lines: [] }));
  }

  let count = 0;
  function pair(words, on) {
    const a = side('a', on), b = side('b', on), note = make('p', 'pair-note');
    note.id = `pair-note-${++count}`;
    const swap = button('swap', on.swap, sign('swap', ''));
    named(swap, words.swap);
    const minus = button('minus', on.negate, '±');
    named(minus, words.negate ?? '');
    for (const s of [a, b]) s.input.setAttribute('aria-describedby', note.id);
    const el = make('div', 'pair', a.el, make('div', 'pair-middle', swap), b.el, note, minus);
    el.dataset.keep = ''; // оба поля остаются над экранной клавиатурой, см. screens.js
    return { el, draw(v) { a.draw(v.a); b.draw(v.b); put(note, v.note); note.classList.toggle('bad', !!v.bad); minus.hidden = !v.signed; } };
  }

  function options(onclick) {
    const el = make('ul', 'options');
    let rows = new Map(), marked = null;
    return {
      el,
      fill(list) {
        marked = null;
        rows = new Map(list.map(({ id, name, note = '', code = '' }) => {
          const value = make('span', 'option-value');
          const b = button('option', () => onclick(id), make('span', 'option-name', name), value, make('span', 'option-note', note), make('span', 'option-code', code));
          return [id, { b, value, li: make('li', '', b) }];
        }));
        let before = '';
        el.replaceChildren(...list.flatMap(({ id, group = '' }) => {
          const caption = group && group !== before ? [make('li', 'option-group', group)] : [];
          before = group;
          return [...caption, rows.get(id).li];
        }));
      },
      value(id, text) { const row = rows.get(id); if (row) put(row.value, text); },
      mark(id, className, attribute = 'aria-current') {
        if (marked === id) return;
        const off = rows.get(marked)?.b, now = rows.get(id)?.b;
        off?.classList.remove(className);
        off?.removeAttribute(attribute);
        now?.classList.add(className);
        now?.setAttribute(attribute, 'true');
        marked = id;
      },
      buttons: () => [...rows.values()].map((r) => r.b),
    };
  }

  function speaker(el) {
    let said = '', timer = 0;
    el.setAttribute('role', 'status');
    return (text, silent) => {
      clearTimeout(timer);
      if (silent) said = text;
      if (text !== said) timer = setTimeout(() => { el.textContent = said = text; }, SAY);
    };
  }

  Calc.ui.parts = { make, button, sign, put, field, segments, hint, pair, options, speaker };
})();
