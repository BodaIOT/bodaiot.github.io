'use strict';
// «Графики»: всё, что под списком формул. Каждая часть — { el, draw(…) }, draw правит на месте и не сбивает фокус.
//
//   const { sliders, tangent, area, points } = Calc.ui.graphsCards;
//   sliders({ set(name, part, live), play(name) }).draw(names, values, playing)     part — { value } | { min } | { max } | { step }
//   tangent({ move(x), remove() }).draw(t)          t: null или { x, line, color }; line — ответ graphs.points.tangent
//   area({ move({ from } | { to }), other(id), remove() }).draw(a)     a: null или { from, to, other, others: [[id, подпись]], value, color }
//   points({ pick(point) }).draw({ groups, busy, note })               группы: { title, colors, points, notes: [строки], extra }
(function () {
  const { make, button, sign, put, hint } = Calc.ui.parts;
  const { render } = Calc.ui, { t } = Calc.i18n;
  const G = Calc.tools.graphs, F = Calc.editor.formula;

  // Поле с числом: применяется по Enter и при уходе, негодное возвращается к прежнему
  function number(title, apply) {
    const input = make('input', 'graph-number'), el = make('label', 'graph-field', make('span', '', title), input);
    Object.assign(input, { type: 'text', inputMode: 'text', autocomplete: 'off', maxLength: 24, enterKeyHint: 'done', spellcheck: false });
    let now = 0;
    const commit = () => { const v = G.value(input.value); if (v !== undefined && Math.abs(v) <= 1e9) { if (v !== now) apply(v); } input.value = G.text(now, 12); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commit(); input.select(); } });
    input.addEventListener('blur', commit);
    return { el, input, set(v) { now = v; const s = G.text(v, 12); if (document.activeElement !== input && input.value !== s) input.value = s; } };
  }
  const card = (title, remove) => {
    const drop = remove && button('graph-button', remove, sign('cross', ''));
    if (drop) hint(drop, () => t('graphs.remove'));
    const head = make('div', 'graph-card-head', make('h2', 'graph-card-title', title), ...(drop ? [drop] : []));
    return make('div', 'graph-card', head);
  };
  // Равно или примерно: показанное число совпадает с настоящим до последнего знака
  const about = (v, exact) => (exact && Number(v.toFixed(6)) === v ? '=' : '≈');

  function sliders(on) {
    const el = make('div', 'graph-sliders'), known = new Map();
    let open = null, last = [[], {}, new Set()];
    function create(name) {
      const r = {};
      r.range = make('input', 'graph-range');
      Object.assign(r.range, { type: 'range' });
      r.range.setAttribute('aria-label', t('graphs.slider', { name }));
      r.range.addEventListener('input', () => on.set(name, { value: Number(r.range.value) }, true));
      r.range.addEventListener('change', () => on.set(name, { value: Number(r.range.value) }, false));
      r.value = number('', (value) => on.set(name, { value }, false));
      r.value.input.setAttribute('aria-label', t('graphs.slider', { name }));
      r.value.el.firstChild.replaceWith(make('span', 'graph-letter', render.formula([name], { mode: 'input', size: 18, label: '' }), ' ='));
      r.play = button('graph-button', () => on.play(name), sign('play', ''));
      hint(r.play, () => t(r.playing ? 'graphs.pause' : 'graphs.play', { name }));
      r.more = button('graph-button', () => { open = open === name ? null : name; draw(...last); }, sign('dots', ''));
      hint(r.more, () => t('graphs.settings', { name }));
      r.parts = Object.fromEntries(['min', 'max', 'step'].map((k) => [k, number(t(`graphs.${k}`), (v) => on.set(name, { [k]: v }, false))]));
      r.details = make('div', 'graph-limits', ...Object.values(r.parts).map((p) => p.el));
      r.el = make('div', 'graph-slider', r.value.el, r.range, r.play, r.more, r.details);
      return r;
    }
    function draw(names, values, playing) {
      last = [names, values, playing];
      for (const [name, r] of known) if (!names.includes(name)) { r.el.remove(); known.delete(name); }
      names.forEach((name, i) => {
        if (!known.has(name)) known.set(name, create(name));
        const r = known.get(name), s = values[name];
        if (el.children[i] !== r.el) el.insertBefore(r.el, el.children[i] ?? null);
        for (const k of ['min', 'max', 'step']) { const v = String(s[k]); if (r.range[k] !== v) r.range[k] = v; r.parts[k].set(s[k]); }
        if (Number(r.range.value) !== s.value) r.range.value = String(s.value);
        r.range.setAttribute('aria-valuetext', G.text(s.value));
        r.value.set(s.value);
        const plays = playing.has(name);
        if (r.playing !== plays) { r.playing = plays; r.play.replaceChildren(sign(plays ? 'pause' : 'play', '')); r.play.refresh(); }
        r.details.hidden = open !== name;
        r.more.setAttribute('aria-expanded', String(open === name));
      });
      el.hidden = !names.length;
    }
    return { el, draw };
  }

  function tangent(on) {
    const el = card(t('graphs.tangent'), on.remove), at = number(t('graphs.tangentAt'), on.move), line = make('p', 'graph-result'), slope = make('p', 'graph-soft');
    el.append(make('div', 'graph-fields', at.el), line, slope);
    return {
      el,
      draw(v) {
        el.hidden = !v;
        if (!v) return;
        el.style.setProperty('--color', v.color);
        at.set(v.x);
        const l = v.line;
        slope.hidden = !l;
        if (!l) { line.textContent = t('graphs.noTangent'); return; }
        const k = G.text(l.slope), c = G.text(Math.abs(l.shift)), same = l.exact && about(l.slope, true) === '=' && about(l.shift, true) === '=';
        const kx = k === '0' ? '' : `${k === '1' ? '' : k === '−1' ? '−' : k}x`;
        line.textContent = `y ${same ? '=' : '≈'} ${kx ? kx + (c === '0' ? '' : ` ${l.shift < 0 ? '−' : '+'} ${c}`) : `${l.shift < 0 && c !== '0' ? '−' : ''}${c}`}`;
        slope.textContent = `${t('graphs.slope')} ${about(l.slope, l.exact)} ${k}`;
      },
    };
  }

  function area(on) {
    const el = card(t('graphs.area'), on.remove), from = number(t('graphs.from'), (v) => on.move({ from: v })), to = number(t('graphs.to'), (v) => on.move({ to: v }));
    const other = make('select', 'graph-select'), line = make('p', 'graph-result'), signed = make('p', 'graph-soft');
    other.addEventListener('change', () => on.other(Number(other.value) || null));
    el.append(make('label', 'graph-field graph-wide', make('span', '', t('graphs.areaWith')), other), make('div', 'graph-fields', from.el, to.el), line, signed);
    let options = '';
    return {
      el,
      draw(a) {
        el.hidden = !a;
        if (!a) return;
        el.style.setProperty('--color', a.color);
        const key = JSON.stringify(a.others);
        if (options !== key) {
          options = key;
          other.replaceChildren(...[[0, t('graphs.axis')], ...a.others].map(([id, text]) => new Option(text, id)));
        }
        other.value = String(a.other ?? 0);
        from.set(a.from);
        to.set(a.to);
        const v = a.value;
        line.textContent = v ? `S ≈ ${G.text(v.size)}` : t('graphs.noArea');
        signed.hidden = !v || Math.abs(v.size - v.signed) <= 1e-9 * v.size;
        if (!signed.hidden) signed.textContent = `${t('graphs.signed')} ≈ ${G.text(Math.abs(v.signed) < 1e-9 * v.size ? 0 : v.signed)}`;
      },
    };
  }

  const FIRST = 12;
  const pair = (p) => `(${G.text(p.x)}${Calc.i18n.semi} ${G.text(p.y)})`;
  // Ответ решателя — тем же видом, что в калькуляторе; рядом десятичные
  function wording(p) {
    if (!p.exactX || !p.exactY) return [make('span', 'graph-value', `${p.exact && short(p) ? '' : '≈ '}${pair(p)}`)];
    const row = (a) => F.fromAst(a, { answer: true })[0], speak = Calc.ui.answer.speak;
    const whole = render.formula(['(', ...row(p.exactX), ';', ...row(p.exactY), ')'], { mode: 'alt', size: 17, label: `(${speak(p.exactX)}${Calc.i18n.semi} ${speak(p.exactY)})` });
    const plain = [p.exactX, p.exactY].every((a) => a.t === 'num' || (a.t === 'neg' && a.x.t === 'num')) && short(p);
    return [make('span', 'graph-exact', whole), ...(plain ? [] : [make('span', 'graph-value graph-soft', `≈ ${pair(p)}`)])];
  }
  const short = (p) => [p.x, p.y].every((v) => Number(v.toFixed(6)) === v && Math.abs(v) < 1e5);

  function points(on) {
    const list = make('div', 'graph-groups'), note = make('p', 'graph-soft graph-status');
    note.setAttribute('role', 'status');
    const el = make('div', 'graph-points', list, note), whole = new Set();
    let before = '';
    function item(p, kind) {
      const b = button('graph-point', () => on.pick(p), ...wording(p), ...(p.type ? [make('span', 'graph-kind', t(`graphs.${p.type}0`))] : []));
      return make('li', kind, b);
    }
    function group(g) {
      const dots = g.colors.map((c) => { const s = make('span', 'graph-circle'); s.style.setProperty('--color', c); return s; });
      const cut = !whole.has(g.key) && g.points.length > FIRST + 3, seen = cut ? g.points.slice(0, FIRST) : g.points;
      return make('section', 'graph-group',
        make('h2', 'graph-card-title', ...dots, g.title), ...g.notes.map((s) => make('p', 'graph-soft', s)),
        make('ul', 'graph-list', ...seen.map((p) => item(p, ''))),
        ...(cut ? [button('head-button', () => { whole.add(g.key); before = ''; draw(last); }, t('graphs.rest', { n: g.points.length - FIRST }))] : []),
        ...(g.extra.length ? [make('p', 'graph-soft', t('graphs.outside')), make('ul', 'graph-list graph-outside', ...g.extra.map((p) => item(p, '')))] : []));
    }
    let last = null;
    function draw(state) {
      last = state;
      const print = Calc.core.print, brief = (p) => [p.x, p.y, p.type, p.exactX && print(p.exactX), p.exactY && print(p.exactY)];
      const key = JSON.stringify([state.groups.map((g) => [g.key, g.title, g.colors, g.notes, g.points.map(brief), g.extra.map(brief)]), Calc.i18n.lang]);
      if (key !== before) {
        before = key;
        const focused = [...list.querySelectorAll('button')].indexOf(document.activeElement);
        list.replaceChildren(...state.groups.map(group));
        if (focused >= 0) list.querySelectorAll('button')[focused]?.focus({ preventScroll: true });
      }
      list.classList.toggle('stale', state.busy);
      put(note, state.note);
      note.hidden = !state.note;
    }
    return { el, draw };
  }

  Calc.ui.graphsCards = { sliders, tangent, area, points, pair };
})();
