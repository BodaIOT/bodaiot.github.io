'use strict';
// Раздел «Графики»: слева список формул, справа поле, снизу клавиатура, пока правят строку. На вертикальном экране поле сверху.
//
//   Calc.ui.graphs.add(список строк)     из калькулятора: добавить формулы; одинаковые не повторяются
//
// Состояние (формулы, цвета, ползунки, место поля) одно на страницу и лежит в хранилище под ключом graphs: tools/graphs.js, clean.
// Кадр: sync() подставляет ползунки → paint() рисует. Пока поле двигают, линии считаются грубее, через SETTLE — точно,
// и тогда же ищутся точки (graphs-search.js). Устаревших точек на поле не бывает: если их не успеть найти за кадр, их убирают.
(function () {
  const { make, button, sign, hint } = Calc.ui.parts;
  const { render, prefs, store, physical } = Calc.ui, { t } = Calc.i18n;
  const G = Calc.tools.graphs, P = G.points;
  const SETTLE = 140, SAVE = 300, UNDO = 12000, SWEEP = 6000, CALM = 700, LETTERS = 12; // мс; последнее — букв в одной формуле
  const NEAR = { point: 14, line: 30, tap: 24 }; // px
  const FINE = { step: 1.5, cell: 2.5 }, ROUGH = { step: 3, cell: 5 };

  let S = null, mounted = null, wantFit = false, saving = 0;
  const data = () => (S ??= G.clean(store.get('graphs')));
  const save = () => { clearTimeout(saving); saving = setTimeout(saveNow, SAVE); };
  function saveNow() { clearTimeout(saving); if (S) store.set('graphs', { ...S, items: S.items.filter((i) => i.rows[0].length) }); }
  window.addEventListener('pagehide', saveNow);
  let last = 0; // номера не повторяются и после «Очистить всё»: по ним «Вернуть» отличает новое от удалённого
  const nextId = () => (last = Math.max(last, ...S.items.map((i) => i.id)) + 1);
  const newItem = (rows) => ({ id: nextId(), rows, color: G.freeColor(S.items), hidden: false });

  function section({ body, column, signal, runner }) {
    data();
    column.remove();
    body.classList.add('graphs');
    let board = null, visible = false, editing = null, frame = 0, settle = 0, quick = false, message = 0;
    let lines = [], groups = [], notes = new Map(), selected = null, pinned = null, hover = null;
    const read = new Map(), fixed = new Map(), shapes = new Map(), playing = new Map();
    const itemOf = (id) => S.items.find((i) => i.id === id);

    // ---- Разметка ----
    const place = make('div', 'graphs-field'), tag = make('div', 'graph-tag'), toast = make('p', 'graph-toast');
    place.tabIndex = 0;
    place.setAttribute('role', 'application');
    place.setAttribute('aria-label', t('graphs.field'));
    toast.setAttribute('role', 'status');
    tag.hidden = toast.hidden = true;
    const tool = (icon, word, act) => { const b = button('graph-button', act, sign(icon, '')); hint(b, () => t(word)); return b; };
    const square = button('graph-button graph-square', () => { const s = Math.sqrt(S.view.sx * S.view.sy); look({ ...S.view, sx: s, sy: s }); }, '1:1');
    hint(square, () => t('graphs.square'));
    const bar = make('div', 'graph-bar', square, tool('image', 'graphs.image', picture), tool('fit', 'graphs.fit', () => fitAll(true)), tool('home', 'graphs.home', () => look(home())),
      tool('minus', 'graphs.farther', () => zoomBy(1 / 1.5)), tool('plus', 'graphs.closer', () => zoomBy(1.5)));
    place.append(tag, toast, bar);

    const rows = Calc.ui.graphsRows({
      edit,
      toggle(id) { const i = itemOf(id); i.hidden = !i.hidden; changed(); },
      color(id, c) { itemOf(id).color = c; changed(); },
      drop(id) { remember(t('graphs.dropped')); if (editing === id) finish(); last = Math.max(last, id); S.items = S.items.filter((i) => i.id !== id); changed(); },
      tangent(id) { S.tangent = S.tangent?.id === id ? null : { id, x: startAt(id) }; changed(); },
      area(id) { const w = 90 / S.view.sx, x = startAt(id);
        if (S.area?.id === id) S.area = null;
        else { const [from, to] = P.span(ready(id).model, x, w, (v) => snap(v, S.view.sx)); S.area = { id, other: null, from, to }; }
        changed();
      },
    });
    const cards = Calc.ui.graphsCards;
    const sliders = cards.sliders({
      set(name, part, live) { playing.delete(name); S.sliders[name] = G.limit({ ...S.sliders[name], ...part }); if (live) moved(); else changed(); },
      play(name) { if (playing.has(name)) playing.delete(name); else { playing.set(name, { at: S.sliders[name].value, way: 1, wait: 0 }); run(); } changed(); },
    });
    const tangent = cards.tangent({ move(x) { S.tangent.x = x; changed(); }, remove() { S.tangent = null; changed(); } });
    const area = cards.area({ move(part) { Object.assign(S.area, part); changed(); }, other(id) { S.area.other = id; changed(); }, remove() { S.area = null; changed(); } });
    const points = cards.points({ pick });
    const title = make('h2', 'tool-title', t('graphs.list'));
    const clear = button('head-button', () => { remember(t('graphs.cleared')); finish(); last = Math.max(last, ...S.items.map((i) => i.id)); S = G.start(); playing.clear(); changed(); look(home()); }, t('graphs.clear'));
    const point = button('head-button', () => { edit('new'); if (editing !== 'new') return; ed.insert(['(', ';', ')']); ed.setCursor([0], 1); typed(); }, t('graphs.point'));
    const undoText = make('p', ''), undo = make('div', 'graph-undo', undoText, button('choice', () => { S = G.restore(before, S); before = null; undo.hidden = true; finish(); changed(); }, t('graphs.undo')));
    undo.hidden = true;
    undo.setAttribute('role', 'status');
    const samples = make('div', 'graph-samples', make('p', 'graph-soft', t('graphs.examples')));
    const limit = make('p', 'graph-soft graph-limit', t('graphs.full', { n: G.MOST }));
    const side = make('div', 'graphs-side', make('div', 'tool-head', title, point, clear), undo, rows.el, limit, samples, sliders.el, tangent.el, area.el, points.el);
    const keys = make('div', 'keyboard graphs-keyboard');
    keys.hidden = true;
    body.append(place, side, keys);

    let before = null, undoTimer = 0;
    function remember(text) {
      before = structuredClone({ ...S, items: S.items.filter((i) => i.rows[0].length) });
      undoText.textContent = text;
      undo.hidden = !before.items.length;
      clearTimeout(undoTimer);
      undoTimer = setTimeout(() => { undo.hidden = true; before = null; }, UNDO);
    }

    // ---- Правка строки ----
    const ed = Calc.editor.create(), field = make('div', 'graph-edit');
    let input = null;
    render.ready.then(() => {
      if (signal.aborted) return;
      input = render.input(field, ed, { placeholder: () => t('graphs.placeholder'), size: Calc.ui.graphsRows.SIZE });
      for (const text of [['y', '=', 'x', { t: 'pow', n: ['2'] }], ['x', { t: 'pow', n: ['2'] }, '+', 'y', { t: 'pow', n: ['2'] }, '=', '4'], ['y', '=', 'a', { t: 'fn', name: 'sin', x: ['x'] }], ['y', '<', 'x', '+', '1']]) {
        samples.append(button('graph-sample', () => { S.items.push(newItem([structuredClone(text)])); changed(); }, render.formula(text, { mode: 'input', size: 17, label: Calc.ui.graphsRows.speak([text]) })));
      }
      draw();
    });
    const kb = Calc.ui.keyboard(keys, {
      host: document.getElementById('app'), run: command, keys: Calc.ui.graphsKeys, prefix: 'graphs-', signal,
      action(name) {
        if (name === 'angle') prefs.set({ angle: prefs.value.angle === 'rad' ? 'deg' : 'rad' });
        if (name === 'clear') { ed.run('clear'); typed(); }
        if (name === 'done') finish();
        if (name === 'enter') next();
      },
    });
    kb.setAngle(prefs.value.angle);

    function edit(id) {
      if (editing === id || (id === 'new' && S.items.length >= G.MOST)) return;
      drop();
      editing = selected = id;
      if (rows.el.contains(document.activeElement)) document.activeElement.blur(); // рамка выбора не остаётся на прежней строке
      ed.load(id === 'new' ? [[]] : itemOf(id).rows);
      keys.hidden = false;
      changed();
      requestAnimationFrame(() => { if (editing !== null) rows.reveal(editing); });
    }
    // Пустая строка не остаётся
    function drop() {
      if (editing !== null && editing !== 'new' && !itemOf(editing)?.rows[0].length) S.items = S.items.filter((i) => i.id !== editing);
      editing = null;
    }
    function finish() {
      if (editing === null) return;
      drop();
      kb.release();
      keys.hidden = true;
      changed();
    }
    const order = () => [...S.items.map((i) => i.id), ...(S.items.length < G.MOST ? ['new'] : [])];
    function next(step = 1) {
      const list = order(), to = list[list.indexOf(editing) + step];
      if (to !== undefined) edit(to); else if (step > 0) finish();
    }
    function typed() {
      const text = [structuredClone(ed.rows[0])];
      if (editing === 'new') {
        if (ed.isEmpty) { input?.draw(); return; }
        const item = newItem(text);
        S.items.push(item);
        editing = selected = item.id;
      } else {
        const item = itemOf(editing);
        if (JSON.stringify(item.rows) === JSON.stringify(text)) { input?.draw(); return; } // двигали курсор
        item.rows = text;
        item.hidden = false;
      }
      changed();
    }
    function command(name) {
      if (editing === null) return;
      if (name === ';') ed.insert([';']);
      else if (name === 'up' || name === 'down') {
        const was = JSON.stringify(ed.cursor);
        ed.run(name);
        if (was === JSON.stringify(ed.cursor)) { next(name === 'up' ? -1 : 1); return; }
      } else ed.run(name);
      typed();
    }
    document.addEventListener('keydown', (e) => {
      if (!visible || e.defaultPrevented || e.target.closest?.('input, select, textarea, .sheet')) return;
      const what = physical(e), press = e.key === 'Enter' || e.key === ' ';
      const { menu, menuOwner } = kb;
      if (menu) {
        const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
        if (step || press || what?.escape) { e.preventDefault(); if (step) menu.step(step); else if (press) menu.choose(); else menu.close(); return; }
        if (what) { menu.close(); menuOwner?.blur(); }
      }
      if (e.target === place && onField(e)) { e.preventDefault(); return; }
      if (press && e.target.closest?.('button, a, [role="button"]') && !field.contains(e.target) && !e.target.contains?.(field)) return;
      if (what?.escape) { if (editing !== null) { const id = editing; e.preventDefault(); finish(); rows.focus(id); } return; }
      if (!what) return;
      if (editing === null) { if (!what.type) return; edit('new'); if (editing === null) return; } // печатать можно сразу, как в калькуляторе
      e.preventDefault();
      if (what.run === 'enter') return void next();
      if (what.run) command(what.run);
      else if (what.type === ';' || (what.type === ',' && Calc.i18n.semi === ',')) command(';');
      else { ed.type(what.type); typed(); }
    }, { signal });
    function onField(e) {
      const step = 40, by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (e.ctrlKey || e.metaKey || e.altKey || !S.view) return false;
      if (by) look({ ...S.view, x: S.view.x + (by[0] * step) / S.view.sx, y: S.view.y + (by[1] * step) / S.view.sy });
      else if (e.key === '+' || e.key === '=') zoomBy(1.25); else if (e.key === '-' || e.key === '−') zoomBy(0.8);
      else if (e.key === 'Home') look(home()); else return false;
      return true;
    }

    // ---- Модели ----
    const cached = (map, key, fn) => { if (!map.has(key)) { if (map.size > 200) map.clear(); map.set(key, fn()); } return map.get(key); };
    function sync() {
      const { angle } = prefs.value, values = () => Object.fromEntries(Object.entries(S.sliders).map(([k, s]) => [k, s.value]));
      lines = S.items.map((item) => {
        const key = `${angle} ${JSON.stringify(item.rows)}`, base = cached(read, key, () => { const m = G.read(item.rows, angle); return m.letters?.length > LETTERS ? { state: 'error', error: 'letters' } : m; });
        for (const k of base.letters ?? []) S.sliders[k] ??= G.slider();
        return { id: item.id, item, base, key, color: `var(--graph-${item.color + 1})`, shown: base.state === 'ok' && !item.hidden };
      });
      const now = values();
      for (const l of lines) {
        if (l.base.state !== 'ok') continue;
        const { model, curve } = cached(fixed, `${l.key} ${l.base.letters.map((k) => now[k])}`, () => {
          const m = G.fix(l.base, now), c = G.curve.compile(m);
          return { model: m, curve: m.kind === 'xs' || m.kind === 'ys' ? Object.assign(c, P.places(m)) : c };
        });
        Object.assign(l, { model, curve });
      }
      const used = names(), all = Object.keys(S.sliders);
      if (all.length > 30) for (const k of all) if (!used.includes(k)) delete S.sliders[k];
      if (S.tangent && !explicit(S.tangent.id)) S.tangent = null;
      if (S.area && !explicit(S.area.id)) S.area = null;
      if (S.area?.other && !explicit(S.area.other)) S.area.other = null;
      return now;
    }
    const names = () => [...new Set(lines.flatMap((l) => l.base.letters ?? []))].sort();
    const lineOf = (id) => lines.find((l) => l.id === id);
    // Пока формулу правят, касательная и площадь её ждут
    const explicit = (id) => { const l = lineOf(id); return !!l && (l.base.state !== 'ok' ? editing === id : l.model.kind === 'fx' && !l.model.region); };
    const ready = (id) => { const l = lineOf(id); return l?.base.state === 'ok' && l.model.kind === 'fx' ? l : null; };

    // ---- Место поля ----
    const size = () => board?.size() ?? { w: 300, h: 300 };
    const home = () => { const { w, h } = size(); return G.home(w, h); };
    const snap = (v, scale) => { const by = G.step(scale).minor, near = Math.round(v / by) * by; return Math.abs(near - v) * scale < 5 ? Number(near.toPrecision(12)) || 0 : Number(v.toFixed(Math.max(0, Math.min(12, Math.ceil(Math.log10(scale)))))) || 0; };
    function look(view) { S.view = G.limitView(view); pinned = null; moved(); }
    function zoomBy(k) { const { w, h } = size(); look(G.zoom(S.view, k, { x: w / 2, y: h / 2 }, w, h)); }
    function fitAll(say) {
      sync();
      const box = P.extent(lines.filter((l) => l.shown).map((l) => l.model)), { w, h } = size();
      if (box) look(G.fit(box, w, h)); else { look(home()); if (say) tell(t('graphs.noFit')); }
    }
    function startAt(id) { // середина поля, а если там функции нет — ближайшее место, где есть
      const f = ready(id)?.curve.f, { x, sx } = S.view;
      for (let i = 0; f && i < 60; i++) { const v = snap(x + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * 12) / sx, sx); if (P.tangent(ready(id).model, v)) return v; }
      return snap(x, sx);
    }
    function tell(text) { toast.textContent = text; toast.hidden = false; clearTimeout(message); message = setTimeout(() => { toast.hidden = true; }, 4000); }
    async function picture() {
      if (!board) return;
      if (frame || quick) { cancelAnimationFrame(frame); quick = false; drawFrame(); } // на картинке то, что есть сейчас, и точно
      try {
        const url = URL.createObjectURL(await board.picture()), a = make('a', '');
        Object.assign(a, { href: url, download: `${t('graphs.file')}.png` });
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      } catch (e) { console.error(e); }
    }

    // ---- Кадр ----
    const search = Calc.ui.graphsSearch({ runner, found(list, job) { if (job.sign !== signature()) return; groups = list; fresh = job.sign; drawPoints(); drawList(false); } });
    let fresh = '';
    const signature = () => JSON.stringify([S.view, size(), lines.filter((l) => l.shown).map((l) => [l.id, l.key, l.item.color, l.base.letters.map((k) => S.sliders[k].value)])]);
    const shape = (l, box) => { // линия и заливка просят одно и то же, поэтому помним последнее
      const { w, h } = size(), key = `${JSON.stringify(box)} ${w} ${h} ${quick}`, old = shapes.get(l.id);
      if (old?.curve === l.curve && old.key === key) return old.value;
      const value = G.curve.draw(l.curve, box, w, h, quick ? ROUGH : FINE);
      shapes.set(l.id, { curve: l.curve, key, value });
      return value;
    };
    const paint = (v) => board.color(v.slice(4, -1));
    function layers() {
      const out = [];
      for (const l of lines) if (l.shown && l.model.region) out.push({ id: `fill${l.id}`, color: paint(l.color), width: 0, fill: 0.16, data: (box) => shape(l, box).fill });
      const a = S.area && ready(S.area.id);
      if (a) out.push({ id: 'area', color: paint(a.color), width: 1, fill: 0.28, data: (box) => region(a, box) });
      for (const l of lines) if (l.shown && l.model.kind !== 'point') out.push({ id: `line${l.id}`, color: paint(l.color), width: l.id === selected ? 3.2 : 2.4, dash: !!l.model.region?.strict, data: (box) => shape(l, box).lines });
      const line = S.tangent && ready(S.tangent.id) && P.tangent(ready(S.tangent.id).model, S.tangent.x);
      if (line) out.push({ id: 'tangent', color: board.color('--text'), width: 1.6, data: (b) => [[[b.x0, line.y + line.slope * (b.x0 - line.x)], [b.x1, line.y + line.slope * (b.x1 - line.x)]]] });
      return out;
    }
    function region(l, box) {
      const from = Math.max(Math.min(S.area.from, S.area.to), box.x0), to = Math.min(Math.max(S.area.from, S.area.to), box.x1), other = S.area.other && ready(S.area.other);
      if (!(to > from) || !areaValue()) return [];
      const edge = (f) => { const { t: x, v } = G.curve.trace(f, from, to, { step: 2 / S.view.sx, lo: box.y0, hi: box.y1, scale: S.view.sy }); return x.map((q, i) => [q, v[i]]).filter((p) => !Number.isNaN(p[1])); };
      return [[...edge(l.curve.f), ...(other ? edge(other.curve.f) : [[from, 0], [to, 0]]).reverse()]];
    }
    let areaMemo = {};
    function areaValue() {
      const a = ready(S.area.id), b = S.area.other ? ready(S.area.other) : null, { from, to } = S.area;
      if (!a) return null;
      if (areaMemo.a !== a.model || areaMemo.b !== b?.model || areaMemo.from !== from || areaMemo.to !== to) areaMemo = { a: a.model, b: b?.model, from, to, value: P.area(a.model, b?.model ?? null, from, to) };
      return areaMemo.value;
    }
    function spots() {
      const out = [], put = (id, x, y, color, more) => { if (Number.isFinite(x) && Number.isFinite(y)) out.push({ id, x, y, color, ...more }); };
      if (fresh === signature()) {
        const seen = new Set();
        for (const g of groups) for (const p of g.points) {
          const key = `${Math.round(p.x * S.view.sx)} ${Math.round(p.y * S.view.sy)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          put(`s${out.length}`, p.x, p.y, board.color(g.kind === 'cross' ? '--text' : '--text-muted'), { size: g.kind === 'cross' ? 3.5 : 2.5, hollow: g.kind !== 'cross' });
        }
      }
      for (const l of lines) for (const [i, d] of (l.shown ? notes.get(l.id)?.dots ?? [] : []).entries()) put(`d${l.id}-${i}`, ...d, paint(l.color), { size: 3 });
      for (const l of lines) if (l.shown && l.model.kind === 'point') put(`p${l.id}${l.model.free ? '' : 'x'}`, ...l.curve.at, paint(l.color), { size: 5, drag: l.model.free });
      const f = S.tangent && ready(S.tangent.id), g = S.area && ready(S.area.id);
      if (f) put('tangent', S.tangent.x, f.curve.f(S.tangent.x), paint(f.color), { size: 5, drag: true });
      if (g) for (const k of ['from', 'to']) put(k, S.area[k], g.curve.f(S.area[k]) ?? 0, paint(g.color), { size: 5, drag: true });
      if (pinned) put('pinned', pinned.x, pinned.y, board.color('--accent-ui-solid'), { size: 6, hollow: true });
      if (hover?.dot) put('hover', hover.x, hover.y, paint(hover.color), { size: 3.5 });
      return out;
    }
    function drawPoints() { if (board && visible) { board.points(spots()); drawTag(); } }

    function drawFrame() {
      frame = 0;
      if (!board || !visible || !place.clientWidth) return;
      if (!S.view) S.view = home();
      if (wantFit) { wantFit = false; fitAll(false); }
      const values = sync(), job = { lines: lines.filter((l) => l.shown && l.model.kind !== 'point' && !l.model.region).map((l) => ({ id: l.id, color: l.color, base: l.base, model: l.model })), angle: prefs.value.angle, values };
      const { w, h } = size();
      Object.assign(job, { box: G.box(S.view, w, h), size: Math.min(1 / S.view.sx, 1 / S.view.sy) });
      const now = job.sign = signature();
      if (fresh !== now) {
        const list = quick ? search.now(job) : null;
        if (list) { groups = list; fresh = now; }
      }
      if (!quick) for (const l of lines) if (l.shown && l.model.kind !== 'point') look0(l, job.box);
      board.lines(layers());
      board.points(spots());
      board.show(S.view);
      drawTag();
      drawCards();
      drawList(fresh !== now);
      square.hidden = G.square(S.view);
      clearTimeout(settle);
      if (quick) settle = setTimeout(() => { quick = false; drawFrame(); }, SETTLE);
      else { rows.draw(S.items, rowState()); search.start(job); }
    }
    // Линии не видно: отдельная точка или её здесь нет
    function look0(l, box) {
      const s = shape(l, box), nothing = !s.lines.length && !s.fill.length;
      const dots = nothing && l.model.kind === 'curve' && !l.model.region ? G.curve.dots(l.curve.zero, box).filter(([x, y]) => P.holds(l.model, x, y, 1 / S.view.sx)) : [];
      notes.set(l.id, { dots, nothing: nothing && !dots.length });
    }
    function moved() { search.stop(); quick = true; frame ||= requestAnimationFrame(drawFrame); save(); }

    function rowState() {
      return { editing, field, full: S.items.length >= G.MOST, info(id) {
        const l = lineOf(id), { base } = l;
        return {
          error: base.state === 'error' ? t(`graphs.errors.${base.error}`) : '', note: l.shown && notes.get(id)?.nothing ? t('graphs.nothing') : '',
          line: base.state === 'ok' && l.model.kind === 'fx' && !l.model.region, hasTangent: S.tangent?.id === id, hasArea: S.area?.id === id,
        };
      } };
    }
    function draw() { // всё, кроме поля
      sync();
      for (const id of [...notes.keys()]) if (!itemOf(id)) { notes.delete(id); shapes.delete(id); }
      rows.draw(S.items, rowState());
      if (editing !== null) input?.draw();
      clear.hidden = samples.hidden = false;
      clear.hidden = !S.items.length;
      samples.hidden = !!S.items.length || editing !== null;
      point.hidden = S.items.length >= G.MOST;
      limit.hidden = S.items.length < G.MOST;
      drawCards();
    }
    function drawCards() {
      sliders.draw(names(), S.sliders, playing);
      const f = S.tangent && ready(S.tangent.id), a = S.area && ready(S.area.id);
      tangent.draw(f ? { x: S.tangent.x, line: P.tangent(f.model, S.tangent.x), color: f.color } : null);
      area.draw(a ? { ...S.area, value: areaValue(), color: a.color, others: lines.filter((l) => l.id !== a.id && ready(l.id) && !l.model.region).map((l) => [l.id, Calc.ui.graphsRows.speak(l.item.rows)]) } : null);
    }
    function drawList(busy) {
      const many = lines.filter((l) => l.shown && l.model.kind !== 'point' && !l.model.region).length > 1, crosses = groups.some((g) => g.kind === 'cross');
      points.draw({ groups: lines.some((l) => l.shown) ? groups : [], busy, note: busy || !many || crosses ? '' : t('graphs.none') });
    }
    function changed() { draw(); moved(); }

    // ---- Подпись у точки ----
    function drawTag() {
      const p = pinned ?? hover, { w, h } = size();
      tag.hidden = !p;
      if (!p) return;
      const { x0, y1 } = G.box(S.view, w, h), px = (p.x - x0) * S.view.sx, py = (y1 - p.y) * S.view.sy;
      if (px < 0 || py < 0 || px > w || py > h) { tag.hidden = true; return; }
      tag.textContent = cards.pair(p);
      tag.style.left = `${Math.round(Math.max(4, Math.min(w - tag.offsetWidth - 4, px + 10)))}px`;
      tag.style.top = `${Math.round(py > 44 ? py - 36 : py + 12)}px`;
    }
    // Что под указателем: особая точка, иначе ближайшая линия, иначе выбранная
    function under(p, reach) {
      const px = (q) => Math.hypot((q.x - p.x) * S.view.sx, (q.y - p.y) * S.view.sy);
      const point = fresh === signature() ? groups.flatMap((g) => g.points).map((q) => [px(q), q]).sort((a, b) => a[0] - b[0])[0] : null;
      if (point && point[0] <= reach) return { x: point[1].x, y: point[1].y };
      let best = null;
      for (const l of lines) {
        if (!l.shown) continue;
        const turn = l.model.kind === 'gy';
        if (!turn && l.model.kind !== 'fx') continue;
        const v = turn ? l.curve.g(p.y) : l.curve.f(p.x);
        if (v === undefined || !Number.isFinite(v)) continue;
        const q = turn ? { x: v, y: p.y } : { x: p.x, y: v }, far = px(q);
        if (far <= NEAR.line ? !best || best.far > NEAR.line || far < best.far : l.id === selected && !best) best = { ...q, far, id: l.id, color: l.color, dot: true };
      }
      return best;
    }
    let down = null;
    place.addEventListener('pointerdown', (e) => { if (e.target.closest('.graph-bar')) return; down = { x: e.clientX, y: e.clientY }; hover = null; toast.hidden = true; });
    place.addEventListener('pointermove', (e) => {
      if (!board || e.pointerType !== 'mouse' || e.buttons || !S.view) return;
      hover = e.target.closest('.graph-bar') || pinned ? null : under(board.at(e), NEAR.point);
      drawPoints();
    });
    place.addEventListener('pointerleave', () => { if (hover) { hover = null; drawPoints(); } });
    place.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || !board || !S.view) { down = null; return; }
      down = null;
      const hit = board.dragging ? null : under(board.at(e), NEAR.tap);
      pinned = hit && (!hit.dot || hit.far <= NEAR.line) ? hit : null;
      if (pinned?.id) selected = pinned.id;
      if (editing !== null) finish(); else moved();
    });
    function pick(p) {
      pinned = { x: p.x, y: p.y };
      const { w, h } = size(), b = G.box(S.view, w, h);
      if (p.x < b.x0 || p.x > b.x1 || p.y < b.y0 || p.y > b.y1) S.view = G.limitView({ ...S.view, x: p.x, y: p.y });
      moved();
    }

    // ---- Плавное изменение буквы ----
    let ticking = 0, time = 0;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    function run() { if (!ticking && playing.size) { time = 0; ticking = requestAnimationFrame(tick); } }
    function tick(now) {
      ticking = 0;
      if (!visible || !playing.size) return;
      const dt = time ? Math.min(100, now - time) : 0;
      time = now;
      let any = false;
      for (const [name, p] of playing) {
        const s = S.sliders[name];
        if (!s || !names().includes(name)) { playing.delete(name); continue; }
        p.wait += dt;
        if (calm.matches && p.wait < CALM) continue; // без плавного движения: по шагу, не чаще
        p.at += calm.matches ? p.way * s.step : (p.way * (s.max - s.min) * dt) / SWEEP;
        p.wait = 0;
        if (p.at >= s.max) { p.at = s.max; p.way = -1; }
        if (p.at <= s.min) { p.at = s.min; p.way = 1; }
        const { value } = G.limit({ ...s, value: p.at });
        if (value !== s.value) { s.value = value; any = true; }
      }
      if (any) moved();
      ticking = requestAnimationFrame(tick);
    }

    // ---- Поле ----
    const onBoard = {
      moved(view) { S.view = view; pinned = hover = null; moved(); },
      dragged(id, x, y) {
        const { sx, sy } = S.view;
        pinned = hover = null;
        if (id === 'tangent') { const v = snap(x, sx); S.tangent.x = v; } else if (id === 'from' || id === 'to') S.area[id] = snap(x, sx);
        else {
          const item = itemOf(Number(id.slice(1))), text = (v) => [...String(v).replace(/e.*/, '')];
          if (!item) return;
          item.rows = [['(', ...text(snap(x, sx)), ';', ...text(snap(y, sy)), ')']];
          if (editing === item.id) { ed.load(item.rows); input?.draw(); }
        }
        moved();
      },
      dropped() { changed(); },
    };
    async function start() {
      const waiting = setTimeout(() => { toast.textContent = t('graphs.loading'); toast.hidden = false; }, 300);
      try { await Calc.ui.graphsBoard.load(); } catch { clearTimeout(waiting); clearTimeout(message); toast.textContent = t('graphs.broken'); toast.hidden = false; return; }
      clearTimeout(waiting);
      toast.hidden = true;
      if (signal.aborted || board) return;
      board = Calc.ui.graphsBoard.board(place, onBoard);
      new ResizeObserver(() => { if (visible && !signal.aborted) moved(); }).observe(place);
      changed();
    }
    const retheme = () => setTimeout(() => { if (board && !signal.aborted) { board.theme(); if (visible) moved(); } });
    prefs.watch((now, was) => {
      if (signal.aborted) return;
      if (now.angle !== was.angle) { kb.setAngle(now.angle); changed(); }
      if (now.theme !== was.theme || now.accent !== was.accent) retheme();
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme, { signal });
    signal.addEventListener('abort', () => { search.stop(); cancelAnimationFrame(frame); clearTimeout(settle); board?.remove(); });
    mounted = { changed() { if (visible) changed(); } };

    return {
      show() { visible = true; if (board) { board.theme(); changed(); } else start(); draw(); run(); },
      hide() { finish(); visible = false; playing.clear(); hover = pinned = null; search.stop(); clearTimeout(settle); saveNow(); },
    };
  }

  Calc.ui.screens.graphs = section;
  Calc.ui.graphs = {
    add(list) {
      data();
      const known = new Set(S.items.map((i) => JSON.stringify(i.rows)));
      for (const text of list) if (!known.has(JSON.stringify(text)) && S.items.length < G.MOST) S.items.push(newItem(text));
      wantFit = true;
      saveNow();
      mounted?.changed();
    },
  };
})();
