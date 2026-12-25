'use strict';
// Рисунки клавиш, вкладок и панели: имя → строка <svg>. DOM здесь нет.
//
//   icons.key(name)      рисунок клавиши; неизвестное имя рисуется как надпись (sin, 7, abc),
//                        имя с @ — надпись покрупнее (@y)
//   icons.tab(name)      рисунок вкладки        icons.sign(name)   значок панели, шапки, кнопки очистки
//
// Координаты сняты со скриншотов: единица это 1/3 CSS px, (0, 0) — середина клавиши. Так рисунок сверяется
// с оригиналом числами. Цвет берётся у кнопки; серо-чёрные рисунки (дробь, корень, log) помечены классом soft.
(function () {
  // ---- Детали ----
  const text = (v, x, y, size, more = '') => `<text x="${x}" y="${y}" font-size="${size}"${more}>${v}</text>`;
  const it = (v, x, y, size) => text(v, x, y, size, ' font-style="italic"');
  const path = (d, w = 6, more = '') => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}"${more}/>`;
  const line = (x1, y1, x2, y2, w = 6, more) => path(`M${x1} ${y1}L${x2} ${y2}`, w, more);
  const ROUND = ' stroke-linecap="round" stroke-linejoin="round"';
  const n = (v) => Math.round(v * 100) / 100;

  // Пустое место: прямоугольник из точек 3×3, края включены, по углам всегда точка
  function box(x1, y1, x2, y2) {
    const side = (d, length) => {
      const gap = (length - 3) / Math.round((length - 3) / 5.7) - 3;
      return path(d, 3, ` stroke-dasharray="3 ${n(gap)}" class="dots"`);
    };
    const w = x2 - x1, h = y2 - y1;
    return side(`M${x1} ${y1 + 1.5}H${x2}`, w) + side(`M${x1} ${y2 - 1.5}H${x2}`, w)
      + side(`M${x1 + 1.5} ${y1}V${y2}`, h) + side(`M${x2 - 1.5} ${y1}V${y2}`, h);
  }
  // Круглая скобка в заданных границах; левая, если r > l
  function paren(l, y1, r, y2, w = 5.6) {
    const s = Math.sign(r - l), end = r - 1.5 * s, c = n((l + s * w / 2 - 0.25 * end) / 0.75), h = y2 - y1;
    return path(`M${end} ${y1 + 1.5}C${c} ${n(y1 + 0.32 * h)} ${c} ${n(y2 - 0.32 * h)} ${end} ${y2 - 1.5}`, w);
  }
  const parens = (l, y1, r, y2, w = 15, pen) => paren(l, y1, l + w, y2, pen) + paren(r, y1, r - w, y2, pen);
  const integral = (x1, y1, x2, y2) => {
    const w = x2 - x1, h = y2 - y1;
    return path(`M${x2 - 1} ${y1 + 3.6}C${n(x2 - 0.3 * w)} ${n(y1 + 0.5)} ${n(x1 + 0.62 * w)} ${n(y1 + 0.02 * h)} ${n(x1 + 0.57 * w)} ${n(y1 + 0.24 * h)}`
      + `L${n(x1 + 0.44 * w)} ${n(y2 - 0.24 * h)}C${n(x1 + 0.38 * w)} ${n(y2 - 0.02 * h)} ${n(x1 + 0.3 * w)} ${n(y2 - 0.5)} ${x1 + 1} ${y2 - 3.6}`, 4.6);
  };
  const sigma = (x1, y1, x2, y2, w) => path(`M${x2} ${y1 + w / 2}H${x1 + 5}L${n(x1 + 0.55 * (x2 - x1))} ${n((y1 + y2) / 2)}L${x1 + 5} ${y2 - w / 2}H${x2}`, w);
  const infinity = (cx, cy, w, h, pen) => {
    const a = (w - pen) / 2, b = (h - pen) / 2;
    return path(`M${cx} ${cy}C${n(cx + 0.3 * a)} ${n(cy - 0.7 * b)} ${n(cx + 0.42 * a)} ${cy - b} ${n(cx + 0.6 * a)} ${cy - b}A${n(0.4 * a)} ${b} 0 0 1 ${n(cx + 0.6 * a)} ${cy + b}`
      + `C${n(cx + 0.42 * a)} ${cy + b} ${n(cx + 0.3 * a)} ${n(cy + 0.7 * b)} ${cx} ${cy}C${n(cx - 0.3 * a)} ${n(cy - 0.7 * b)} ${n(cx - 0.42 * a)} ${cy - b} ${n(cx - 0.6 * a)} ${cy - b}`
      + `A${n(0.4 * a)} ${b} 0 0 0 ${n(cx - 0.6 * a)} ${cy + b}C${n(cx - 0.42 * a)} ${cy + b} ${n(cx - 0.3 * a)} ${n(cy + 0.7 * b)} ${cx} ${cy}Z`, pen);
  };
  const root = (dx = 0) => path(`M${dx - 47} 2.5H${dx - 37}L${dx - 27.5} 34L${dx - 7} -34.5H${dx + 48}`, 5.6, ' stroke-miterlimit="2"') + box(dx, -11, dx + 43, 31);
  const word = (v, y = 17.7) => text(v, 0, y, 52);
  const big = (v, y = 20.5) => text(v, 0, y, 60);
  const matrix = box(-32, -33, -1, -2) + box(-32, 3, -1, 34) + box(5, -33, 36, -2) + box(5, 3, 36, 34);
  const over = (a, b) => text(a, 0, -10, 46) + line(-20, 0, 20, 0, 5) + text(b, 0, 42, 46);
  const lim = (dx, sign = '') => text('lim', dx + 1, -2, 49) + box(dx - 51, 9, dx - 20, 40) + box(dx + 21, 9, dx + 52, 40)
    + path(`M${dx - 15} 24.5H${dx + 15}M${dx + 7} 15.5L${dx + 15.5} 24.5L${dx + 7} 33.5`, 3.6) + sign;

  // ---- Клавиши ----
  const INK = {
    paren: parens(-51, -34, 48, 32) + box(-25, -25, 23, 23),
    '(': paren(-7, -31, 8, 31), ')': paren(7, -31, -8, 31),
    '>': path('M-11 -10.3L10.5 0.8L-11 11.9', 5), '<': path('M11 -10.3L-10.5 0.8L11 11.9', 5),
    '≥': path('M-11 -16.3L10.5 -5.8L-11 4.7M-12 16H12', 5), '≤': path('M11 -16.3L-10.5 -5.8L11 4.7M-12 16H12', 5),
    '÷': line(-15, 0, 15, 0, 5.4) + '<circle cy="-12.4" r="3.7"/><circle cy="11.6" r="3.7"/>',
    '×': path('M-11.5 -11.5L11.5 12.5M11.5 -11.5L-11.5 12.5', 5.4),
    '−': line(-12.5, -1.4, 13, -1.4, 5), '+': path('M-14.5 0.5H15M0.3 -15V16', 5.2), '=': path('M-12.5 -6.4H13M-12.5 6H13', 4.8),
    ',': big(',', 19.5), π: big('π'), '!': word('!'), e: word('e'), i: word('i'), z: word('z'),
    'π/2': over('π', 2), 'π/3': over('π', 3), 'π/4': over('π', 4), 'π/6': over('π', 6), '2π': big('2π'),
    'f(x)': word('f(x)'), 'f(x,y)': word('f(x,y)'),
    list: box(-56, -17, -31, 20) + text(',', -23, 18, 54) + box(-14, -17, 11, 20) + text(',', 19, 18, 54) + box(28, -17, 54, 20),
    'f2': box(-62, -19, -36, 18) + paren(-31, -30, -17, 27, 5) + box(-14, -19, 11, 18) + text(',', 16, 18, 48) + box(22, -19, 48, 18) + paren(65, -30, 51, 27, 5),
    '∞': infinity(1, 4.5, 56, 33, 5.6),
    'int-v': integral(-68, -29, -42, 23) + box(-40, -17, -8, 20) + it('d', 11.5, 17.5, 49) + box(31, -17, 62, 20),
    'int-ab': integral(-71, -29, -44, 23) + box(-39, -45, -18, -25) + box(-39, -17, -7, 20) + box(-39, 29, -18, 48) + it('d', 12.5, 17.5, 49) + box(33, -17, 65, 20),
    dx: it('dx', 0, 20.5, 52), dy: it('dy', 1, 20.5, 52),
  };
  const SOFT = {
    frac: line(-28, 0, 32, 0) + box(-16, -48, 20, -11) + box(-16, 11, 20, 48),
    mixed: box(-46, -21, -4, 21) + line(3, 0, 47, 0) + box(9, -41, 40, -10) + box(9, 10, 40, 41),
    sqrt: root(), cbrt: root(6) + text('3', -34, -11, 34), root: root(9) + box(-52, -37, -21, -6),
    sq: box(-25, -25, 23, 23) + text('2', 38, -17.5, 34), cube: box(-25, -25, 23, 23) + text('3', 38, -17.5, 34),
    pow: box(-31, -19, 17, 29) + box(23, -43, 48, -18),
    abs: line(-33, -34, -33, 31) + box(-19, -20, 17, 17) + line(31, -34, 31, 31),
    sub: box(-43, -33, 5, 15) + box(13, 3, 44, 34),
    log10: text('log', -25, 11.5, 52) + text('10', 34.5, 32, 39), log2: text('log', -17, 11.5, 52) + text('2', 37.5, 32, 39),
    log: text('log', -22, 11.5, 52) + box(17, 0, 54, 37),
    A: text('A', -23.5, 20, 62) + box(3, -42, 40, -6) + box(3, 6, 40, 42),
    P: box(-64, -9, -28, 28) + text('P', 1, 14, 62) + box(26, -9, 62, 28), C: box(-63, -9, -26, 28) + text('C', 2, 14.5, 62) + box(27, -9, 64, 28),
    binom: parens(-48, -34, 48, 31) + box(-19, -42, 19, -5) + box(-19, 6, 19, 43),
    'f1': box(-57, -19, -20, 18) + paren(-13, -27, 0, 23, 5) + box(2, -19, 38, 18) + paren(57, -27, 45, 23, 5),
    conj: line(-19, -20, 20, -20) + text('z', 0.5, 25, 62),
    matrix: path('M-32 -42H-43V43H-32M36 -42H47V43H36') + matrix, det: line(-43, -45, -43, 46) + line(47, -45, 47, 46) + matrix,
    deg: box(-29, -7, 8, 30) + '<circle cx="20" cy="-15.5" r="7.7" fill="none" stroke="currentColor" stroke-width="4.6"/>',
    'deg-m': box(-47, -8, -18, 33) + '<ellipse cx="-7.5" cy="-17.5" rx="8.8" ry="11.3" fill="none" stroke="currentColor" stroke-width="4.8"/>' + box(7, -8, 36, 33) + path('M42.5 -4L46.5 -31', 6.6),
    'deg-s': box(-60, -8, -40, 23) + '<circle cx="-30.5" cy="-15" r="7.8" fill="none" stroke="currentColor" stroke-width="4.4"/>' + box(-18, -8, 2, 23) + path('M7.5 -5L11 -25M47.5 -5L51 -25M57 -5L60.5 -25', 6.2) + box(21, -8, 41, 23),
    lim: lim(0), 'lim+': lim(-9, path('M44 0H66M55 -11V11', 4.6)), 'lim-': lim(-9, line(48, -1, 62, -1, 4.6)),
    diff: line(-59, 0, 12, 0) + it('d', -22, -11.5, 46) + it('dx', -23, 44.5, 46) + box(23, -20, 60, 17),
    'diff-v': line(-57, 0, 15, 0) + it('d', -17, -10.5, 46) + it('d', -45, 45.5, 46) + box(-24, 12, 12, 48) + box(23, -17, 60, 20),
    'diff-n': line(-66, 0, 26, 0) + it('d', -27, -10.5, 46) + it('d', -53, 45.5, 46) + box(-35, 12, 1, 48) + box(6, 5, 26, 26) + box(32, -17, 68, 20),
    int: integral(-58, -28, -33, 22) + box(-28, -20, 9, 17) + it('dx', 36.5, 15, 46),
    'dy/dx': line(-33, 2, 34, 2) + it('dy', -0.5, -11.5, 48) + it('dx', -1, 47.5, 46),
    an: text('a', -13.5, 9, 67) + text('n', 18.5, 25, 44),
    seq: box(-65, -16, -40, 20) + text(',', -32, 18, 48) + box(-26, -16, -1, 20) + text(',', 7, 18, 48) + box(13, -16, 38, 20) + text('…', 55, 20.5, 40),
    sum: box(-22, -51, -2, -31) + sigma(-31, -22, 3, 22, 4.8) + box(12, -14, 43, 17) + box(-42, 31, -22, 51) + path('M-16 38H-5M-16 43.5H-5', 3) + box(0, 31, 20, 51),
    "y'": it('y', 0, 15, 69) + path('M24.5 -11L30.5 -31', 5),
  };

  // ---- Вкладки: надписи в две строки ----
  const tab = (v, x, y, size = 37.6) => text(v, x, y, size, ' font-weight="500"');
  const TABS = {
    main: path('M-31.5 -19H-8.5M-20 -30.5V-7.5M7.5 -19H30.5M-28.5 12.5L-12.5 28.5M-12.5 12.5L-28.5 28.5M7.5 20.5H30.5', 5, ROUND) + '<circle cx="19" cy="12" r="3"/><circle cx="19" cy="29" r="3"/>',
    functions: tab('f(x)', -25, -8) + tab('e', 35.5, -8) + tab('log', -24, 28) + tab('ln', 40, 28),
    trig: tab('sin cos', 0, -5.5) + tab('tan cot', -1, 31.5),
    calculus: tab('lim', -30.5, -8.5, 34) + tab('dx', 33, -8.5, 34) + integral(-55, -2, -36, 37) + sigma(-25, 0, 0, 32, 4.4) + infinity(32, 19.5, 42, 25, 4.4),
    letters: tab('abc', 0, 15, 46),
  };

  // ---- Панель и шапка ----
  const gear = (() => { // восемь зубцов
    const out = [];
    for (let i = 0; i < 8; i++) {
      for (const [r, a] of [[20.5, -15], [27, -9.5], [27, 9.5], [20.5, 15]]) {
        const t = (i * 45 + a) * Math.PI / 180;
        out.push(`${n(r * Math.sin(t))} ${n(-r * Math.cos(t))}`);
      }
    }
    return path(`M${out.join('L')}Z`, 5.6, ROUND) + '<circle r="8.4" fill="none" stroke="currentColor" stroke-width="5.6"/>';
  })();
  const SIGNS = {
    history: path('M-22.7 -25V-10.8H-8', 6.2, ROUND) + path('M-21.6 -11A24 24 0 1 1 -21.3 14.6', 6.2, ROUND) + path('M0.5 -6V3.5L6.2 9', 6.2, ROUND),
    left: path('M20 0H-20M-3 -17L-20 0L-3 17', 5.8, ROUND), right: path('M-20 0H20M3 -17L20 0L3 17', 5.8, ROUND),
    enter: path('M11 -20H25.5V2.7', 6, ' stroke-linecap="round"') + path('M25.5 2.7H-25M-8.5 -14.4L-25 2.7L-8.5 19.8', 6, ROUND),
    backspace: path('M-8 -20H17Q26 -20 26 -11V11Q26 20 17 20H-8Q-11.5 20 -14 17L-23.6 4.4Q-26.6 0 -23.6 -4.4L-14 -17Q-11.5 -20 -8 -20Z', 6) + path('M-5.5 -8.5L11.5 8.5M11.5 -8.5L-5.5 8.5', 6, ROUND),
    clear: '<circle r="22.5"/><path d="M-9.5 -9.5L9.5 9.5M9.5 -9.5L-9.5 9.5" class="cross"/>',
    wipe: '<circle r="23" fill="none" stroke="currentColor" stroke-width="6"/>' + path('M-8.5 -8.5L8.5 8.5M8.5 -8.5L-8.5 8.5', 6, ROUND),
    cross: path('M-12 -12L12 12M12 -12L-12 12', 5, ROUND),
    plus: path('M-15 0H15M0 -15V15', 5.8, ROUND),
    swap: path('M-10 -22V22M-20 12L-10 22L0 12M10 22V-22M0 -12L10 -22L20 -12', 5.6, ROUND),
    down: path('M-11 -5.5L0 5.5L11 -5.5', 5.4, ROUND),
    check: path('M-17 1L-5.5 12.5L17 -11', 6, ROUND),
    shift: path('M0 -22L22 1H11V20H-11V1H-22Z', 6, ROUND),
    gear,
    menu: path('M-20 -13H20M-20 0H20M-20 13H20', 5.8, ROUND),
    calculator: '<rect x="-20" y="-25" width="40" height="50" rx="7" fill="none" stroke="currentColor" stroke-width="5.6"/>' + path('M-9 -12.5H9', 5.6, ROUND)
      + [1.5, 12.5].flatMap((y) => [-9.5, 0, 9.5].map((x) => `<circle cx="${x}" cy="${y}" r="3.1"/>`)).join(''),
    graphs: path('M-22 -24V22H24', 5.6, ROUND) + path('M-12 -14C-8 18 6 18 20 -20', 5.6, ROUND),
    minus: path('M-15 0H15', 5.8, ROUND), home: path('M-21 -1L0 -21L21 -1M-14 -6V19H14V-6', 5.4, ROUND), fit: path('M-21 -9V-21H-9M9 -21H21V-9M21 9V21H9M-9 21H-21V9', 5.4, ROUND),
    image: '<rect x="-23" y="-19" width="46" height="38" rx="6" fill="none" stroke="currentColor" stroke-width="5"/><circle cx="-9" cy="-6" r="4"/>' + path('M-20 14L-6 2L3 9L11 1L21 10', 4.6, ROUND),
    dots: '<circle cx="-15" r="4.4"/><circle r="4.4"/><circle cx="15" r="4.4"/>', play: path('M-9 -15L15 0L-9 15Z', 5, ROUND), pause: path('M-8 -14V14M8 -14V14', 6.4, ROUND),
    prices: path('M-23 -18Q-23 -23 -18 -23H-1.5Q0.5 -23 2 -21.5L22 -1.5Q24.5 1 22 3.5L3.5 22Q1 24.5 -1.5 22L-21.5 2Q-23 0.5 -23 -1.5Z', 5.6, ROUND) + '<circle cx="-11" cy="-11" r="4"/>',
    converter: path('M-22 -10H22M12 -20L22 -10L12 0M22 11H-22M-12 1L-22 11L-12 21', 5.6, ROUND),
    currency: '<circle r="25" fill="none" stroke="currentColor" stroke-width="5.4"/>' + path('M-5 14V-13H3A7.5 7.5 0 0 1 3 2H-10M-10 8.5H3', 5, ROUND),
    screens: '<rect x="-25" y="-22" width="50" height="34" rx="6" fill="none" stroke="currentColor" stroke-width="5.6"/>' + path('M0 14V22M-12 23.5H12', 5.6, ROUND),
    lock: '<rect x="-17" y="-3" width="34" height="26" rx="5" fill="none" stroke="currentColor" stroke-width="5"/>' + path('M-10.5 -4V-12.5A10.5 10.5 0 0 1 10.5 -12.5V-4', 5, ROUND),
    unlock: '<rect x="-17" y="-3" width="34" height="26" rx="5" fill="none" stroke="currentColor" stroke-width="5"/>' + path('M-10.5 -4V-14A10.5 10.5 0 0 1 9.5 -18', 5, ROUND),
    turn: path('M21 0A21 21 0 1 1 13.5 -16', 5.2, ROUND) + path('M14.5 -26V-15.5H4', 5.2, ROUND),
    copy: '<rect x="-9" y="-9" width="31" height="31" rx="6" fill="none" stroke="currentColor" stroke-width="5"/>' + path('M-16 9H-17A5 5 0 0 1 -22 4V-17A5 5 0 0 1 -17 -22H4A5 5 0 0 1 9 -17V-16', 5, ROUND),
  };

  const svg = (w, h, inner, className) =>
    `<svg class="icon ${className}" width="${n(w / 3)}" height="${n(h / 3)}" viewBox="${-w / 2} ${-h / 2} ${w} ${h}" aria-hidden="true" focusable="false">${inner}</svg>`;
  function key(name) {
    if (name[0] === '@') return svg(176, 160, big(name.slice(1)), '');
    if (Object.hasOwn(SOFT, name)) return svg(176, 160, SOFT[name], 'soft');
    return svg(176, 160, Object.hasOwn(INK, name) ? INK[name] : /^\d$|^%$/.test(name) ? big(name) : word(name), '');
  }

  Calc.ui.icons = {
    key,
    tab: (name) => svg(180, 90, TABS[name], ''),
    sign: (name) => svg(90, 90, SIGNS[name], ''),
    has: (name) => Object.hasOwn(SOFT, name) || Object.hasOwn(INK, name) || Object.hasOwn(SIGNS, name),
  };
})();
