'use strict';
// Рисует ввод и ответ. Координаты считает layout.js, слова и состав ответа — answer.js.
//
//   render.ready                    обещание: шрифты загружены. До него ширины неточные, поэтому рисовать после него
//   render.formula(что, options)    → <svg>; что: AST, строка ввода (['x', …]) или rows. options: mode, size, label
//                                   mode: 'input' 'answer' 'alt' 'key' (клавиши: пустые места квадратами из точек)
//   render.input(el, ed, { placeholder(), size })   → поле ввода { draw(), hit(clientX, clientY) }. draw() вызывать после каждой команды.
//                                   Нажатие само ставит курсор, перерисовывает и шлёт на el событие 'cursormove'
//   render.answer(el, result)   рисует ответ целиком, со всеми состояниями; result из solve
//                                   или { kind: 'empty' | 'busy' | 'unsupported' }
//   render.brief(result)   → [элементы] главный ответ для истории
(function () {
  const { layout } = Calc.ui;
  const { t, count } = Calc.i18n;
  const NS = 'http://www.w3.org/2000/svg';
  const round = (v) => Math.round(v * 100) / 100;

  // ---- Ширина текста ----
  const pen = document.createElement('canvas').getContext('2d');
  const widths = new Map();
  function measure(text, style, weight) {
    const id = `${style} ${weight} ${text}`;
    if (!widths.has(id)) {
      pen.font = `${style} ${weight} 100px Roboto, sans-serif`;
      pen.fontKerning = 'none';
      widths.set(id, pen.measureText(text).width / 100);
    }
    return widths.get(id);
  }
  const SAMPLE = 'x0=−×\u0410πθ∞≤∈ℤ→∪√′″'; // по знаку из каждого файла шрифта; \u0410 — русская А
  const ready = Promise.allSettled(['normal 400', 'normal 500', 'italic 400', 'italic 500'].map((f) => document.fonts.load(`${f} 20px Roboto`, SAMPLE)))
    .then(() => widths.clear());

  // ---- Рисование ----
  function node(name, attrs, parent) {
    const el = document.createElementNS(NS, name);
    for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== false) el.setAttribute(k, attrs[k]);
    if (parent) parent.append(el);
    return el;
  }

  function paint(b, options) {
    const { mode = 'input', label } = options;
    const a = Math.ceil(b.a), d = Math.ceil(b.d), w = Math.ceil(b.w);
    const dpr = window.devicePixelRatio || 1;
    const snap = (v) => Math.round(v * dpr) / dpr; // горизонтальные линии по границам пикселей, иначе они размыты
    const svg = node('svg', { class: `math math-${mode}`, width: w, height: a + d, viewBox: `0 ${-a} ${w} ${a + d}`, style: `vertical-align:${-d}px` });
    if (label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); } else svg.setAttribute('aria-hidden', 'true');
    for (const op of b.ops) {
      if (op.k === 'text') {
        node('text', { x: round(op.x), y: round(op.y), 'font-size': round(op.s), class: `m-${op.c}${op.it ? ' m-it' : ''}` }, svg).textContent = op.v;
      } else if (op.k === 'bar') {
        const h = Math.max(1 / dpr, snap(op.h));
        node('rect', { x: round(op.x), y: snap(op.y - h / 2), width: round(op.w), height: h, rx: mode === 'answer' || mode === 'alt' ? h / 2 : undefined, class: `m-${op.c}` }, svg);
      } else if (op.k === 'caret') {
        node('rect', { x: snap(op.x), y: snap(op.y), width: 2, height: round(op.h), class: 'm-caret' }, svg);
      } else {
        const text = op.d.map(([c, ...n]) => c + n.map((v) => round(op.dash ? Math.floor(v * dpr) / dpr + 0.5 / dpr : v)).join(' ')).join('');
        node('path', { d: text, 'stroke-width': round(op.w), 'stroke-linecap': op.cap, 'stroke-linejoin': op.join, 'stroke-dasharray': op.dash, 'stroke-dashoffset': op.dash && round(0.5 / dpr), class: `m-line m-${op.c}` }, svg);
      }
    }
    return svg;
  }

  // Основной размер шрифта, px. На большом экране формулы крупнее: множитель --scale задаёт app.css
  const SIZE = { input: 18.33, answer: 21.5, alt: 17.5 };
  const scaleOf = (el) => parseFloat(getComputedStyle(el).getPropertyValue('--scale')) || 1;

  function formula(what, options = {}) {
    let rows = what;
    if (!Array.isArray(what)) rows = Calc.editor.formula.fromAst(what, { answer: options.mode !== 'input' });
    else if (!Array.isArray(what[0])) rows = [what];
    const label = options.label ?? (Array.isArray(what) ? undefined : Calc.ui.answer.speak(what));
    return paint(layout(rows, { ...options, measure }), { ...options, label });
  }

  // Прокрутка вбок колесом мыши: полосы прокрутки не видно
  function scrollable(el) {
    if (el.dataset.wheel) return;
    el.dataset.wheel = '1';
    el.addEventListener('wheel', (e) => {
      const line = e.target.closest?.('.answer-line') || el;
      if (e.deltaX || e.shiftKey || line.scrollWidth <= line.clientWidth) return;
      const before = line.scrollLeft;
      line.scrollLeft += e.deltaY;
      if (line.scrollLeft !== before) e.preventDefault();
    }, { passive: false });
  }

  // ---- Ввод ----
  function input(el, ed, { placeholder = () => t('app.placeholder'), size = SIZE.input } = {}) {
    let b = null, svg = null;
    el.classList.add('math-field');
    scrollable(el);

    function draw() {
      if (ed.isEmpty) {
        b = svg = null;
        const hint = document.createElement('span');
        hint.className = 'math-placeholder';
        hint.textContent = placeholder();
        el.replaceChildren(hint);
        el.scrollLeft = 0;
        return;
      }
      const { ast } = ed.read();
      b = layout(ed.rows, { mode: 'input', cursor: ed.cursor, active: ed.active(), size: size * scaleOf(el), measure });
      svg = paint(b, { mode: 'input', label: ast ? Calc.ui.answer.speak(ast) : t('app.unfinished') });
      el.replaceChildren(svg);
      reveal();
    }
    function reveal() {
      if (!b.caret) return;
      const box = el.getBoundingClientRect(), own = svg.getBoundingClientRect();
      const { paddingLeft, paddingRight } = getComputedStyle(el);
      const x = own.left + b.caret.x, y = own.top + Math.ceil(b.a) + b.caret.y, room = 24; // виден и соседний знак
      const right = box.left + el.clientLeft + el.clientWidth - parseFloat(paddingRight), left = box.left + parseFloat(paddingLeft);
      if (x + room > right) el.scrollLeft += x + room - right;
      else if (x - room < left) el.scrollLeft += x - room - left;
      if (y + b.caret.h + 6 > box.top + el.clientHeight) el.scrollTop += y + b.caret.h + 6 - box.top - el.clientHeight;
      else if (y - 6 < box.top) el.scrollTop += y - 6 - box.top;
    }
    function hit(clientX, clientY) {
      if (!b) return { path: [0], pos: 0 };
      const own = svg.getBoundingClientRect();
      return layout.hit(b, clientX - own.left, clientY - own.top - Math.ceil(b.a));
    }
    el.addEventListener('click', (e) => {
      const { path, pos } = hit(e.clientX, e.clientY);
      if (!ed.setCursor(path, pos)) return;
      draw();
      el.dispatchEvent(new CustomEvent('cursormove', { bubbles: true }));
    });
    draw();
    return { draw, hit };
  }

  // ---- Ответ ----
  const element = (name, className, ...children) => {
    const el = document.createElement(name);
    el.className = className;
    el.append(...children);
    return el;
  };
  function line(parts, mode, className = '', size, soft = size) { // soft — размер приписок вроде k ∈ ℤ
    const out = element('div', `answer-line ${className}`);
    parts.forEach((p, i) => {
      if (i) out.append(' ');
      out.append(p.row ? formula(p.row, { mode: p.soft ? 'alt' : mode, label: p.label, size: p.soft ? soft : size }) : element('span', `answer-text${p.tone ? ` answer-${p.tone}` : ''}`, p.text));
    });
    return out;
  }

  // Длинная строка сначала уменьшается (не сильнее чем до 0,75), а если всё равно не помещается, листается вбок
  // и у края бледнеет: видно, что там есть продолжение
  const SMALLEST = 0.75;
  function fade(line) { line.classList.toggle('more', line.scrollWidth - line.clientWidth - line.scrollLeft > 2); }
  function fit(el, main) {
    const lines = () => [...el.querySelectorAll('.answer-line')], own = lines().slice(0, main.length);
    const part = Math.min(1, ...own.map((l) => l.clientWidth / l.scrollWidth || 1));
    if (part < 1) {
      const size = SIZE.answer * scaleOf(el) * Math.max(SMALLEST, part * 0.98);
      own.forEach((l, i) => l.replaceWith(line(main[i], 'answer', '', size)));
    }
    for (const l of lines()) { fade(l); l.addEventListener('scroll', () => fade(l), { passive: true }); }
  }

  function answer(el, result) {
    const view = Calc.ui.answer(result);
    const scale = scaleOf(el);
    el.className = `answer answer-${view.state}`;
    scrollable(el);
    if (view.state === 'nothing') return el.replaceChildren();
    if (view.state === 'busy') return el.replaceChildren(element('span', 'answer-dots', element('i', ''), element('i', ''), element('i', '')));
    if (view.state === 'warning') {
      const icon = node('svg', { class: 'answer-sign', width: 20, height: 17, viewBox: '0 0 20 17', 'aria-hidden': 'true' });
      node('path', { d: 'M10 0 20 17H0Z', class: 'sign-back' }, icon);
      node('path', { d: 'M9 5.8h2l-.3 6.2H9.3ZM10 13.1a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z', class: 'sign-mark' }, icon);
      return el.replaceChildren(icon, element('p', 'answer-hint', view.main[0][0].text));
    }
    el.replaceChildren(...view.main.map((parts) => line(parts, 'answer', '', SIZE.answer * scale, SIZE.alt * scale)), ...view.notes.map((parts) => line(parts, 'alt', 'answer-note', SIZE.alt * scale)));
    if (view.alt.length) {
      el.append(element('h2', 'answer-caption', t('answer.alt')), ...view.alt.map((parts) => line(parts, 'alt', 'answer-alt', SIZE.alt * scale)));
    }
    fit(el, view.main);
    return undefined;
  }

  // Главный ответ без альтернативных форм, строками: история
  function brief(result) {
    const { main, notes } = Calc.ui.answer(result), out = main.map((parts) => line(parts, 'answer', 'past-line', 17.5));
    if (result.more) out.push(element('div', 'past-note', count('history.more', result.more)));
    return [...out, ...notes.map((parts) => line(parts, 'alt', 'past-line answer-note', 15))];
  }

  Calc.ui.render = { ready, formula, input, answer, brief };
})();
