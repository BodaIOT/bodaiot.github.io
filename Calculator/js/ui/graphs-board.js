'use strict';
// Поле раздела «Графики»: оси, сетка, линии, точки, сдвиг и масштаб. Единственный файл, который обращается к JSXGraph.
//
//   const { load, board } = Calc.ui.graphsBoard;
//   await load()            подключить vendor/jsxgraph: около 1 МБ, поэтому только при первом открытии раздела
//   const b = board(el, { moved(view), dragged(id, x, y), dropped() })
//     b.size()              { w, h } поля в px
//     b.lines(list)         что рисовать, по порядку снизу вверх: [{ id, color, width, dash, fill, data }]
//                           data(box) → [ломаные]; вызывается при каждом показе. fill — закрасить контуры, 0…1
//     b.points(list)        [{ id, x, y, color, size, hollow, drag }]
//     b.show(view)          показать поле в этом месте
//     b.at(e)               место события: { x, y, px, py }        b.busy   точку тащат
//     b.picture()           обещание: PNG (Blob)                   b.remove()
//
// Библиотека видит только готовые точки: её разбор формул (JessieCode) не используется, текст подписей идёт без разбора.
// Сдвиг, колесо и щипок считаем сами: колесо библиотеки меняет масштаб на один и тот же шаг при любом движении тачпада.
(function () {
  const G = Calc.tools.graphs;
  const here = document.currentScript.src;
  let loading = null;
  function load() {
    loading ??= new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL(`../../vendor/jsxgraph/jsxgraphcore.js${new URL(here).search}`, here);
      s.onload = () => (window.JXG ? resolve() : reject(new Error('JXG')));
      s.onerror = () => { loading = null; s.remove(); reject(new Error('JXG')); };
      document.head.append(s);
    });
    return loading;
  }

  const QUIET = { fixed: true, highlight: false, withLabel: false, showInfobox: false, transitionDuration: 0 };
  const BREAK = NaN, EDGE = 5, GRAB = { mouse: 10, touch: 26 };
  const color = (el, name) => getComputedStyle(el).getPropertyValue(name).trim();
  let boards = 0;

  function board(el, on) {
    const { JXG } = window;
    const home = document.createElement('div');
    home.className = 'graphs-board';
    home.id = `graphs-board-${++boards}`;
    el.prepend(home);
    let view = G.home(300, 300), w = 1, h = 1;
    const size = () => ({ w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight) });
    const fit = () => { ({ w, h } = size()); home.style.width = `${w}px`; home.style.height = `${h}px`; };
    fit();
    const b = JXG.JSXGraph.initBoard(home.id, {
      boundingBox: [-5, 5, 5, -5], axis: false, grid: false, keepAspectRatio: false, showCopyright: false, showLogo: false, showNavigation: false, showInfobox: false,
      pan: { enabled: false }, zoom: { enabled: false, wheel: false, pinch: false }, keyboard: { enabled: false }, resize: { enabled: false }, selection: { enabled: false }, maxFrameRate: 60, renderer: 'svg', title: '', description: '',
      // У пальца промах больше, чем у мыши
      precision: { touch: 24, touchMax: 60, mouse: 8, pen: 12, epsilon: 0.0001, hasPoint: 4 },
    });

    // ---- Линии: каждая — одна кривая JSXGraph, куски разделены NaN ----
    const flat = (paths) => { const x = [], y = []; for (const p of paths) { for (const [a, c] of p) { x.push(a); y.push(c); } x.push(BREAK); y.push(BREAK); } return [x, y]; };
    const box = () => G.box(view, w, h);
    function line(style) {
      const c = b.create('curve', [[], []], { ...QUIET, strokeWidth: 1, lineCap: 'round', lineJoin: 'round', fillOpacity: 0, strokeColor: '#888888', ...style });
      c.updateDataArray = function () { [this.dataX, this.dataY] = flat(c.paths ?? []); };
      return c;
    }
    const base = { minor: line({ layer: 1 }), major: line({ layer: 1 }), axes: line({ layer: 1, strokeWidth: 1.4 }) };
    const labels = [];
    const curves = new Map(), spots = new Map();

    function grid() {
      const { x0, x1, y0, y1 } = box(), sx = G.step(view.sx), sy = G.step(view.sy);
      const lines = (xs, ys) => [...xs.map((x) => [[x, y0], [x, y1]]), ...ys.map((y) => [[x0, y], [x1, y]])];
      const xs = G.ticks(x0, x1, sx.major), ys = G.ticks(y0, y1, sy.major);
      base.minor.paths = lines(G.ticks(x0, x1, sx.minor), G.ticks(y0, y1, sy.minor));
      base.major.paths = lines(xs, ys);
      base.axes.paths = lines(x0 <= 0 && x1 >= 0 ? [0] : [], y0 <= 0 && y1 >= 0 ? [0] : []);
      // Подписи держатся у осей, а когда ось ушла за край — у края
      const px = (x) => (x - x0) * view.sx, py = (y) => (y1 - y) * view.sy, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      const want = [];
      const row = clamp(py(0) + 11, 11, h - 11);
      for (const x of xs) if (x !== 0 && px(x) > 12 && px(x) < w - 12) want.push([px(x), row, G.text(x), 'middle']);
      const right = px(0) - EDGE, narrow = right < 34;
      for (const y of ys) if (y !== 0 && py(y) > 10 && py(y) < h - 10 && Math.abs(py(y) - row) > 14) want.push([narrow ? Math.max(px(0), 0) + EDGE : Math.min(right, w - EDGE), py(y), G.text(y), narrow ? 'left' : 'right']);
      if (px(0) > 14 && px(0) < w && py(0) > 0 && py(0) < h - 18) want.push([right, row, '0', 'right']);
      while (labels.length < want.length) labels.push(b.create('text', [0, 0, ''], { ...QUIET, layer: 9, parse: false, display: 'internal', fontSize: 12, anchorY: 'middle', cssClass: 'graphs-label', highlightCssClass: 'graphs-label', strokeColor: ink.label }));
      labels.forEach((t, i) => {
        const [x, y, s, anchor] = want[i] ?? [0, 0, '', 'middle'];
        if (t.graphsText !== s) t.setText(t.graphsText = s);
        t.visProp.anchorx = anchor;
        t.setPositionDirectly(JXG.COORDS_BY_USER, [x0 + x / view.sx, y1 - y / view.sy]);
        t.visProp.visible = !!want[i];
      });
    }
    let ink = {};
    function theme() {
      ink = { minor: color(el, '--graph-minor'), major: color(el, '--graph-major'), axes: color(el, '--graph-axis'), label: color(el, '--graph-label'), page: color(el, '--page') };
      for (const k of ['minor', 'major', 'axes']) base[k].setAttribute({ strokeColor: ink[k] });
      for (const t of labels) t.setAttribute({ strokeColor: ink.label });
    }

    function lines(list) {
      b.suspendUpdate();
      const now = new Set(list.map((l) => l.id));
      for (const [id, c] of curves) if (!now.has(id)) { b.removeObject(c, true); curves.delete(id); }
      list.forEach((l, i) => {
        let c = curves.get(l.id);
        if (!c) { c = line({ layer: l.fill ? 3 : 5 }); curves.set(l.id, c); }
        c.graphsData = l.data;
        const look = `${l.color} ${l.width} ${l.dash} ${l.fill} ${i}`;
        if (c.graphsLook === look) return;
        c.graphsLook = look;
        c.setAttribute({ strokeColor: l.color, strokeWidth: l.width, dash: l.dash ? 2 : 0, fillColor: l.fill ? l.color : 'none', fillOpacity: l.fill || 0, strokeOpacity: l.width ? 1 : 0 });
      });
      b.unsuspendUpdate();
    }
    function points(list) {
      b.suspendUpdate();
      const now = new Set(list.map((p) => p.id));
      for (const [id, p] of spots) if (!now.has(id)) { b.removeObject(p, true); spots.delete(id); }
      for (const p of list) {
        let s = spots.get(p.id);
        if (!s) {
          s = b.create('point', [p.x, p.y], { ...QUIET, name: '', fixed: !p.drag, layer: p.drag ? 9 : 7, snapToGrid: false });
          if (p.drag) s.on('drag', () => on.dragged(p.id, s.X(), s.Y()));
          spots.set(p.id, s);
        }
        s.setPositionDirectly(JXG.COORDS_BY_USER, [p.x, p.y]);
        s.graphsDrag = !!p.drag;
        const look = `${p.color} ${p.size} ${p.hollow} ${ink.page}`;
        if (s.graphsLook === look) continue;
        s.graphsLook = look;
        s.setAttribute({ size: p.size, strokeColor: p.color, fillColor: p.hollow ? ink.page : p.color, strokeWidth: 2 });
      }
      b.unsuspendUpdate();
    }
    let shown = false;
    function show(next) {
      view = next;
      if (el.clientWidth !== w || el.clientHeight !== h) { fit(); b.renderer.resize(w, h); b.canvasWidth = w; b.canvasHeight = h; }
      if (!shown) { theme(); shown = true; }
      const now = box();
      grid();
      for (const c of curves.values()) c.paths = c.graphsData(now);
      b.setBoundingBox([now.x0, now.y1, now.x1, now.y0], false, 'update');
    }

    // ---- Сдвиг, колесо, щипок ----
    const at = (e) => { const r = home.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, { x0, y1 } = box(); return { px, py, x: x0 + px / view.sx, y: y1 - py / view.sy }; };
    const fingers = new Map();
    const grabbed = (e) => { const p = at(e), reach = GRAB[e.pointerType === 'mouse' ? 'mouse' : 'touch']; return [...spots.values()].some((s) => s.graphsDrag && Math.hypot((s.X() - p.x) * view.sx, (s.Y() - p.y) * view.sy) <= reach); };
    let dragging = false;
    home.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!fingers.size && (b.mode === b.BOARD_MODE_DRAG || grabbed(e))) { dragging = b.mode === b.BOARD_MODE_DRAG; if (dragging) return; }
      if (dragging) return;
      fingers.set(e.pointerId, at(e));
      try { home.setPointerCapture(e.pointerId); } catch { /* указатель уже отпущен */ }
    });
    home.addEventListener('pointermove', (e) => {
      const before = fingers.get(e.pointerId);
      if (!before) return;
      const now = at(e), other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const far = (p) => Math.max(20, Math.hypot(p.px - other.px, p.py - other.py)), middle = (p) => ({ x: (p.px + other.px) / 2, y: (p.py + other.py) / 2 });
        const from = middle(before), to = middle(now);
        view = G.limitView({ ...view, x: view.x - (to.x - from.x) / view.sx, y: view.y + (to.y - from.y) / view.sy });
        view = G.zoom(view, far(now) / far(before), to, w, h);
      } else view = G.limitView({ ...view, x: view.x - (now.px - before.px) / view.sx, y: view.y + (now.py - before.py) / view.sy });
      fingers.set(e.pointerId, now);
      on.moved(view);
    });
    const end = (e) => { fingers.delete(e.pointerId); if (dragging) { dragging = false; on.dropped(); } };
    home.addEventListener('pointerup', end);
    home.addEventListener('pointercancel', end);
    home.addEventListener('wheel', (e) => {
      e.preventDefault();
      const lines = e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? 300 : 1, p = at(e);
      view = G.zoom(view, Math.exp(-Math.max(-240, Math.min(240, e.deltaY * lines)) * 0.0016), { x: p.px, y: p.py }, w, h);
      on.moved(view);
    }, { passive: false });

    async function picture() {
      const scale = 2, copy = b.renderer.svgRoot.cloneNode(true);
      for (const o of copy.querySelectorAll('foreignObject')) o.remove();
      for (const o of copy.querySelectorAll('text')) for (const [k, v] of Object.entries({ 'paint-order': 'stroke', stroke: ink.page, 'stroke-width': 3, 'stroke-linejoin': 'round' })) o.setAttribute(k, v); // стили страницы в картинку не попадают
      for (const [k, v] of Object.entries({ xmlns: 'http://www.w3.org/2000/svg', width: w * scale, height: h * scale, viewBox: `0 0 ${w} ${h}`, 'font-family': 'Roboto, Arial, sans-serif' })) copy.setAttribute(k, v);
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const canvas = document.createElement('canvas');
        Object.assign(canvas, { width: w * scale, height: h * scale });
        const pen = canvas.getContext('2d');
        pen.fillStyle = ink.page;
        pen.fillRect(0, 0, canvas.width, canvas.height);
        pen.drawImage(img, 0, 0, canvas.width, canvas.height);
        return await new Promise((resolve, reject) => { canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG'))), 'image/png'); });
      } finally { URL.revokeObjectURL(url); }
    }

    return {
      size, lines, points, show, at, picture, theme,
      color: (name) => color(el, name),
      get view() { return view; },
      get busy() { return dragging || fingers.size > 0; },
      get dragging() { return dragging; },
      remove() { JXG.JSXGraph.freeBoard(b); home.remove(); },
    };
  }

  Calc.ui.graphsBoard = { load, board };
})();
