'use strict';
// «Вписать картинку или видео» под карточками экранов: полосы, обрезка, новый размер. Свёрнуто, пока не понадобится.
//
//   const fit = Calc.ui.monitors.fit({ state, choose });   fit.el; fit.draw() — и когда поменялись экраны сравнения
// state.fit: { open, picture: { w, h }, target: номер экрана или 'other', other: { w, h }, raw, bad }
(function () {
  const { t } = Calc.i18n;
  const { make, button, sign, put, field, hint, segments, speaker } = Calc.ui.parts;
  const tool = Calc.tools.screens, { words } = tool;

  // Рисунок в координатах пикселей экрана; толщина линий от размеров не зависит
  const rect = (x, y, w, h, className) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" class="${className}" vector-effect="non-scaling-stroke"/>`;
  function picture(screen, r, mode) {
    const [w, h] = mode === 'inside' ? [screen.w, screen.h] : [r.w, r.h], edge = Math.max(w / 280, h / 130); // поле под толщину линии
    const inner = mode === 'inside'
      ? rect(0, 0, screen.w, screen.h, 'mon-bars') + rect(r.x[0], r.y[0], r.w, r.h, 'mon-picture') + rect(0, 0, screen.w, screen.h, 'mon-frame')
      : rect(0, 0, r.w, r.h, 'mon-cut') + rect(r.x[0], r.y[0], screen.w, screen.h, 'mon-picture') + rect(r.x[0], r.y[0], screen.w, screen.h, 'mon-frame');
    const el = make('div', 'mon-figure');
    el.innerHTML = `<svg viewBox="${-edge} ${-edge} ${w + 2 * edge} ${h + 2 * edge}" aria-hidden="true" focusable="false">${inner}</svg>`;
    return el;
  }
  function bars({ x, y }) {
    const at = x[1] ? 'X' : y[1] ? 'Y' : '', [a, b] = x[1] ? x : y;
    if (!at) return t('screens.fit.exact');
    return a === b ? t(at === 'X' ? 'screens.fit.barX' : 'screens.fit.barY', { a }) : t(at === 'X' ? 'screens.fit.barsX' : 'screens.fit.barsY', { a, b });
  }
  function cuts({ x, y, lost }) {
    const at = x[1] ? 'X' : y[1] ? 'Y' : '', [a, b] = x[1] ? x : y, part = tool.percent(100 * lost);
    if (!at) return t('screens.fit.still');
    return a === b ? t(at === 'X' ? 'screens.fit.cutsX' : 'screens.fit.cutsY', { a, part }) : t(at === 'X' ? 'screens.fit.cutX' : 'screens.fit.cutY', { a, b, part });
  }
  function resize(p, r) {
    const key = r.w === p.w && r.h === p.h ? 'screens.fit.keep' : r.scale < 1 ? 'screens.fit.smaller' : 'screens.fit.bigger';
    return t(key, { size: words.pixels(r) });
  }
  const scale = (r) => t('screens.fit.scale', { n: tool.percent(100 * r.scale) });

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* нет разрешения или страница открыта файлом */ }
    const area = make('textarea', 'quiet');
    area.value = text;
    document.body.append(area);
    area.select();
    let done = false;
    try { done = document.execCommand('copy'); } catch { /* не вышло */ }
    area.remove();
    return done;
  }

  function fit({ state, choose }) {
    const st = state.fit;
    // Ширина и высота с поворотом между ними; which — 'picture' или 'other'
    function pair(which) {
      const inputs = {};
      for (const name of ['w', 'h']) {
        const f = inputs[name] = field(t(name === 'w' ? 'screens.w' : 'screens.h'), { mode: 'numeric' }), key = `${which}.${name}`;
        f.input.setAttribute('aria-label', `${t(which === 'picture' ? 'screens.fit.picture' : 'screens.fit.target')}: ${t(name === 'w' ? 'screens.w' : 'screens.h')}`);
        f.input.addEventListener('input', () => {
          const { value, error } = tool.pixels(f.input.value);
          st.raw[key] = f.input.value;
          if (error) st.bad[key] = error; else delete st.bad[key];
          if (value) st[which][name] = value;
          draw();
        });
        f.input.addEventListener('blur', () => { if (!st.bad[key]) { delete st.raw[key]; draw(); } });
      }
      const forget = () => { for (const name of ['w', 'h']) { delete st.raw[`${which}.${name}`]; delete st.bad[`${which}.${name}`]; } };
      const turn = button('mon-icon', () => { st[which] = { w: st[which].h, h: st[which].w }; forget(); draw(); }, sign('turn', ''));
      hint(turn, () => t('screens.turn'));
      const error = make('p', 'mon-error bad'), el = make('div', 'mon-body', inputs.w.el, turn, inputs.h.el, error);
      el.dataset.keep = '';
      return {
        el, forget,
        draw() {
          for (const name of ['w', 'h']) {
            const { input } = inputs[name], key = `${which}.${name}`, text = st.raw[key] ?? String(st[which][name]);
            if (input.value !== text) input.value = text;
            if (st.bad[key]) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
          }
          const wrong = st.bad[`${which}.w`] ?? st.bad[`${which}.h`];
          put(error, wrong ? t(`screens.errors.${wrong}`) : '');
        },
      };
    }
    const source = pair('picture'), other = pair('other');
    const more = button('head-button', () => {
      const list = tool.presets.filter((p) => p.group === 'video'), ids = list.map((p) => p.id);
      choose({ title: t('screens.fit.picture'), items: list.map(tool.describe), current: list.find((p) => p.w === st.picture.w && p.h === st.picture.h)?.id, hint: t('screens.find'), find: (query) => tool.search(ids, query), choose(id) { const p = list.find((q) => q.id === id); st.picture = { w: p.w, h: p.h }; source.forget(); draw(); } });
    }, t('screens.preset'));

    const target = make('div', 'mon-target'), results = make('div', 'mon-fits');
    const toggle = button('mon-more', () => { st.open = !st.open; draw(); if (st.open) el.scrollIntoView({ block: 'nearest' }); }, make('span', '', t('screens.fit.title')), sign('down', 'mon-chevron'));
    let summary = '', timer = 0;
    const share = button('choice mon-copy', async () => {
      const done = await copy(summary);
      put(share.lastChild, t(done ? 'screens.fit.copied' : 'screens.fit.failed'));
      clearTimeout(timer);
      timer = setTimeout(() => put(share.lastChild, t('screens.fit.copy')), 1800);
    }, sign('copy', ''), make('span', '', t('screens.fit.copy')));
    share.lastChild.setAttribute('aria-live', 'polite');
    const quiet = make('p', 'quiet'), speak = speaker(quiet);
    const body = make('div', 'mon-fit-body', make('div', 'tool-head', make('h3', 'tool-title', t('screens.fit.picture')), more), source.el, make('h3', 'tool-title mon-target-title', t('screens.fit.target')), target, other.el, results, share, quiet);
    const el = make('section', 'mon-fit', toggle, body);

    let count = 0;
    function draw() {
      toggle.setAttribute('aria-expanded', String(st.open));
      body.hidden = !st.open;
      if (!st.open) return;
      source.draw();
      other.draw();
      if (count !== state.list.length) {
        count = state.list.length;
        target.replaceChildren(segments(t('screens.fit.target'), [...state.list.map((_, i) => [String(i), t('screens.one', { n: i + 1 }), String(i + 1)]), ['other', t('screens.fit.other')]], String(st.target), (v) => { st.target = v === 'other' ? v : Number(v); draw(); }).el);
      }
      for (const input of target.querySelectorAll('input')) input.checked = input.value === String(st.target);
      other.el.hidden = st.target !== 'other';
      const screen = st.target === 'other' ? st.other : state.list[st.target], p = st.picture, r = tool.fit(p, screen);
      results.replaceChildren(...[['inside', t('screens.fit.inside'), bars(r.inside)], ['cover', t('screens.fit.cover'), cuts(r.cover)]].map(([mode, title, text]) => make('div', 'mon-result', make('h4', 'tool-title', title), picture(screen, r[mode], mode), make('p', 'mon-size', resize(p, r[mode])), make('p', 'tool-note', `${text}. ${scale(r[mode]).replace(/^./, (c) => c.toUpperCase())}.`))));
      const plain = (s) => s.replaceAll('\u00a0', ' ');
      summary = plain([t('screens.fit.summary', { a: words.pixels(p), b: words.pixels(screen) }), `${t('screens.fit.inside')}: ${resize(p, r.inside)} (${scale(r.inside)}). ${bars(r.inside)}`, `${t('screens.fit.cover')}: ${resize(p, r.cover)} (${scale(r.cover)}). ${cuts(r.cover)}`].join('\n'));
      speak(`${t('screens.fit.inside')}: ${bars(r.inside)}. ${t('screens.fit.cover')}: ${cuts(r.cover)}`);
    }
    return { el, draw };
  }

  Calc.ui.monitors.fit = fit;
})();
