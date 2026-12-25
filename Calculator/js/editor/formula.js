'use strict';
// Дерево ввода: устройство, чтение в AST и сборка из AST. Курсор и команды — в model.js. DOM здесь нет.
//
// УСТРОЙСТВО
//   Ввод это rows: массив строк системы (обычно одна). Строка — массив элементов. Элемент:
//     - знак, то есть строка: '0'…'9' '.' '+' '-' '*' '÷' '=' '<' '>' '≤' '≥' '(' ')' '%' '!',
//       буквы a–z A–Z α β γ θ λ φ, константы 'π' 'e' '∞' 'i'. Внутри точка, на экране запятая;
//       ';' бывает только в разделе «Графики», в точке (1; 2): здесь такая запись не читается;
//     - структура, то есть объект { t, …слоты }. Слот — такая же строка элементов, пустой слот это [].
//   Всё это простые данные: JSON.stringify сохраняет ввод без потерь.
//
//   t      слоты по порядку обхода    на экране
//   frac   num, den                   дробь
//   mixed  num, den                   дробная часть смешанного числа; целая часть — цифры слева
//   pow    n                          показатель степени; основание слева
//   sub    i                          индекс; буква слева
//   deg    [m, [s]]                   ° либо °□′ либо °□′□″; градусы слева
//   fn     x        + name            sin(□): скобки рисуются всегда, в дереве их нет
//   log    [base], x                  log₍□₎(□): скобки тоже рисуются всегда
//   root   [n], x                     √□, ∛□, ⁿ√□
//   abs    x                          │□│
//   lim    v, to, x + side            side: 'both' '+' '-'
//   diff   [v], [n], x                d/dv x; n в числителе повторяет n из знаменателя
//   int    [lo, hi], x, [v]           ∫ x dv
//
//   В квадратных скобках то, чего может не быть. Вместо слота бывает строка: постоянная часть, которую
//   нельзя редактировать и в которую курсор не заходит: base '10' и '2' у log₁₀ и log₂, n '3' у ∛, v 'x' у d/dx и ∫□dx.
//
// ПОСТФИКСЫ: pow, sub, deg, mixed и знаки '!' '%'
//   Основание в них не хранится, это то, что стоит слева, поэтому 1 перед 2² даёт 12², как и видно на экране.
//   Основание: число целиком, буква (с индексом), парные скобки, fn, log, root, abs вместе с их '!', '%', '°'.
//   У дроби, степени, смешанного числа, lim, d/dx и ∫ его нужно взять в скобки: клавиши делают это сами.
//   baseStart(row, i) < 0: основания нет, перед постфиксом надо рисовать пустой квадрат.
//
// ЧТЕНИЕ: read(rows) → { state, ast }
//   'empty'        ничего не введено
//   'incomplete'   пустой слот, «2+», «=5», две запятые в числе, лишняя «)», постфикс без основания
//   'unsupported'  запись закончена, но мы такое не считаем: двойное неравенство, 5!!, знаки ≠ и ≈
//   'ready'        ast готов; во всех остальных случаях ast: null
//   Правила те же, что у core.parse: неявное умножение (xy это x·y), действия слева направо (6÷2x = (6÷2)·x),
//   минус перед множителем. Незакрытая скобка закрывается в конце своей строки или слота. Пустые строки пропускаются.
//   Целое число вплотную перед дробью из целых это смешанное число: 2 ¾ = 2,75; а 2 x/4 это 2·(x/4).
//
// СБОРКА: fromAst(ast, { answer }) → rows. toAst(fromAst(ast)) даёт то же дерево; скобки по приоритетам.
//   answer: true — для показа ответа: приближённое помечено знаком '≈' (в x = … вместо '=').
//   Смешанное число не из целых превращается в сумму в скобках: такой записи у редактора нет.
(function () {
  const A = Calc.core.ast;
  const SHAPES = {
    frac: ['num', 'den'], mixed: ['num', 'den'], pow: ['n'], sub: ['i'], deg: ['m', 's'],
    fn: ['x'], log: ['base', 'x'], root: ['n', 'x'], abs: ['x'],
    lim: ['v', 'to', 'x'], diff: ['v', 'n', 'x'], int: ['lo', 'hi', 'x', 'v'],
  };
  const OPTIONAL = { deg: ['m', 's'], root: ['n'], diff: ['n'], int: ['lo', 'hi'] };
  const FIXED = { log: 'base', root: 'n', diff: 'v', int: 'v' };
  const POSTFIX = new Set(['pow', 'sub', 'deg', 'mixed']);
  const WRAP = new Set(['frac', 'mixed', 'pow', 'lim', 'diff', 'int']); // под постфиксом нужны скобки
  const LETTERS = [...'abcdfghjklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZαβγθλφ'];
  const CONSTANTS = { 'π': 'pi', e: 'e', '∞': 'inf', i: 'i' };
  const RELATIONS = { '=': '=', '<': '<', '>': '>', '≤': '<=', '≥': '>=' };
  const OPERATORS = ['+', '-', '*', '÷', ...Object.keys(RELATIONS), '≠', '≈'];
  const CHARS = new Set([...'0123456789.()%!;', ...OPERATORS, ...LETTERS, ...Object.keys(CONSTANTS)]);

  const isDigit = (c) => typeof c === 'string' && c >= '0' && c <= '9';
  const isNumeral = (c) => c === '.' || isDigit(c);
  const isLetter = (c) => LETTERS.includes(c);
  const isPostfix = (c) => c === '!' || c === '%' || POSTFIX.has(c?.t);
  const isInteger = (row) => Array.isArray(row) && row.length > 0 && row.every(isDigit);

  // Имена слотов, в которые заходит курсор.
  const slots = (item) => (typeof item === 'string' ? [] : SHAPES[item.t].filter((k) => Array.isArray(item[k])));

  // Пары скобок: у '(' индекс закрывающей (row.length, если её нет), у ')' индекс открывающей (−1, если нет).
  function pairs(row) {
    const at = [], open = [];
    row.forEach((c, i) => {
      if (c === '(') { open.push(i); at[i] = row.length; }
      if (c === ')') { at[i] = open.length ? open.pop() : -1; if (at[i] >= 0) at[at[i]] = i; }
    });
    return at;
  }

  function digitsStart(row, end) {
    let s = end;
    while (s > 0 && isNumeral(row[s - 1])) s--;
    return s;
  }
  function integerStart(row, end) {
    const s = digitsStart(row, end);
    return isInteger(row.slice(s, end)) ? s : -1;
  }

  // Начало основания у постфикса row[i] или −1.
  function baseStart(row, i) {
    const t = row[i].t;
    if (t === 'mixed') return integerStart(row, i);
    if (t === 'sub') return isLetter(row[i - 1]) ? i - 1 : -1;
    return WRAP.has(row[i - 1]?.t) ? -1 : unitStart(row, i);
  }

  // Начало множителя, который кончается перед end, вместе с его постфиксами; −1, если слева не множитель.
  function unitStart(row, end) {
    if (end <= 0) return -1;
    const c = row[end - 1];
    if (isNumeral(c)) return digitsStart(row, end);
    if (isPostfix(c)) return baseStart(row, end - 1);
    if (c === ')') return pairs(row)[end - 1];
    if (typeof c === 'string') return isLetter(c) || Object.hasOwn(CONSTANTS, c) ? end - 1 : -1;
    const whole = c.t === 'frac' && isInteger(c.num) && isInteger(c.den) ? integerStart(row, end - 1) : -1;
    return whole >= 0 ? whole : end - 1;
  }

  // ---- Чтение ----

  const INCOMPLETE = { state: 'incomplete', ast: null };
  const UNSUPPORTED = { state: 'unsupported', ast: null };
  const incomplete = () => { throw INCOMPLETE; };
  const unsupported = () => { throw UNSUPPORTED; };

  class Reader {
    constructor(row) { this.row = row; this.i = 0; }
    get c() { return this.row[this.i]; }
    take(c) { if (this.c !== c) return false; this.i++; return true; }

    relation() {
      const l = this.sum();
      if (this.i === this.row.length) return l;
      if (this.c === '≠' || this.c === '≈') unsupported();
      if (!Object.hasOwn(RELATIONS, this.c)) incomplete();
      const op = RELATIONS[this.row[this.i++]];
      const r = this.sum();
      if (typeof this.c === 'string' && Object.hasOwn(RELATIONS, this.c)) { this.i++; this.sum(); unsupported(); }
      if (this.i < this.row.length) incomplete();
      return A.rel(op, l, r);
    }
    sum() {
      this.take('+');
      const args = [this.signed()];
      for (;;) {
        if (this.take('+')) args.push(this.signed());
        else if (this.take('-')) args.push(A.neg(this.signed()));
        else return A.add(...args);
      }
    }
    signed() { return this.take('-') ? A.neg(this.signed()) : this.product(); }
    product() {
      let left = this.operand();
      for (;;) {
        if (this.take('*')) left = A.mul(left, this.factor());
        else if (this.take('÷')) left = A.div(left, this.factor(), true);
        else if (this.startsOperand()) left = A.mul(left, this.operand());
        else return left;
      }
    }
    factor() { return this.take('-') ? A.neg(this.factor()) : this.operand(); }
    startsOperand() {
      const c = this.c;
      if (c === undefined || isPostfix(c)) return false;
      return typeof c === 'object' || c === '(' || isNumeral(c) || isLetter(c) || Object.hasOwn(CONSTANTS, c);
    }
    operand() {
      if (!this.startsOperand()) incomplete();
      let x = this.primary();
      while (this.c !== undefined && isPostfix(this.c)) {
        if (baseStart(this.row, this.i) < 0) incomplete();
        if (this.c === '!' && this.row[this.i - 1] === '!') unsupported();
        x = this.postfix(x, this.row[this.i++]);
      }
      return x;
    }
    postfix(x, p) {
      if (p === '!') return A.fact(x);
      if (p === '%') return A.pct(x);
      if (p.t === 'pow') return A.pow(x, slot(p.n));
      if (p.t === 'deg') return A.deg(x, p.m && slot(p.m), p.s && slot(p.s));
      return incomplete(); // sub не у буквы, mixed не у целого: сюда не доходит, их основание проверено выше
    }
    primary() {
      const c = this.row[this.i++];
      if (isNumeral(c)) return this.number();
      if (c === '(') {
        const x = this.sum();
        if (!this.take(')') && this.i < this.row.length) incomplete();
        return x;
      }
      if (typeof c === 'string') {
        if (!isLetter(c)) return A.constant(CONSTANTS[c]);
        if (this.c?.t !== 'sub') return A.sym(c);
        const index = this.row[this.i++].i;
        if (!index.length || !index.every((d) => isDigit(d) || isLetter(d) || d === 'e' || d === 'i')) incomplete();
        return A.sym(c, index.join(''));
      }
      switch (c.t) {
        case 'frac': return A.div(slot(c.num), slot(c.den));
        case 'fn': return A.fn(c.name, slot(c.x));
        case 'log': return A.log(slot(c.base), slot(c.x));
        case 'root': return A.root(slot(c.x), c.n ? slot(c.n) : 2);
        case 'abs': return A.abs(slot(c.x));
        case 'lim': return A.lim(slot(c.x), variable(c.v), slot(c.to), c.side);
        case 'diff': return A.diff(slot(c.x), variable(c.v), c.n ? slot(c.n) : 1);
        default: return c.lo ? A.int(slot(c.x), variable(c.v), slot(c.lo), slot(c.hi)) : A.int(slot(c.x), variable(c.v));
      }
    }
    number() {
      const s = this.i - 1;
      while (isNumeral(this.c)) this.i++;
      const text = this.row.slice(s, this.i).join('');
      if (text === '.' || text.split('.').length > 2) incomplete();
      const f = this.c;
      if (f?.t !== 'mixed' && f?.t !== 'frac') return A.num(text);
      const plain = isInteger(f.num) && isInteger(f.den);
      if (!text.includes('.') && plain) { this.i++; return A.mixed(A.num(text), A.num(f.num.join('')), A.num(f.den.join(''))); }
      return f.t === 'mixed' ? incomplete() : A.num(text);
    }
  }
  function slot(content) {
    const r = new Reader(typeof content === 'string' ? [...content] : content);
    const x = r.sum();
    return r.i < r.row.length ? incomplete() : x;
  }
  function variable(content) {
    const x = slot(content);
    return x.t === 'sym' ? x : incomplete();
  }

  function read(rows) {
    const filled = rows.filter((r) => r.length);
    if (!filled.length) return { state: 'empty', ast: null };
    const list = [];
    let bad = null;
    for (const row of filled) {
      try { list.push(new Reader(row).relation()); } catch (e) {
        if (e === INCOMPLETE) return INCOMPLETE;
        if (e !== UNSUPPORTED) throw e;
        bad = e;
      }
    }
    return bad || { state: 'ready', ast: list.length === 1 ? list[0] : A.system(list) };
  }
  const toAst = (rows) => read(rows).ast;

  // ---- Сборка ----

  const SUM = 1, SIGN = 2, PRODUCT = 3, FACTOR = 4;
  const NAME = Object.fromEntries(Object.entries(CONSTANTS).map(([sign, name]) => [name, sign]));
  const SIGN_OF = Object.fromEntries(Object.entries(RELATIONS).map(([sign, op]) => [op, sign]));
  const integer = (n) => n.t === 'num' && !n.v.includes('.');
  const isNum = (n, v) => n.t === 'num' && n.v === v;
  const plainMixed = (a) => integer(a.n) && integer(a.a) && integer(a.b);

  function level(a) {
    if (a.t === 'add' || (a.t === 'mixed' && !plainMixed(a))) return SUM;
    if (a.t === 'neg') return SIGN;
    return a.t === 'mul' || (a.t === 'div' && a.inline) ? PRODUCT : FACTOR;
  }

  function fromAst(ast, { answer = false } = {}) {
    const paren = (row) => ['(', ...row, ')'];
    const at = (a, min) => (level(a) < min ? paren(items(a)) : items(a));
    const base = (a) => (level(a) < FACTOR || ['div', 'mixed', 'pow', 'lim', 'diff', 'int'].includes(a.t) ? paren(items(a)) : items(a));
    const name = (v) => (v.name === 'x' && !v.sub ? 'x' : items(v));

    function product(args) {
      const out = [];
      args.forEach((a, i) => {
        const open = i < args.length - 1 && (a.t === 'lim' || a.t === 'diff'); // иначе следующий множитель читается как их тело
        const row = open ? paren(items(a)) : at(a, i ? FACTOR : PRODUCT);
        const before = args[i - 1];
        if (i && (isNumeral(row[0]) || row[0].t === 'frac' || before.t === 'int' || before.t === 'div')) out.push('*');
        out.push(...row);
      });
      return out;
    }

    function items(a) {
      return answer && a.approx && a.t !== 'rel' ? ['≈', ...plain(a)] : plain(a);
    }
    function plain(a) {
      switch (a.t) {
        case 'num': return [...a.v];
        case 'sym': return a.sub ? [a.name, { t: 'sub', i: [...a.sub] }] : [a.name];
        case 'const': return [NAME[a.name]];
        case 'add': return a.args.flatMap((x, i) => {
          if (!i) return at(x, SIGN);
          return x.t === 'neg' ? ['-', ...at(x.x, PRODUCT)] : ['+', ...at(x, PRODUCT)];
        });
        case 'neg': return ['-', ...at(a.x, PRODUCT)];
        case 'mul': return product(a.args);
        case 'div': return a.inline ? [...at(a.a, PRODUCT), '÷', ...at(a.b, FACTOR)] : [{ t: 'frac', num: items(a.a), den: items(a.b) }];
        case 'mixed': return plainMixed(a) ? [...a.n.v, { t: 'mixed', num: [...a.a.v], den: [...a.b.v] }] : items(A.add(a.n, A.div(a.a, a.b)));
        case 'pow': return [...base(a.x), { t: 'pow', n: items(a.n) }];
        case 'fact': return [...(a.x.t === 'fact' ? paren(items(a.x)) : base(a.x)), '!'];
        case 'pct': return [...base(a.x), '%'];
        case 'deg': return [...base(a.d), { t: 'deg', ...(a.m && { m: items(a.m) }), ...(a.s && { s: items(a.s) }) }];
        case 'root': return [{ t: 'root', ...(!isNum(a.n, '2') && { n: isNum(a.n, '3') ? '3' : items(a.n) }), x: items(a.x) }];
        case 'fn': return [{ t: 'fn', name: a.name, x: items(a.x) }];
        case 'log': return [{ t: 'log', base: isNum(a.base, '10') || isNum(a.base, '2') ? a.base.v : items(a.base), x: items(a.x) }];
        case 'abs': return [{ t: 'abs', x: items(a.x) }];
        case 'lim': return [{ t: 'lim', side: a.side, v: items(a.v), to: items(a.to), x: items(a.x) }];
        case 'diff': return [{ t: 'diff', v: name(a.v), ...(!isNum(a.n, '1') && { n: items(a.n) }), x: items(a.x) }];
        case 'int': return [{ t: 'int', ...(a.lo && { lo: items(a.lo), hi: items(a.hi) }), x: items(a.x), v: name(a.v) }];
        case 'rel': return [...items(a.l), answer && a.approx ? '≈' : SIGN_OF[a.op] || a.op, ...(a.approx ? plain(a.r) : items(a.r))];
        default: throw new TypeError('Неизвестный узел ' + a.t);
      }
    }
    if (!ast) return [[]];
    return ast.t === 'system' ? ast.rows.map(items) : [items(ast)];
  }

  // Сохранённый ввод мог испортиться: проверяем всё дерево, прежде чем показывать.
  function valid(rows) {
    const okRow = (row) => Array.isArray(row) && row.every(okItem);
    const okItem = (c) => {
      if (typeof c === 'string') return CHARS.has(c);
      if (!c || !Object.hasOwn(SHAPES, c.t)) return false;
      if (c.t === 'fn' && !A.FUNCTIONS.includes(c.name)) return false;
      if (c.t === 'lim' && !['both', '+', '-'].includes(c.side)) return false;
      if ((c.s && !c.m) || !c.lo !== !c.hi) return false;
      return SHAPES[c.t].every((k) => {
        if (c[k] === undefined) return !!OPTIONAL[c.t]?.includes(k);
        if (typeof c[k] === 'string') return FIXED[c.t] === k && c[k] !== '' && [...c[k]].every((d) => CHARS.has(d));
        return okRow(c[k]);
      });
    };
    return Array.isArray(rows) && rows.length > 0 && rows.every(okRow);
  }

  Calc.editor.formula = {
    read, toAst, fromAst, valid, slots, pairs, baseStart, unitStart, integerStart, isPostfix, isNumeral,
    SHAPES, POSTFIX, WRAP, LETTERS, CHARS, OPERATORS,
  };
})();
