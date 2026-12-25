'use strict';
// Содержимое панелей: что показать в истории и настройках. Рамка, шапка и закрытие — в sheet.js.
//
//   Calc.ui.panels({ history, prefs, pick, close }) → { history, settings }   для Calc.ui.sheet
//     pick(entry) — выбрана запись истории; close() — закрыть панель
(function () {
  const { icons, render } = Calc.ui;
  const make = (tag, className, ...children) => { const el = document.createElement(tag); el.className = className; el.append(...children); return el; };
  function button(className, content, onclick, label) {
    const b = make('button', className);
    b.type = 'button';
    if (label) { b.setAttribute('aria-label', label); b.innerHTML = content; } else b.textContent = content;
    b.addEventListener('click', onclick);
    return b;
  }

  // ---- История ----
  function historyPanel({ history, pick, close }) {
    function row(entry, again) {
      const { state, ast } = Calc.editor.formula.read(entry.rows);
      if (state !== 'ready') return null;
      const card = button('past', '', () => { pick(entry); close(); });
      const line = make('div', 'past-line', render.formula(entry.rows, { mode: 'input', label: Calc.ui.answer.speak(ast) }));
      card.append(line);
      try { card.append(...render.brief(entry.result, { ast })); } catch { return null; } // запись испорчена
      if (entry.angle === 'deg') card.append(make('div', 'past-note', 'в градусах'));
      const drop = button('past-drop', icons.sign('cross'), () => {
        const at = [...item.parentElement.children].indexOf(item), byKey = document.activeElement === drop;
        history.remove(entry.id);
        again();
        if (byKey) focusAt(at);
      }, 'Удалить запись');
      const item = make('li', 'past-item', card, drop);
      return item;
    }
    let focusAt = () => {};

    return {
      title: 'История',
      fill({ body, extra }) {
        let ask = null;
        function hide() { ask.remove(); ask = null; wipe.hidden = false; }
        const wipe = button('header-text', 'Очистить', () => {
          const byKey = document.activeElement === wipe;
          const no = button('choice', 'Отмена', () => { hide(); if (byKey) wipe.focus(); });
          const yes = button('choice choice-main', 'Удалить', () => { history.clear(); draw(); body.closest('.sheet').focus(); });
          ask = make('div', 'ask', make('p', '', 'Удалить все записи?'), no, yes);
          ask.setAttribute('role', 'group');
          ask.setAttribute('aria-label', 'Удалить все записи?');
          wipe.hidden = true;
          body.prepend(ask);
          body.scrollTop = 0;
          if (byKey) no.focus();
        });
        extra.append(wipe);
        focusAt = (i) => (body.querySelectorAll('.past-drop')[i] || [...body.querySelectorAll('.past-drop')].pop() || body.closest('.sheet')).focus();
        function draw() {
          const scroll = body.scrollTop;
          const items = history.list().map((e) => row(e, draw)).filter(Boolean);
          ask = null;
          wipe.hidden = !items.length;
          if (items.length) body.replaceChildren(make('ul', 'past-list', ...items));
          else {
            const picture = make('div', 'blank-icon');
            picture.innerHTML = icons.sign('history');
            body.replaceChildren(make('div', 'blank', picture, make('p', 'blank-title', 'Пока пусто'), make('p', 'blank-text', 'Решённые задачи сохраняются здесь сами. Нажмите на задачу, чтобы вернуть её во ввод.')));
          }
          body.scrollTop = scroll;
        }
        draw();
        return { escape() { if (!ask) return false; hide(); return true; } };
      },
    };
  }

  // ---- Настройки ----
  function settingsPanel({ prefs }) {
    const { ACCENTS } = Calc.ui.settings;
    let count = 0;
    // Настоящие radio: стрелки и скринридер работают сами
    function radio(name, value, label, content, className) {
      const input = make('input', 'choice-input');
      Object.assign(input, { type: 'radio', name, value, checked: prefs.value[name] === value });
      input.addEventListener('change', () => prefs.set({ [name]: value }));
      const out = make('label', className, input, content);
      if (label) input.setAttribute('aria-label', label);
      return out;
    }
    function group(title, className, ...children) {
      const caption = make('h3', 'group-title', title), box = make('div', className, ...children);
      caption.id = `group-${++count}`;
      box.setAttribute('role', 'radiogroup');
      box.setAttribute('aria-labelledby', caption.id);
      return make('section', 'group', caption, box);
    }
    const segments = (title, name, options) => group(title, 'segments', ...options.map(([value, text]) => radio(name, value, '', make('span', 'segment', text), 'segment-label')));
    function swatch(color) {
      const spot = make('span', 'swatch');
      spot.style.background = color;
      return spot;
    }
    function custom() { // свой цвет: сам круг это <input type="color"> поверх
      const { accent } = prefs.value, own = !ACCENTS.some(([c]) => c === accent);
      const spot = swatch(own ? accent : ''), input = make('input', 'choice-input swatch-pick');
      Object.assign(input, { type: 'color', value: accent });
      input.setAttribute('aria-label', 'Свой цвет');
      spot.classList.toggle('rainbow', !own);
      const out = make('label', `swatch-label${own ? ' chosen' : ''}`, input, spot);
      input.addEventListener('input', () => {
        prefs.set({ accent: input.value }, { keep: false });
        spot.style.background = input.value;
        spot.classList.remove('rainbow');
        out.classList.add('chosen');
        for (const r of out.parentElement.querySelectorAll('[name="accent"]')) r.checked = false;
      });
      input.addEventListener('change', () => prefs.set({ accent: input.value }));
      return out;
    }

    return {
      title: 'Настройки',
      fill({ body }) {
        const mine = custom();
        const colors = group('Акцентный цвет', 'swatches', ...ACCENTS.map(([c, name]) => radio('accent', c, name, swatch(c), 'swatch-label')), mine);
        colors.addEventListener('change', (e) => { if (e.target.name === 'accent') mine.classList.remove('chosen'); });
        body.replaceChildren(
          segments('Тема', 'theme', [['light', 'Светлая'], ['dark', 'Тёмная'], ['system', 'Как в системе']]),
          colors,
          segments('Углы', 'angle', [['rad', 'Радианы'], ['deg', 'Градусы']]),
          make('p', 'group-hint', 'Для тригонометрии без знака градуса. Тот же переключатель стоит на клавиатуре: rad и deg.'),
        );
      },
    };
  }

  Calc.ui.panels = (options) => ({ history: historyPanel(options), settings: settingsPanel(options) });
})();
