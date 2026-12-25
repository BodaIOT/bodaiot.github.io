'use strict';
// Раздел «Графики» без экрана: что значит набранная строка, список, ползунки, поле, сохранение. Линии считает graphs-curve.js,
// точки пересечения graphs-points.js. DOM и библиотеки рисования здесь нет.
//
//   read(rows, angle)       строка списка (rows редактора) → { state: 'empty' | 'error' | 'ok', error, … }; error — ключ graphs.errors
//     kind   'fx'     y = f(x)                  f — AST
//            'gy'     x = g(y)                  g — AST
//            'xs'     уравнение с одним x: вертикальные прямые в его корнях      'ys'  то же с одним y
//            'curve'  прочие уравнения с x и y                                    'point' точка (px; py)
//     F      левая часть минус правая: по ней проверяется каждая найденная точка
//     zero   то же без лишних квадратов и модулей: (x − y)² = 0 не меняет знак, а x − y меняет
//     region { op, strict } у неравенства: закрашено F op 0; тогда kind — вид его границы
//     letters буквы, кроме x и y: у каждой ползунок        free — точку можно таскать: обе координаты просто числа
//   fix(model, values)      подставить значения ползунков: тот же вид, но без букв. Углы в радианах уже после read
//   value(text), text(v)    число ползунка из набранного (undefined — не число); число для показа, знак дроби по языку
//   start(), clean(saved)   пустой список; починить прочитанное из хранилища
//   restore(before, now)    «Вернуть» после удаления: удалённое на прежних местах, а сделанное с тех пор остаётся
//   letters(items, angle)   все буквы видимых и скрытых формул по алфавиту
//   slider(), limit(s)      ползунок по умолчанию; привести значение к границам и шагу
//   view, move, zoom …      поле: { x, y, sx, sy } — центр и сколько px в единице
//   step(scale)             шаг сетки { major, minor }; ticks(lo, hi, step)
//   fromInput(rows, angle)  из калькулятора: какие формулы построить; пусто — строить нечего
//
// Библиотека рисования формул не видит: она получает только готовые точки, посчитанные core.numeric.
(function () {
  const { ast: A, numeric } = Calc.core;
  const F = Calc.editor.formula;
  const MOST = 20, COLORS = 8, SLIDERS = 30, LONGEST = 400; // формул в списке; цветов; букв; элементов в одной формуле
  const X = A.sym('x'), Y = A.sym('y'), ZERO = A.num(0);
  const has = (a, name) => A.freeVars(a).includes(name);

  // Подставить вместо букв выражения; связанные переменные интегралов и пределов не трогаются
  function put(a, values) {
    if (a.t === 'sym') { const k = A.key(a); return Object.hasOwn(values, k) ? values[k] : a; }
    if (a.t === 'int' || a.t === 'lim') {
      const inner = { ...values };
      delete inner[A.key(a.v)];
      if (a.t === 'lim') return { ...a, x: put(a.x, inner), to: put(a.to, values) };
      return { ...a, x: put(a.x, inner), ...(a.lo && { lo: put(a.lo, values), hi: put(a.hi, values) }) };
    }
    return A.map(a, (c) => put(c, values));
  }
  // d/dx выражения от x нельзя считать после подстановки: сначала раскрываем производную
  function open(a) {
    if (a.t !== 'diff') return a.t === 'int' || a.t === 'lim' ? a : A.map(a, open);
    let out = open(a.x);
    const n = A.rational(a.n);
    if (!n || n.q !== 1n || n.p < 0n || n.p > 10n) return a;
    for (let i = 0n; out && i < n.p; i++) out = numeric.derivative(out, A.key(a.v));
    return out ?? a;
  }

  const bad = (error) => ({ state: 'error', error });
  const isZero = (a) => a.t === 'num' && Number(a.v) === 0;
  const minus = (l, r) => (isZero(r) ? l : isZero(l) ? A.neg(r) : A.sub(l, r));

  // Корни те же, а знак меняется: у квадрата, модуля и корня берём то, что внутри
  function peel(a) {
    if (a.t === 'neg' || a.t === 'abs' || a.t === 'root') return peel(a.x);
    if (a.t === 'pow' && !A.freeVars(a.n).length && numeric.value(a.n) > 0) return peel(a.x);
    if (a.t === 'mul') return A.mul(...a.args.filter((x) => A.freeVars(x).length || numeric.value(x) === 0).map(peel));
    return a;
  }

  // Линейно по переменной с постоянным множителем: 2x + 3y = 6 → y = …
  function solveFor(f, name) {
    const d = numeric.derivative(f, name);
    if (!d || has(d, 'x') || has(d, 'y') || A.some(f, (n) => ['abs', 'sign', 'fact'].includes(n.t === 'fn' ? n.name : n.t) && has(n, name))) return null;
    return { k: d, rest: put(f, { [name]: ZERO }) };
  }

  // Точка: (1; 2). Скобка открывает строку и закрывает её, внутри ровно одна точка с запятой
  function pointOf(row) {
    if (row[0] !== '(' || row.filter((c) => c === ';').length !== 1) return null;
    const last = row.at(-1) === ')' && F.pairs(row)[0] === row.length - 1, at = row.indexOf(';');
    const parts = [row.slice(1, at), row.slice(at + 1, last ? -1 : undefined)].map((r) => F.read([r]));
    if (parts.some((p) => p.state !== 'ready' || p.ast.t === 'rel')) return bad('incomplete');
    return parts.map((p) => p.ast);
  }
  // f(x) = x², y(x) = x²: имя функции не буква-ползунок
  function named(row) {
    const called = ['f', 'g', 'h', 'F', 'G', 'H', 'y'].includes(row[0]) && row[1] === '(' && row[2] === 'x' && row[3] === ')' && row[4] === '=';
    return called ? ['y', ...row.slice(4)] : row;
  }
  const simple = (a) => a.t === 'num' || (a.t === 'neg' && a.x.t === 'num');

  function read(rows, angle = 'rad') {
    const row = rows[0];
    if (!row.length) return { state: 'empty' };
    if (row.includes(';')) {
      const p = pointOf(row);
      if (!p) return bad('point');
      if (p.state) return p;
      if (p.some((a) => has(a, 'x') || has(a, 'y'))) return bad('pointLetters');
      const [px, py] = p.map((a) => (angle === 'deg' ? A.toRadians(a) : a));
      return { state: 'ok', kind: 'point', px, py, free: p.every(simple), letters: letterList([px, py]) };
    }
    const { state, ast } = F.read([named(row)]);
    if (state !== 'ready') return bad(state === 'unsupported' ? 'unsupported' : 'incomplete');
    if (A.some(ast, (n) => n.t === 'lim' || (n.t === 'int' && n.lo === undefined))) return bad('calculus');
    return classify(ast, angle);
  }
  function classify(source, angle = 'rad') {
    const ast = open(angle === 'deg' ? A.toRadians(source) : source);
    if (A.some(ast, (n) => n.t === 'diff')) return bad('calculus'); // порядок не число или больше десятого
    const relation = ast.t === 'rel';
    if (!relation && has(ast, 'y')) return bad('noEquals');
    const l = relation ? ast.l : Y, r = relation ? ast.r : ast, op = relation ? ast.op : '=';
    const f = minus(l, r), zero = isZero(r) ? peel(l) : isZero(l) ? peel(r) : f;
    const out = { state: 'ok', F: f, zero, letters: letterList([f]), rel: relation ? source : A.rel('=', Y, source) };
    if (op !== '=') out.region = { op, strict: op === '<' || op === '>' };
    if (!has(f, 'x') && !has(f, 'y')) return bad('noXY');
    if (l.t === 'sym' && A.key(l) === 'y' && !has(r, 'y')) return { ...out, kind: 'fx', f: r, k: A.num(1) };
    if (r.t === 'sym' && A.key(r) === 'y' && !has(l, 'y')) return { ...out, kind: 'fx', f: l, k: A.num(-1) };
    if (l.t === 'sym' && A.key(l) === 'x' && !has(r, 'x')) return { ...out, kind: 'gy', g: r, k: A.num(1) };
    if (r.t === 'sym' && A.key(r) === 'x' && !has(l, 'x')) return { ...out, kind: 'gy', g: l, k: A.num(-1) };
    if (!has(f, 'y')) return { ...out, kind: 'xs' };
    if (!has(f, 'x')) return { ...out, kind: 'ys' };
    const byY = solveFor(f, 'y');
    if (byY) return { ...out, kind: 'fx', f: A.neg(A.div(byY.rest, byY.k)), k: byY.k };
    const byX = solveFor(f, 'x');
    if (byX) return { ...out, kind: 'gy', g: A.neg(A.div(byX.rest, byX.k)), k: byX.k };
    return { ...out, kind: 'curve' };
  }
  const letterList = (list) => [...new Set(list.flatMap(A.freeVars))].filter((k) => k !== 'x' && k !== 'y').sort();

  // Число double → AST той же записи, без потери цифр
  const literal = (v) => A.num(String(v));
  function fix(model, values = {}) {
    if (model.state !== 'ok') return model;
    const own = Object.fromEntries(model.letters.map((k) => [k, literal(values[k] ?? 1)]));
    const out = { ...model, letters: [] };
    for (const part of ['f', 'g', 'F', 'zero', 'k', 'px', 'py', 'rel']) if (out[part]) out[part] = put(out[part], own);
    if ((out.kind === 'fx' || out.kind === 'gy') && !numeric.value(out.k)) { // a·y = x при a = 0
      const gone = out.kind === 'fx' ? 'y' : 'x';
      for (const part of ['F', 'zero']) out[part] = put(out[part], { [gone]: ZERO });
      out.kind = gone === 'y' ? 'xs' : 'ys';
    }
    return out;
  }

  // ---- Числа на экране ----
  const UPPER = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  const power = (e) => `10${e < 0 ? '⁻' : ''}${[...String(Math.abs(e))].map((d) => UPPER[d]).join('')}`;
  const sign = (s) => s.replace('-', '−').replace('.', Calc.i18n.decimal);
  function text(v, digits = 7) {
    if (!Number.isFinite(v)) return v > 0 ? '∞' : v < 0 ? '−∞' : '—';
    if (v === 0) return '0';
    const size = Math.abs(v);
    if (size >= 1e7 || size < 1e-4) {
      const [m, e] = v.toExponential(Math.min(4, digits - 1)).split('e');
      return `${sign(String(Number(m)))}·${power(Number(e))}`;
    }
    const before = Math.max(1, Math.floor(Math.log10(size)) + 1);
    return sign(String(Number(v.toFixed(Math.max(0, Math.min(6, digits - before))))));
  }
  function value(s) {
    const n = Calc.tools.number.read(s);
    return n ? Number(n.n) / Number(n.d) : undefined;
  }

  // ---- Ползунки ----
  const SLIDER = { value: 1, min: -5, max: 5, step: 0.1 };
  const LARGE = 1e9, SMALL = 1e-9;
  const fits = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= LARGE;
  const places = (step) => Math.max(0, Math.min(12, (/e-(\d+)$/.exec(String(step))?.[1] | 0) + (String(step).split('e')[0].split('.')[1]?.length ?? 0)));
  function limit(s) {
    let { min, max, step } = { ...SLIDER, ...s }, v = s.value ?? SLIDER.value;
    if (min > max) [min, max] = [max, min];
    if (min === max) max = min + 1;
    step = Math.max(SMALL, Math.min(step, max - min));
    v = Math.min(max, Math.max(min, v));
    const n = Math.max(places(step), places(min));
    v = Math.min(max, Number((min + Math.round((v - min) / step) * step).toFixed(n)));
    return { value: v === 0 ? 0 : v, min, max, step };
  }
  const slider = () => ({ ...SLIDER });

  // ---- Список ----
  const start = () => ({ items: [], sliders: {}, view: null, tangent: null, area: null });
  const freeColor = (items) => {
    const count = Array.from({ length: COLORS }, (_, c) => items.filter((i) => i.color === c).length);
    return count.indexOf(Math.min(...count));
  };
  const sizeOf = (row) => row.reduce((n, c) => n + 1 + (typeof c === 'string' ? 0 : F.slots(c).reduce((m, k) => m + sizeOf(c[k]), 0)), 0);
  function restore(before, now) {
    const kept = new Map(now.items.map((i) => [i.id, i])), old = new Set(before.items.map((i) => i.id));
    const items = [...before.items.map((i) => kept.get(i.id) ?? i), ...now.items.filter((i) => !old.has(i.id))].slice(0, MOST);
    const known = (part) => (part && items.some((i) => i.id === part.id) ? part : null);
    return { items, sliders: { ...before.sliders, ...now.sliders }, view: now.items.length ? now.view : before.view, tangent: known(now.tangent ?? before.tangent), area: known(now.area ?? before.area) };
  }
  function clean(saved) {
    const out = start();
    if (!saved || typeof saved !== 'object') return out;
    const ids = new Set();
    for (const i of Array.isArray(saved.items) ? saved.items : []) {
      if (out.items.length >= MOST || !i || !F.valid(i.rows) || !i.rows[0].length || sizeOf(i.rows[0]) > LONGEST) continue;
      const id = Number.isSafeInteger(i.id) && i.id > 0 && !ids.has(i.id) ? i.id : Math.max(0, ...ids) + 1;
      ids.add(id);
      out.items.push({ id, rows: [i.rows[0]], color: Number.isInteger(i.color) && i.color >= 0 && i.color < COLORS ? i.color : freeColor(out.items), hidden: i.hidden === true });
    }
    for (const [k, s] of Object.entries(saved.sliders && typeof saved.sliders === 'object' ? saved.sliders : {}).slice(0, SLIDERS)) {
      if (/^\p{L}(_[\p{L}\d]+)?$/u.test(k) && s && [s.value, s.min, s.max, s.step].every(fits) && s.step > 0) out.sliders[k] = limit(s);
    }
    out.view = goodView(saved.view) ? pick(saved.view, ['x', 'y', 'sx', 'sy']) : null;
    const known = (id) => ids.has(id);
    if (known(saved.tangent?.id) && fits(saved.tangent.x)) out.tangent = pick(saved.tangent, ['id', 'x']);
    const area = saved.area;
    if (known(area?.id) && fits(area.from) && fits(area.to)) out.area = { ...pick(area, ['id', 'from', 'to']), other: known(area.other) && area.other !== area.id ? area.other : null };
    return out;
  }
  const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));
  const letters = (items, angle) => [...new Set(items.flatMap((i) => read(i.rows, angle).letters ?? []))].sort();

  // ---- Поле ----
  const TINY = 1e-6, HUGE = 1e7, FAR = 1e9; // px в единице и самый далёкий центр: дальше у double не хватает знаков
  const goodView = (v) => !!v && [v.x, v.y].every(fits) && [v.sx, v.sy].every((s) => fits(s) && s >= TINY && s <= HUGE);
  function limitView({ x, y, sx, sy }) {
    const s = (v) => Math.min(HUGE, Math.max(TINY, v)), c = (v) => Math.min(FAR, Math.max(-FAR, v));
    return { x: c(x), y: c(y), sx: s(sx), sy: s(sy) };
  }
  const box = (v, w, h) => ({ x0: v.x - w / 2 / v.sx, x1: v.x + w / 2 / v.sx, y0: v.y - h / 2 / v.sy, y1: v.y + h / 2 / v.sy });
  const home = (w, h) => { const s = Math.max(14, Math.min(w / 16, h / 10, 90)); return { x: 0, y: 0, sx: s, sy: s }; };
  // Точка под курсором (px от левого верхнего угла) остаётся на месте
  function zoom(v, k, at, w, h) {
    const next = limitView({ ...v, sx: v.sx * k, sy: v.sy * k });
    const dx = at.x - w / 2, dy = h / 2 - at.y;
    return limitView({ ...next, x: v.x + dx / v.sx - dx / next.sx, y: v.y + dy / v.sy - dy / next.sy });
  }
  // Прямоугольник целиком на экране. Масштабы осей одинаковые, пока рисунок не выходит плоским
  const FLAT = 6, PAD = 0.12;
  function fit({ x0, x1, y0, y1 }, w, h) {
    const least = home(w, h), wide = (x1 - x0) * (1 + 2 * PAD), high = (y1 - y0) * (1 + 2 * PAD);
    const sx = Math.min(least.sx * 4, w / wide), sy = Math.min(least.sy * 4, h / high), s = Math.min(sx, sy);
    const apart = Math.max(sx, sy) > FLAT * s;
    return limitView({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, sx: apart ? sx : s, sy: apart ? sy : s });
  }
  const square = (v) => Math.abs(v.sx / v.sy - 1) < 1e-9;

  const LABEL = 62; // px между подписанными линиями
  function step(scale) {
    const least = LABEL / scale, e = Math.floor(Math.log10(least) + 1e-9), unit = 10 ** e;
    const [m, parts] = [[1, 5], [2, 4], [5, 5], [10, 5]].find(([k]) => k * unit >= least * (1 - 1e-9));
    const major = Number(`${m}e${e}`);
    return { major, minor: major / parts };
  }
  function ticks(lo, hi, by) {
    const out = [];
    for (let i = Math.ceil(lo / by - 1e-9); i <= hi / by + 1e-9 && out.length < 1000; i++) out.push(Number((i * by).toPrecision(12)));
    return out;
  }

  // ---- Из калькулятора ----
  // Уравнение с одним x строим двумя графиками, левой и правой частью: решения — их пересечения. Правая часть 0: одним
  function fromInput(rows, angle) {
    const { state, ast } = F.read(rows);
    if (state !== 'ready') return [];
    const list = ast.t === 'system' ? ast.rows : [ast];
    if (list.length > 4) return [];
    const out = [];
    for (const a of list) {
      const m = has(a, 'x') || has(a, 'y') ? (A.some(a, (n) => n.t === 'lim' || (n.t === 'int' && n.lo === undefined)) ? bad('calculus') : classify(a, angle)) : bad('noXY');
      if (m.state !== 'ok' || m.letters.length > 2) return [];
      if (m.kind === 'xs' && !m.region && list.length === 1) out.push(...[a.l, a.r].filter((s) => !isZero(s)).map((s) => A.rel('=', Y, s)));
      else out.push(a);
    }
    return out.map((a) => F.fromAst(a));
  }

  Calc.tools.graphs = {
    MOST, COLORS, X, Y, read, classify, fix, put, has, literal, text, value, limit, slider, start, clean, restore, letters, freeColor,
    box, home, zoom, fit, square, limitView, step, ticks, fromInput,
  };
})();
