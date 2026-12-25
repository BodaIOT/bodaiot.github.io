'use strict';
// «Графики»: список формул. Строка — цветной кружок, формула, «ещё» и крестик; правится на месте тем же редактором.
//
//   const rows = Calc.ui.graphsRows({ edit(id), toggle(id), color(id, c), drop(id), tangent(id), area(id) })
//     rows.el                      список; последней стоит пустая строка: edit('new')
//     rows.draw(items, state)      state: { editing, field, full, info(id) }
//         editing, field           какую строку правят и элемент поля ввода: он переезжает из строки в строку
//         full                     новых строк больше нельзя
//         info(id) → { error, note, line, hasTangent, hasArea }     line — у строки есть график y = f(x)
//     rows.reveal(id), focus(id)   прокрутить строку на вид; выбрать её, как клавишей Tab
(function () {
  const { make, button, sign, put, hint } = Calc.ui.parts;
  const { render } = Calc.ui, { t } = Calc.i18n;
  const G = Calc.tools.graphs, F = Calc.editor.formula;
  const SIZE = 18.33;

  // Как формулу прочитает скринридер
  function speak(rows) {
    const { ast } = F.read(rows);
    return ast ? Calc.ui.answer.speak(ast) : rows[0].every((c) => typeof c === 'string') ? rows[0].map((c) => (c === ';' ? `${Calc.i18n.semi} ` : c)).join('') : t('app.unfinished');
  }

  function graphsRows(on) {
    const el = make('ul', 'graphs-rows'), known = new Map();
    el.setAttribute('aria-label', t('graphs.list'));
    let open = null, last = null;

    function create(id) {
      const isNew = id === 'new', r = { drawn: '' };
      r.dot = isNew ? make('span', 'graph-dot graph-dot-new', sign('plus', '')) : button('graph-dot', () => on.toggle(id), make('span', 'graph-circle'));
      r.formula = make('div', 'graph-formula');
      r.formula.tabIndex = 0;
      r.formula.setAttribute('role', 'button');
      r.formula.addEventListener('click', () => on.edit(id));
      r.formula.addEventListener('keydown', (e) => { if (e.target === r.formula && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); on.edit(id); } });
      r.note = make('p', 'graph-note');
      r.note.setAttribute('role', 'status');
      if (isNew) { r.el = make('li', 'graph graph-new', r.dot, r.formula, r.note); return r; }
      hint(r.dot, () => t(r.hidden ? 'graphs.show' : 'graphs.hide'));
      r.more = button('graph-button', () => { open = open === id ? null : id; draw(...last); }, sign('dots', ''));
      hint(r.more, () => t('graphs.more'));
      r.drop = button('graph-button', () => on.drop(id), sign('cross', ''));
      hint(r.drop, () => t('graphs.drop'));
      r.tangent = button('choice', () => on.tangent(id), t('graphs.tangentAdd'));
      r.area = button('choice', () => on.area(id), t('graphs.areaAdd'));
      r.colors = Array.from({ length: G.COLORS }, (_, c) => {
        const b = button('graph-swatch', () => on.color(id, c), make('span', 'graph-circle'));
        b.style.setProperty('--color', `var(--graph-${c + 1})`);
        b.setAttribute('aria-label', t('graphs.colors', { n: c + 1 }));
        return b;
      });
      const swatches = make('div', 'graph-swatches', ...r.colors);
      swatches.setAttribute('role', 'group');
      swatches.setAttribute('aria-label', t('graphs.color'));
      r.details = make('div', 'graph-details', swatches, make('div', 'graph-tools', r.tangent, r.area));
      r.el = make('li', 'graph', r.dot, r.formula, r.more, r.drop, r.note, r.details);
      return r;
    }

    function update(r, item, { editing, field, info }) {
      const id = item?.id ?? 'new', edited = editing === id, state = item ? info(id) : {};
      r.el.classList.toggle('edited', edited);
      if (edited) {
        if (field.parentElement !== r.formula) r.formula.replaceChildren(field);
        r.drawn = 'field';
      } else {
        const key = item ? JSON.stringify([item.rows, Calc.i18n.lang]) : 'new';
        if (r.drawn !== key) {
          r.formula.replaceChildren(item ? render.formula(item.rows, { mode: 'input', size: SIZE, label: '' }) : make('span', 'graph-add', t('graphs.add')));
          r.formula.setAttribute('aria-label', item ? speak(item.rows) : t('graphs.add'));
          r.drawn = key;
        }
      }
      r.note.hidden = !state.error && !state.note;
      r.note.classList.toggle('bad', !!state.error);
      put(r.note, state.error || state.note || '');
      if (!item) return;
      r.hidden = item.hidden;
      r.dot.refresh();
      r.el.classList.toggle('off', item.hidden);
      r.el.style.setProperty('--color', `var(--graph-${item.color + 1})`);
      r.details.hidden = open !== id;
      r.more.setAttribute('aria-expanded', String(open === id));
      r.colors.forEach((b, c) => b.setAttribute('aria-pressed', String(c === item.color)));
      r.tangent.hidden = r.area.hidden = !state.line;
      r.tangent.setAttribute('aria-pressed', String(!!state.hasTangent));
      r.area.setAttribute('aria-pressed', String(!!state.hasArea));
    }

    function draw(items, state) {
      last = [items, state];
      const list = [...items, ...(state.full ? [] : [null])], ids = new Set(list.map((i) => i?.id ?? 'new'));
      for (const [id, r] of known) if (!ids.has(id)) { r.el.remove(); known.delete(id); }
      list.forEach((item, i) => {
        const id = item?.id ?? 'new';
        if (!known.has(id)) known.set(id, create(id));
        const r = known.get(id);
        if (el.children[i] !== r.el) el.insertBefore(r.el, el.children[i] ?? null);
        update(r, item, state);
      });
    }
    return { el, draw, reveal(id) { known.get(id)?.el.scrollIntoView({ block: 'nearest' }); }, focus(id) { known.get(id)?.formula.focus({ preventScroll: true }); } };
  }

  Calc.ui.graphsRows = Object.assign(graphsRows, { speak, SIZE });
})();
