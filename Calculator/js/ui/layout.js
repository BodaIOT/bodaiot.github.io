'use strict';
// Раскладка формулы: дерево ввода (см. editor/formula.js) → координаты. DOM здесь нет, рисует render.js.
//
//   layout(rows, options) → { w, a, d, ops, carets, lines, caret }
//     options.mode     'input' ввод · 'answer' главный ответ · 'alt' прочие ответы · 'key' клавиша
//     options.size     размер шрифта в px (по умолчанию из MODES)
//     options.cursor   { path, pos } и options.active { path, from, to } — ed.cursor и ed.active(); без них курсора нет
//     options.measure  (текст, начертание, насыщенность) → ширина в em; без неё — грубая оценка для тестов
//     w — ширина, a и d — высота над базовой линией первой строки и глубина под ней. Все числа в px.
//     ops    что нарисовать; y вниз, 0 — базовая линия первой строки:
//            { k: 'text', x, y, s, v, c, it }   { k: 'bar', x, y, w, h, c } (y — середина)
//            { k: 'path', d: [[команда, …числа]], w: толщина, c, cap, dash }   { k: 'caret', x, y, h }
//            c — цвет: ink op rule soft faint hole brace
//     carets все места курсора: { path, pos, x, y, a, d }; lines — прямоугольники строк системы
//   hit(box, x, y) → { path, pos }   ближайшее место курсора к точке (координаты те же)
//
// Кроме элементов редактора понимает те, что бывают только в ответах:
//   { t: 'group', l, r, x }   растущие скобки ( [ { вокруг строки
//   { t: 'sep', v }           запятая или точка с запятой между частями
//   { t: 'text', v }          слово внутри формулы
//
// ВСЁ СТОИТ НА ОСИ: дробная черта, знаки и середина скобок на высоте AXIS над базовой линией.
// Строка не ниже ASC + DESC, эта высота симметрична относительно оси. Числа сняты со скриншотов.
(function () {
  const F = Calc.editor.formula;
  const ASC = 0.94, DESC = 0.26, AXIS = 0.34;
  const SCRIPT = 0.68, INNER_FRAC = 0.84, SMALLEST = 0.6; // мельче SMALLEST от основного размера шрифт не бывает
  // op, math, minus: цвет знаков отношения, действий и минуса у числа
  // pad: поля знаков; up, down: от черты до строк; thick: черта; pen: скобки; grow: насколько скобки выше содержимого
  const MODES = {
    input: { size: 18.33, weight: 400, pad: 0.11, up: 0.078, down: 0.124, thick: 0.073, pen: 0.092, grow: 0, op: 'op', line: 'rule', times: '×' },
    answer: { size: 21.5, weight: 500, pad: 0.22, up: 0.18, down: 0.16, thick: 0.106, pen: 0.11, grow: 0.18, op: 'faint', math: 'op', minus: 'ink', line: 'ink', round: true, times: '·' },
    alt: { size: 17.5, weight: 400, pad: 0.22, up: 0.16, down: 0.16, thick: 0.08, pen: 0.085, grow: 0.12, op: 'ink', line: 'ink', round: true, times: '·' },
    key: { size: 18.33, weight: 400, pad: 0.11, up: 0.1, down: 0.13, thick: 0.09, pen: 0.092, grow: 0, op: 'ink', line: 'ink', times: '×' },
  };
  const ACTIVE = 2, CARET = 2, HOLE = 0.89; // поля вокруг операнда с курсором и толщина курсора в px; ширина пустого места в em
  const SIGN = { '-': '−', get '.'() { return Calc.i18n.decimal; } }; // внутри дробная часть всегда после точки
  const OPERATORS = new Set(F.OPERATORS);
  const roughly = (v) => [...v].length * 0.56;

  const isStructure = (c) => typeof c === 'object';
  const starts = (before) => before === undefined || before === '(' || before.t === 'sep' || OPERATORS.has(before); // дальше − это знак числа
  const isSum = (row) => {
    let depth = 0;
    return Array.isArray(row) && row.some((c, i) => {
      depth += c === '(' ? 1 : c === ')' ? -1 : 0;
      return !depth && (c === '+' || c === '-') && !starts(row[i - 1]);
    });
  };

  // Прямоугольник с содержимым; add кладёт внутрь другой со сдвигом.
  const box = (w = 0, a = 0, d = 0) => ({ w, a, d, ops: [], carets: [] });
  function shift(op, x, y) {
    if (op.k !== 'path') return { ...op, x: op.x + x, y: op.y + y };
    return { ...op, d: op.d.map(([c, ...n]) => [c, ...n.map((v, i) => v + (i % 2 ? y : x))]) };
  }
  function add(to, b, x, y = 0) {
    to.a = Math.max(to.a, b.a - y);
    to.d = Math.max(to.d, b.d + y);
    for (const op of b.ops) to.ops.push(shift(op, x, y));
    for (const c of b.carets) to.carets.push({ ...c, x: c.x + x, y: c.y + y });
    return to;
  }

  function layout(rows, options = {}) {
    const st = MODES[options.mode || 'input'], icon = st === MODES.key; // на клавише у lim нет тела, у dⁿ нет верхней степени
    const base = options.size || st.size;
    const measure = options.measure || roughly;
    const { cursor, active } = options;
    const editable = !!cursor || !!options.editable;
    const key = (path) => path && path.join('/');
    const at = cursor && key(cursor.path);
    let slanted = false; // буквы курсивом: переменная после d

    const smaller = (s, k) => Math.max(s * k, Math.min(s, base * SMALLEST));
    const text = (v, s, c = 'ink', it = false) => {
      const b = box(measure(v, it ? 'italic' : 'normal', st.weight) * s, ASC * s, DESC * s);
      b.ops.push({ k: 'text', x: 0, y: 0, s, v, c, it });
      return b;
    };
    const path = (d, w, c, more) => ({ k: 'path', d, w, c, ...more });
    const beside = (...list) => { // тройки: поле слева, прямоугольник, сдвиг вниз
      const out = box();
      for (const [gap, b, y] of list) { add(out, b, out.w + gap, y); out.w += gap + b.w; }
      return out;
    };

    // Половина высоты растущей скобки вокруг содержимого
    const half = (b, s) => Math.max(b.a - AXIS * s, b.d + AXIS * s, (ASC - AXIS) * s) + st.grow * s;

    function bracket(sign, h, s, left = '([{'.includes(sign)) {
      const pen = st.pen * s, mid = -AXIS * s;
      const ink = sign === '|' ? pen : sign === '[' || sign === ']' ? 0.26 * s : Math.min(0.225 * s + 0.112 * h, 0.8 * s);
      const inner = (sign === '|' ? 0.12 : st.round ? 0.11 : 0.07) * s, outer = (st.round ? 0.05 : 0.09) * s;
      const w = ink + inner + outer;
      const X = (x) => (left ? outer + x : w - outer - x); // x от внешнего края знака
      const p = pen / 2, cap = st.round ? 'round' : 'butt', t = h - p * (st.round ? 1 : 0.6);
      const b = box(w, h - mid, h + mid);
      let d;
      if (sign === '|') d = [['M', X(p), mid - t], ['L', X(p), mid + t]];
      else if (sign === '[' || sign === ']') d = [['M', X(ink - p), mid - h + p], ['L', X(p), mid - h + p], ['L', X(p), mid + h - p], ['L', X(ink - p), mid + h - p]];
      else if (sign === '{' || sign === '}') d = brace(X, ink, mid - h + p, mid + h - p, p);
      else d = [['M', X(ink - p), mid - t], ['C', X(p - ink * 0.13), mid - t * 0.42, X(p - ink * 0.13), mid + t * 0.42, X(ink - p), mid + t]];
      b.ops.push(path(d, pen, st.line, { cap }));
      return b;
    }
    function brace(X, ink, top, bottom, p) {
      const m = (top + bottom) / 2, r = Math.min(ink, (bottom - top) / 4), x = ink * 0.48;
      return [['M', X(ink), top], ['C', X(x), top, X(x), top + r * 0.6, X(x), top + r * 1.6], ['L', X(x), m - r],
        ['C', X(x), m - r * 0.4, X(p), m - r * 0.2, X(p), m], ['C', X(p), m + r * 0.2, X(x), m + r * 0.4, X(x), m + r],
        ['L', X(x), bottom - r * 1.6], ['C', X(x), bottom - r * 0.6, X(x), bottom, X(ink), bottom]];
    }
    function wrap(l, inner, r, s) {
      const h = half(inner, s);
      return beside([0, bracket(l, h, s, true)], [0, inner], [0, bracket(r, h, s, false)]);
    }

    // Пустое место: квадрат из точек; под курсором бледный пунктир с чёрным низом
    function hole(s, here) {
      const w = HOLE * s, b = box(w, ASC * s, DESC * s);
      if (here) {
        const top = -ASC * s + 0.5, bottom = DESC * s - 0.5, x = 0.5, r = w - 0.5;
        b.ops.push(path([['M', x, bottom], ['L', x, top], ['L', r, top], ['L', r, bottom]], 1, 'hole', { dash: '2 2' }));
        b.ops.push(path([['M', 0, bottom], ['L', w, bottom]], 1, 'ink', { dash: '2 2' }));
        return b;
      }
      const m = 0.05 * s, q = w - 2 * m, mid = -AXIS * s;
      b.ops.push(path([['M', m, mid - q / 2], ['L', m + q, mid - q / 2], ['L', m + q, mid + q / 2], ['L', m, mid + q / 2], ['Z']], 1, icon ? 'ink' : 'soft', { dash: '1 1' }));
      return b;
    }

    // where — путь слота для курсора или null; deep — уже внутри дроби или показателя
    function row(items, s, where, deep) {
      if (typeof items === 'string') { items = [...items]; where = null; }
      const n = items.length, pairs = F.pairs(items), boxes = [], holes = [];
      const mine = where && at === key(where);
      const act = mine && active && key(active.path) === at ? { ...active } : null;
      if (act && act.to > act.from && F.isPostfix(items[act.from])) act.from = Math.max(0, F.baseStart(items, act.from)); // степень вместе со своей скобкой
      const pos = mine ? cursor.pos : -1;
      const next = (i, slot) => where && [...where, i, slot];
      const variable = (i, size, d) => {
        slanted = true;
        const b = typeof items[i].v === 'string' ? row(items[i].v, size, null, d) : slot(i, 'v', size, d);
        slanted = false;
        return b;
      };
      const slot = (i, name, size, d = deep) => row(items[i][name], size, next(i, name), d);

      const extent = (from, to) => {
        const b = box(0, ASC * s, DESC * s);
        for (let i = from; i <= to; i++) for (const x of [holes[i], i < to && boxes[i]]) if (x) { b.a = Math.max(b.a, x.a); b.d = Math.max(b.d, x.d); }
        return b;
      };
      const operand = (c) => c !== undefined && !OPERATORS.has(c) && c !== '(' && c !== ')';

      function item(i) {
        const c = items[i];
        if (OPERATORS.has(c)) {
          const unary = starts(items[i - 1]) && '+-≈'.includes(c), gap = st.pad * s;
          const g = text(c === '*' ? st.times : SIGN[c] || c, s, c === '-' && unary ? st.minus || st.op : '+-*÷'.includes(c) ? st.math || st.op : st.op);
          const b = beside([unary ? 0 : gap, g]);
          b.w += unary ? (c === '≈' ? gap : 0) : gap;
          return b;
        }
        if (!isStructure(c)) return text(SIGN[c] || c, s, 'ink', slanted && F.LETTERS.includes(c));
        const word = (v) => { // sin, log: небольшой промежуток от соседнего множителя
          const g = text(v, s), b = box();
          const gap = operand(items[i - 1]) || items[i - 1] === ')' ? 0.12 * s : 0;
          add(b, g, gap);
          b.w = gap + g.w;
          return b;
        };
        switch (c.t) {
          case 'frac': case 'mixed': {
            const e = deep ? smaller(s, INNER_FRAC) : s;
            const b = fraction(slot(i, 'num', e, true), slot(i, 'den', e, true), e, s);
            return c.t === 'mixed' ? beside([0.16 * s, b]) : b;
          }
          case 'pow': {
            const from = F.baseStart(items, i), b = extent(from < 0 ? i : from, i);
            if (from < 0) b.a = 0.8 * s;
            const x = slot(i, 'n', smaller(s, SCRIPT), true);
            const up = Math.max(b.a - 0.55 * s, x.d + 0.16 * s);
            const out = add(box(), x, 0.05 * s, -up);
            out.w = x.w + 0.08 * s;
            return out;
          }
          case 'sub': { const x = slot(i, 'i', smaller(s, SCRIPT), true), b = add(box(), x, 0.02 * s, 0.2 * s); b.w = x.w + 0.05 * s; return b; }
          case 'deg': {
            const list = [[0, text('°', s)]];
            if (c.m) list.push([0.04 * s, slot(i, 'm', s)], [0, text('′', s)]);
            if (c.s) list.push([0.04 * s, slot(i, 's', s)], [0, text('″', s)]);
            return beside(...list);
          }
          case 'fn': return beside([0, word(c.name)], [0, wrap('(', slot(i, 'x', s), ')', s)]);
          case 'log': return beside([0, word('log')], [0.04 * s, slot(i, 'base', smaller(s, SCRIPT), true), 0.26 * s], [0.02 * s, wrap('(', slot(i, 'x', s), ')', s)]);
          case 'abs': return wrap('|', slot(i, 'x', s), '|', s);
          case 'root': return root(c.n === undefined ? null : slot(i, 'n', smaller(s, 0.6), true), slot(i, 'x', s), s);
          case 'lim': {
            const e = smaller(s, 0.72), name = text('lim', s);
            const under = beside([0, slot(i, 'v', e, true)], [0.08 * e, text('→', e, st.op)], [0.08 * e, slot(i, 'to', e, true)],
              ...(c.side === 'both' ? [] : [[0.03 * e, text(SIGN[c.side] || c.side, smaller(e, 0.8)), -0.32 * e]]));
            const w = Math.max(name.w, under.w), b = box(w);
            add(b, name, (w - name.w) / 2);
            add(b, under, (w - under.w) / 2, 0.02 * s + under.a);
            if (icon) return b;
            return beside([operand(items[i - 1]) ? 0.12 * s : 0, b], [0.14 * s, body(i, s)]);
          }
          case 'diff': {
            const e = deep ? smaller(s, INNER_FRAC) : s, p = smaller(e, SCRIPT);
            const order = (editing) => (c.n === undefined || (icon && !editing) ? [] : [[0.05 * s, row(c.n, p, editing ? next(i, 'n') : null, true), -0.4 * e]]);
            const v = variable(i, e, true);
            const frac = fraction(beside([0, text('d', e, 'ink', true)], ...order(false)), beside([0, text('d', e, 'ink', true)], [0, v], ...order(true)), e, s);
            return beside([0, frac], [0.1 * s, body(i, s)]);
          }
          case 'int': {
            const x = slot(i, 'x', s), v = variable(i, s, deep);
            return beside([0, integral(x, c.lo && slot(i, 'lo', smaller(s, SCRIPT), true), c.hi && slot(i, 'hi', smaller(s, SCRIPT), true), s)],
              [0.06 * s, x], [0.1 * s, text('d', s, 'ink', true)], [0.02 * s, v]);
          }
          case 'group': return wrap(c.l, row(c.x, s, null, deep), c.r, s);
          case 'sep': { const b = beside([(c.v === ',' ? 0.28 : 0.04) * s, text(c.v, s, st.op)]); if (i < n - 1) b.w += 0.26 * s; return b; }
          case 'text': return text(c.v, s);
          default: throw new TypeError('Unknown item ' + c.t);
        }
      }
      // Тело lim и d/dx: сумма без скобок читалась бы иначе
      const body = (i, s1) => { const x = slot(i, 'x', s1); return isSum(items[i].x) ? wrap('(', x, ')', s1) : x; };

      // Пустые места, которые в дереве не записаны
      for (let i = 0; i <= n; i++) {
        const c = items[i], before = items[i - 1];
        const here = i === pos;
        if (!n || (before === '(' && c === ')') || (isPostfixAt(i) && F.baseStart(items, i) < 0)) holes[i] = hole(s, here);
        else if (here && act && act.from === act.to && (!i || before === '(' || OPERATORS.has(before)) &&
          (i === n || c === ')' || (OPERATORS.has(c) && c !== '-' && c !== '+'))) holes[i] = hole(s, true);
      }
      function isPostfixAt(i) { return isStructure(items[i]) && F.POSTFIX.has(items[i].t); }

      (function build(from, to) {
        for (let i = from; i < to; i++) {
          if (items[i] !== '(') { boxes[i] = items[i] === ')' ? bracketAt(')', extent(i, i)) : item(i); continue; }
          const end = Math.min(pairs[i], to);
          build(i + 1, end);
          const inner = extent(i + 1, end);
          boxes[i] = bracketAt('(', inner);
          if (end < to) boxes[end] = bracketAt(')', inner);
          i = end;
        }
      })(0, n);
      function bracketAt(sign, inner) { return bracket(sign, half(inner, s), s); }

      const out = box(0, ASC * s, DESC * s);
      let x = 0, run = null, left = 0;
      for (let i = 0; i <= n; i++) {
        const empty = holes[i];
        const loose = act && !holes[pos]; // поля и пунктир вокруг операнда; у пустого места своя рамка
        if (loose && i === act.from) { left = x; x += ACTIVE; }
        const mark = x;
        if (empty) { add(out, empty, x); x += empty.w; }
        if (where && editable) out.carets.push({ path: where, pos: i, x: empty ? mark + empty.w / 2 : mark, y: 0, a: ASC * s, d: DESC * s });
        if (i === pos) {
          const alone = !act || act.from === act.to;
          const dx = empty ? 0 : alone || (i > act.from && i < act.to) ? -CARET / 2 : i === act.to ? 0 : -CARET;
          out.ops.push({ k: 'caret', x: mark + dx, y: -ASC * s, h: (ASC + DESC) * s });
        }
        if (loose && i === act.to) {
          x += ACTIVE;
          const y = extent(act.from, act.to).d - 0.5;
          if (act.to > act.from) out.ops.push(path([['M', left, y], ['L', x, y]], 1, 'ink', { dash: '2 2' }));
        }
        if (i === n) break;
        const b = boxes[i];
        if (F.isNumeral(items[i]) && run && F.isNumeral(items[i - 1]) && !empty) run.v += SIGN[items[i]] || items[i]; // число одним куском
        else {
          add(out, b, x);
          run = F.isNumeral(items[i]) ? out.ops.at(-1) : null;
        }
        x += b.w;
      }
      out.w = x;
      return out;
    }

    // e — размер шрифта внутри дроби, s — снаружи: черта стоит на оси наружной строки
    function fraction(num, den, e, s) {
      const over = 0.15 * e, margin = 0.05 * e, y = -AXIS * s;
      const w = Math.max(num.w, den.w) + 2 * over, b = box(w + 2 * margin);
      add(b, num, margin + (w - num.w) / 2, y - st.up * e - num.d);
      add(b, den, margin + (w - den.w) / 2, y + st.down * e + den.a);
      b.ops.push({ k: 'bar', x: margin, y, w, h: st.thick * e, c: st.line });
      return b;
    }

    function root(index, x, s) {
      const pen = st.thick * s, top = -(x.a + 0.12 * s), bottom = x.d - 0.04 * s;
      const hook = bottom - Math.min(0.5 * (bottom - top), 0.75 * s);
      const lead = index ? Math.max(0, index.w - 0.3 * s) : 0;
      const b = box(0, -top + pen, x.d);
      const X = (k) => lead + (0.06 + k) * s, inner = X(0.72);
      if (index) add(b, index, X(0) + 0.3 * s - Math.max(index.w, 0.3 * s), Math.min(hook - 0.12 * s - index.d, -0.2 * s));
      add(b, x, inner);
      b.w = inner + x.w + 0.1 * s;
      b.ops.push(path([['M', X(0), hook + pen * 0.2], ['L', X(0.13), hook], ['L', X(0.32), bottom - pen / 2], ['L', X(0.62), top], ['L', b.w - 0.02 * s, top]], pen, st.line, { cap: st.round ? 'round' : 'butt', join: st.round ? 'round' : 'miter' }));
      return b;
    }

    function integral(x, lo, hi, s) {
      const h = Math.max(half(x, s), 0.72 * s) + (lo ? 0.2 * s : 0), mid = -AXIS * s, pen = st.pen * s;
      const w = 0.66 * s, c = w / 2, b = box(w, h - mid, h + mid);
      const top = mid - h + pen / 2, bottom = mid + h - pen / 2;
      b.ops.push(path([['M', w - pen / 2, top + 0.1 * s], ['C', w - 0.12 * s, top - 0.05 * s, c + 0.13 * s, top - 0.09 * s, c + 0.08 * s, top + 0.34 * s],
        ['L', c - 0.08 * s, bottom - 0.34 * s], ['C', c - 0.13 * s, bottom + 0.09 * s, 0.12 * s, bottom + 0.05 * s, pen / 2, bottom - 0.1 * s]], pen, 'ink', { cap: 'round' }));
      if (!lo) return b;
      add(b, hi, w + 0.08 * s, Math.min(top + hi.a * 0.55, mid - 0.06 * s - hi.d));
      add(b, lo, w - 0.08 * s, Math.max(bottom - lo.d * 0.2, mid + 0.06 * s + lo.a));
      b.w = Math.max(w + 0.08 * s + hi.w, w - 0.08 * s + lo.w);
      return b;
    }

    // ---- Строки системы ----
    const out = box();
    out.lines = [];
    let y = 0;
    const inset = rows.length > 1 ? 0.48 * base : 0;
    rows.forEach((items, i) => {
      const b = row(items, base, editable ? [i] : null, false);
      if (i) y += b.a + 0.54 * base;
      add(out, b, inset, y);
      out.lines.push({ left: inset, right: inset + b.w, top: y - b.a, bottom: y + b.d });
      out.w = Math.max(out.w, inset + b.w);
      y += b.d;
    });
    if (rows.length > 1) {
      const lift = 0.15 * base;
      out.ops.unshift(path(brace((x) => x - lift, 0.31 * base, -out.a - lift + 1, out.d - 1.5 * lift, 1), 2, 'brace'));
    }
    const caret = out.ops.find((op) => op.k === 'caret') || null;
    return Object.assign(out, { caret, base });
  }

  function hit(b, x, y) {
    const away = (v, lo, hi) => Math.max(lo - v, 0, v - hi);
    const list = b.lines.map((l) => away(y, l.top, l.bottom));
    const i = list.indexOf(Math.min(...list)), line = b.lines[i];
    const own = b.carets.filter((c) => c.path[0] === i);
    const outer = own.filter((c) => c.path.length === 1);
    if (x <= line.left) return place(outer[0]);
    if (x >= line.right) return place(outer.at(-1));
    let best = null, score = Infinity;
    for (const c of own) {
      const far = Math.abs(x - c.x) + 3 * away(y, c.y - c.a, c.y + c.d);
      if (far < score - 1e-9) { best = c; score = far; }
    }
    return place(best);
  }
  const place = (c) => ({ path: [...c.path], pos: c.pos });

  Calc.ui.layout = Object.assign(layout, { hit, MODES, ASC, DESC, AXIS });
})();
