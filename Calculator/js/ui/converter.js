'use strict';
// Раздел «Конвертер»: выбор величины, два поля и значение сразу во всех единицах. Расчёт и единицы в js/tools/units.js.
// У каждой величины своё набранное и свои единицы; в хранилище лежат коды, а не названия.
(function () {
  const { t } = Calc.i18n;
  const { store } = Calc.ui;
  const { make, pair: fields, options, speaker } = Calc.ui.parts;
  const { units, pair } = Calc.tools;
  const { read, format, stored, shown, fraction, order, NBSP } = Calc.tools.number;
  const KEY = 'converter';

  const same = (a, exact, b) => t('pair.same', { a, sign: exact ? '=' : '≈', b });
  const show = (v) => format(v, { long: true });
  const measure = (q, id, text) => `${text}${/^[°′″]$/.test(units.sign(q, id)) ? '' : NBSP}${units.sign(q, id)}`;

  Calc.ui.screens.converter = ({ body, column, choose }) => {
    const saved = store.get(KEY), pairs = {};
    let kind = units.hasQuantity(saved?.kind) ? saved.kind : units.quantities[0].id;
    for (const { id, a, b } of units.quantities) pairs[id] = pair.clean(saved?.pairs?.[id], (unit) => units.has(id, unit), { a, b, text: '1' });
    for (const p of Object.values(pairs)) p.text = shown(p.text);

    function set(next) { pairs[kind] = next; store.set(KEY, { kind, pairs: Object.fromEntries(Object.entries(pairs).map(([id, p]) => [id, { ...p, text: stored(p.text) }])) }); draw(); }

    // ---- Величины ----
    const kinds = make('div', 'kinds', ...units.quantities.map(({ id }) => {
      const input = make('input', 'choice-input');
      Object.assign(input, { type: 'radio', name: 'converter-kind', value: id, checked: id === kind });
      input.addEventListener('change', () => { kind = id; build(); set(pairs[kind]); });
      return make('label', 'segment-label', input, make('span', 'segment', units.title(id)));
    }));
    kinds.setAttribute('role', 'radiogroup');
    kinds.setAttribute('aria-label', t('converter.kinds'));

    // ---- Поля и список ----
    const both = fields({ swap: t('converter.swap'), negate: t('converter.negate') }, {
      type: (side, text) => set(pair.type(pairs[kind], side, text)),
      swap: () => set(pair.swap(pairs[kind])),
      negate: () => set(pair.negate(pairs[kind])),
      pick: (side) => choose({ title: t('converter.pick', { kind: units.title(kind).toLowerCase() }), items: items(), current: pairs[kind][side], choose: (id) => set(pair.pick(pairs[kind], side, id)) }),
    });
    const list = options((id) => { const p = pairs[kind]; if (id !== pair.from(p)) set(pair.pick(p, pair.other(p.side), id)); });
    const quiet = make('p', 'quiet'), say = speaker(quiet);
    const items = () => units.quantities.find((q) => q.id === kind).units.map(({ id }) => ({ id, name: units.name(kind, id), note: units.note(kind, id), code: units.sign(kind, id) }));
    function build() { list.fill(items()); }

    function trouble(p, value) {
      if (value === undefined) return '';
      if (value === null) return t('pair.number');
      const why = units.check(kind, pair.from(p), value);
      return why === 'cold' ? t('converter.cold', { limit: measure(kind, pair.from(p), show(units.coldest(pair.from(p)))) }) : why ? t('converter.negative') : '';
    }
    // Строка под полями: чему равна одна единица; у температуры две точки шкалы
    function rule(from, to) {
      const line = (n) => { const v = units.convert(kind, from, to, fraction(n)), text = show(v); return same(measure(kind, from, show(fraction(n))), !order(read(text), v), measure(kind, to, text)); };
      return kind === 'temperature' ? `${line(0n)}${Calc.i18n.semi} ${line(100n)}` : line(1n);
    }
    function draw(silent) {
      const p = pairs[kind], from = pair.from(p), to = pair.to(p), value = read(p.text), bad = trouble(p, value);
      const good = value && !bad, result = good ? show(units.convert(kind, from, to, value)) : '';
      const part = (side) => {
        const id = p[side], name = units.name(kind, id), typed = side === p.side;
        return { title: name, code: units.sign(kind, id), text: typed ? p.text : result, computed: !typed, label: t(typed ? 'converter.value' : 'pair.result', { name }), unitLabel: t('converter.unit', { name }), bad: typed && !!bad };
      };
      both.draw({ a: part('a'), b: part('b'), note: bad || rule(from, to), bad, signed: units.isSigned(kind) });
      for (const { id } of units.quantities.find((q) => q.id === kind).units) list.value(id, good ? show(units.convert(kind, from, id, value)) : '—');
      list.mark(to, 'chosen');
      say(good ? same(measure(kind, from, p.text.trim()), true, measure(kind, to, result)) : bad, silent === true);
    }

    body.classList.add('split');
    column.append(
      make('div', 'pane pane-main', make('div', 'pane-inner', kinds, both.el)),
      make('div', 'pane pane-side', make('div', 'pane-inner', make('div', 'tool-head', make('h2', 'tool-title', t('converter.all'))), list.el)),
      quiet,
    );
    build();
    draw(true);
    return {};
  };
})();
