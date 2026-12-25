'use strict';
// Текст → AST. Ошибка разбора: исключение SyntaxError с сообщением на русском.
//
//   parse(text)               ввод человека и тестов
//   parse.nerdamer(answer)        выражение или уравнение nerdamer → AST
//   parse.nerdamerSet(answer)     ответ solve: {2, -2} → [AST, …]; {} → []; {all} → 'all' (любое число)
//   parse.nerdamerSystem(answer)  ответ solveSystem: [{v_x => 2, v_y => 1}] → [{ x: AST, y: AST }]; [] → []
//
// answer — сам объект nerdamer, а не его текст: parse.nerdamer(nerdamer('…')). Текст тоже принимается, но
// .text() теряет скобки в показателе (e^(x^2+x) печатается как e^x+x^2) и точность дробей (x/1.5).
//
// Обычный режим:
//   - переменные однобуквенные, поэтому xy это x·y; индекс: x_1, x_{ab}; греческие буквы: α или alpha;
//   - e, i, pi (π), inf (∞) — константы;
//   - умножение можно не писать: 2x, x(x+1), 2sin(x), 2|x|. Приоритет у него тот же, что у *,
//     и действия идут слева направо: 2/3x = (2/3)·x, 6/2(1+2) = 9;
//   - -x^2 = -(x^2), 2^3^2 = 2^(3^2), e^2x = (e^2)·x, 2^3! = 2^(3!);
//   - / это дробь, ÷ то же деление с пометкой inline; 754 3/8 — смешанное число (целые через пробел);
//   - log(x) десятичный, log(2, x) с основанием 2, root(3, x) = ∛x, abs(x) или |x|;
//   - 5%, 5!, 30°15'20";  a!! отвергается: запись неоднозначна;
//   - diff(f, x[, порядок]), int(f, x[, от, до]), lim(f, x, куда[, + или -]);
//   - = < > <= >= (≤ ≥); ≠ встречается в ответах ядра; система: строки через ; или с новой строки.
//
// Режим nerdamer: имена целиком (v_x → x, v_x_1 → x₁, _n — свободное целое), log(x) это ln,
// log(x, b), nthroot(x, n), asin → arcsin, limit/integrate/defint/diff, Inf, 1e-7.
// Незнакомое имя (erf, Si, mod…) — ошибка.
(function () {
  const A = Calc.core.ast;
  const GREEK = { alpha: 'α', beta: 'β', gamma: 'γ', theta: 'θ', lambda: 'λ', phi: 'φ' };
  const CONST = { pi: 'pi', e: 'e', i: 'i', inf: 'inf' };
  const SIDES = { both: 'both', left: '-', right: '+' };

  // имя функции → [наименьшее и наибольшее число аргументов, построитель]
  const CALLS = {
    abs: [1, 1, A.abs], sqrt: [1, 1, A.sqrt], cbrt: [1, 1, (x) => A.root(x, 3)],
  };
  for (const f of A.FUNCTIONS) CALLS[f] = [1, 1, (x) => A.fn(f, x)];
  for (const f of A.ARC) CALLS['a' + f.slice(3)] = CALLS[f]; // asin
  for (const f of A.ARH) CALLS['a' + f.slice(2)] = CALLS['arc' + f.slice(2)] = CALLS[f]; // asinh, arcsinh
  const USER_CALLS = {
    ...CALLS,
    lg: [1, 1, (x) => A.log(10, x)],
    log: [1, 2, (a, b) => (b ? A.log(a, b) : A.log(10, a))],
    root: [2, 2, (n, x) => A.root(x, n)],
    mixed: [3, 3, A.mixed],
    diff: [2, 3, A.diff], int: [2, 4, A.int], lim: [3, 4, A.lim],
  };
  const NERD_CALLS = {
    ...CALLS,
    log: [1, 2, (x, b) => (b ? A.log(b, x) : A.fn('ln', x))],
    nthroot: [2, 2, (x, n) => A.root(x, n)],
    fact: [1, 1, A.fact], factorial: [1, 1, A.fact],
    diff: [2, 3, A.diff], integrate: [2, 2, A.int], defint: [4, 4, (x, v, lo, hi) => A.int(x, v, lo, hi)],
    limit: [3, 4, A.lim],
  };
  delete NERD_CALLS.ln;
  const WORDS = [...Object.keys(USER_CALLS), ...Object.keys(GREEK), ...Object.keys(CONST)]
    .sort((a, b) => b.length - a.length);

  const fail = (message, pos) => { throw new SyntaxError(message + (pos === undefined ? '' : ` (позиция ${pos + 1})`)); };
  const REPLACE = { '−': '-', '–': '-', '·': '*', '×': '*', '⋅': '*', '≤': '<=', '≥': '>=', '′': "'", '″': '"', '\n': ';' };

  // Лексемы: { k: 'num' | 'mixed' | 'call' | 'sym' | 'const' | знак, … , pos }
  function lex(text, nerd) {
    const out = [];
    const isCall = (end) => /^\s*[(|]/.test(text.slice(end));
    let i = 0;
    while (i < text.length) {
      const rest = text.slice(i);
      const pos = i;
      let m;
      const put = (k, length, extra) => { out.push({ k, pos, ...extra }); i += length; };
      if ((m = /^[^\S\n]+/.exec(rest))) { i += m[0].length; continue; }
      if (!nerd && (m = /^(\d+)[^\S\n]+(\d+)\/(\d+)(?![\d.])/.exec(rest))) { put('mixed', m[0].length, { parts: m.slice(1, 4) }); continue; }
      if ((m = (nerd ? /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i : /^(?:\d+\.?\d*|\.\d+)/).exec(rest))) { put('num', m[0].length, { v: m[0] }); continue; }
      if (nerd && (m = /^[\p{L}_][\p{L}\d_]*/u.exec(rest))) { put(...nerdName(m[0], isCall(i + m[0].length), pos)); continue; }
      if ((m = /^_[a-z]\d*/.exec(rest))) { put('sym', m[0].length, { node: A.sym(m[0]) }); continue; }
      if (rest[0] === 'π') { put('const', 1, { name: 'pi' }); continue; }
      if (rest[0] === '∞') { put('const', 1, { name: 'inf' }); continue; }
      if (/^\p{L}/u.test(rest)) {
        const word = WORDS.find((w) => rest.startsWith(w));
        if (word && Object.hasOwn(USER_CALLS, word)) {
          if (!isCall(i + word.length)) fail(`После ${word} нужна скобка`, pos);
          put('call', word.length, { name: word });
          continue;
        }
        if (word && Object.hasOwn(CONST, word)) { put('const', word.length, { name: word }); continue; }
        const letter = word || rest[0];
        const s = /^_(?:(\d+|[A-Za-z])|\{([\p{L}\d]+)\})/u.exec(rest.slice(letter.length));
        put('sym', letter.length + (s ? s[0].length : 0), { node: A.sym(GREEK[letter] || letter, s && (s[1] || s[2])) });
        continue;
      }
      if ((m = /^(?:<=|>=|==|=>)/.exec(rest))) { put(m[0] === '==' ? '=' : m[0], 2); continue; }
      const c = REPLACE[rest[0]] || rest[0];
      if (!'+-*/÷^()|,;=≠<>!%°\'"'.includes(c) && c !== '<=' && c !== '>=' && !(nerd && '{}[]'.includes(c))) fail(`Неизвестный знак «${rest[0]}»`, pos);
      put(c, 1);
    }
    out.push({ k: 'end', pos: text.length });
    return out;
  }

  function nerdName(name, call, pos) {
    if (call) {
      if (!Object.hasOwn(NERD_CALLS, name)) fail(`Неизвестная функция ${name}`, pos);
      return ['call', name.length, { name }];
    }
    if (Object.hasOwn(SIDES, name)) return ['side', name.length, { side: SIDES[name] }];
    const x = nerdSymbol(name, pos);
    return x.t === 'const' ? ['const', name.length, { name: x.name }] : ['sym', name.length, { node: x }];
  }

  function nerdSymbol(name, pos) {
    if (name === 'Inf' || name === 'Infinity') return A.constant('inf');
    if (name === 'pi' || name === 'e' || name === 'i') return A.constant(name);
    const m = /^v_(_?[^_]+)(?:_(.+))?$/.exec(name);
    if (m) return A.sym(m[1], m[2]);
    return /^(?:_[a-z]\d*|\p{L})$/u.test(name) ? A.sym(name) : fail(`Неизвестное имя ${name}`, pos);
  }

  class Parser {
    constructor(text, nerd) {
      this.nerd = nerd;
      this.toks = lex(text, nerd);
      this.p = 0;
      this.inBars = false; // внутри |…| знак | закрывает модуль, а не открывает новый
    }
    get k() { return this.toks[this.p].k; }
    next() { return this.toks[this.p++]; }
    take(k) { if (this.k !== k) return false; this.p++; return true; }
    unexpected() { return this.k === 'end' ? fail('Выражение не закончено') : fail(`Лишнее или неуместное «${this.k}»`, this.toks[this.p].pos); }
    expect(k) { if (!this.take(k)) this.unexpected(); }
    grouped(parseInner) {
      const bars = this.inBars;
      this.inBars = false;
      const r = parseInner();
      this.inBars = bars;
      return r;
    }

    relation() {
      const l = this.sum();
      if (!A.RELATIONS.includes(this.k) && this.k !== '≠') return l;
      const r = A.rel(this.next().k, l, this.sum());
      if (A.RELATIONS.includes(this.k)) fail('Двойные неравенства не поддерживаются', this.toks[this.p].pos);
      return r;
    }
    system() {
      const rows = [];
      do {
        while (this.take(';'));
        if (this.k !== 'end') rows.push(this.relation());
      } while (this.k === ';');
      this.expect('end');
      if (!rows.length) fail('Пустое выражение');
      return rows.length === 1 ? rows[0] : A.system(rows);
    }
    sum() {
      this.take('+');
      const args = [this.signed()];
      while (this.k === '+' || this.k === '-') {
        const minus = this.next().k === '-';
        const x = this.signed();
        args.push(minus ? A.neg(x) : x);
      }
      return A.add(...args);
    }
    signed() { return this.take('-') ? A.neg(this.signed()) : this.product(); }
    product() {
      let left = this.factor(true);
      for (;;) {
        if (this.take('*')) left = A.mul(left, this.factor(true));
        else if (this.k === '/' || this.k === '÷') left = A.div(left, ...this.divisor());
        else if (this.startsFactor()) left = A.mul(left, this.factor(false));
        else return left;
      }
    }
    divisor() { const inline = this.next().k === '÷'; return [this.factor(false), inline]; }
    startsFactor() {
      if (this.nerd) return false;
      const k = this.k;
      if (k === 'num' || k === 'mixed') {
        const before = this.toks[this.p - 1].k;
        if (before === 'num' || before === 'mixed') fail('Два числа подряд', this.toks[this.p].pos);
        return true;
      }
      return k === 'sym' || k === 'const' || k === 'call' || k === '(' || (k === '|' && !this.inBars);
    }
    // Множитель: [-] основание [постфиксы] [^ показатель]
    factor(mixedAllowed) {
      if (this.take('-')) return A.neg(this.factor(mixedAllowed));
      if (this.k === 'mixed') {
        const t = this.next();
        if (!mixedAllowed || ['^', '!', '%', '°'].includes(this.k)) fail('Возьмите смешанное число в скобки', t.pos);
        return A.mixed(...t.parts.map(A.num));
      }
      const x = this.postfix(this.primary());
      return this.take('^') ? A.pow(x, this.factor(false)) : x;
    }
    postfix(x) {
      for (;;) {
        if (this.k === '!') {
          const { pos } = this.next();
          if (this.k === '!') fail('Двойной факториал не поддерживается', pos);
          x = A.fact(x);
        } else if (this.take('%')) x = A.pct(x);
        else if (this.take('°')) {
          const m = this.angular("'");
          x = A.deg(x, m, m && this.angular('"'));
        } else return x;
      }
    }
    // Минуты или секунды после °: число или скобка, за которыми стоит нужный штрих.
    angular(mark) {
      if (this.k !== 'num' && this.k !== '(') return undefined;
      const start = this.p;
      const x = this.primary();
      if (this.take(mark)) return x;
      this.p = start;
      return undefined;
    }
    primary() {
      switch (this.k) {
        case 'num': return A.num(this.next().v);
        case 'sym': return this.next().node;
        case 'const': return A.constant(this.next().name);
        case 'call': return this.call(this.next());
        case '(': {
          this.next();
          const x = this.grouped(() => this.sum());
          this.expect(')');
          return x;
        }
        case '|': {
          if (this.inBars) return this.unexpected();
          this.next();
          this.inBars = true;
          const x = this.sum();
          this.inBars = false;
          this.expect('|');
          return A.abs(x);
        }
        default: return this.unexpected();
      }
    }
    call({ name, pos }) {
      const [min, max, build] = (this.nerd ? NERD_CALLS : USER_CALLS)[name];
      if (this.k === '|') return min === 1 ? build(this.grouped(() => this.primary())) : this.unexpected(); // ln|x|
      this.expect('(');
      const args = this.grouped(() => {
        const list = [];
        do list.push(this.argument(name, list.length)); while (this.take(','));
        return list;
      });
      this.expect(')');
      const range = name === 'int' && args.length === 3; // int(f, x, от) без верхнего предела
      if (args.length < min || args.length > max || range) fail(`Неверное число аргументов у ${name}`, pos);
      if (['diff', 'int', 'lim', 'integrate', 'defint', 'limit'].includes(name) && args[1].t !== 'sym') fail(`Второй аргумент ${name} — переменная`, pos);
      return build(...args);
    }
    argument(name, index) {
      if (index === 3 && name === 'lim') return this.k === '+' || this.k === '-' ? this.next().k : this.unexpected();
      if (index === 3 && name === 'limit') return this.k === 'side' ? this.next().side : this.unexpected();
      return this.sum();
    }

    // Ответы nerdamer
    list(open, close, item) {
      const items = [];
      this.expect(open);
      if (!this.take(close)) {
        do items.push(item()); while (this.take(','));
        this.expect(close);
      }
      return items;
    }
    solution() {
      const r = {};
      this.list('{', '}', () => {
        if (this.k !== 'sym') this.unexpected();
        const name = A.key(this.next().node);
        this.expect('=>');
        r[name] = this.sum();
      });
      return r;
    }
  }

  function whole(text, rule) {
    const p = new Parser(text, true);
    const r = rule(p);
    p.expect('end');
    return r;
  }

  // ---- Объекты nerdamer. Выражение у неё: множитель · основа ^ степень. ----

  function fromRational({ numerator, denominator, asDecimal }) {
    const p = numerator < 0n ? -numerator : numerator;
    let x;
    let digits = 0, rest = denominator;
    while (rest % 10n === 0n) { rest /= 10n; digits++; }
    while (rest % 5n === 0n) { rest /= 5n; digits++; }
    while (rest % 2n === 0n) { rest /= 2n; digits++; }
    if (denominator === 1n) x = A.num(p);
    else if (asDecimal && rest === 1n) { // конечная десятичная дробь остаётся десятичной
      const s = String((p * 10n ** BigInt(digits)) / denominator).padStart(digits + 1, '0');
      x = A.num(`${s.slice(0, -digits)}.${s.slice(-digits)}`.replace(/\.?0+$/, ''));
    } else x = A.div(A.num(p), A.num(denominator));
    return numerator < 0n ? A.neg(x) : x;
  }

  function fromExpression(e) {
    if (e.LHS && e.RHS) return A.rel('=', fromExpression(e.LHS), fromExpression(e.RHS));
    if (e.dataType !== 'EXP') return fail('Ответ nerdamer не выражение');
    const factor = fromRational(e.getMultiplier());
    if (e.isNUM()) return factor;
    let x;
    if (e.isEXP()) x = fromExpression(e.getBase());
    else if (e.isFunction()) x = fromCall(e);
    else if (e.isSum()) x = A.add(...e.elementsArray().map(fromExpression));
    else if (e.isProduct()) x = A.mul(...e.elementsArray().map(fromExpression));
    else x = nerdSymbol(e.value);
    const power = fromExpression(e.getPower());
    if (!isOne(power)) x = A.pow(x, power);
    if (isOne(factor)) return x;
    if (factor.t === 'neg') return A.neg(isOne(factor.x) ? x : A.mul(factor.x, x));
    return A.mul(factor, x);
  }
  const isOne = (x) => x.t === 'num' && x.v === '1';

  function fromCall(e) {
    const args = e.getArguments();
    if (e.name === '' && args.length === 1) return fromExpression(args[0]); // просто скобки
    if (!Object.hasOwn(NERD_CALLS, e.name)) return fail(`Неизвестная функция ${e.name}`);
    const [min, max, build] = NERD_CALLS[e.name];
    if (args.length < min || args.length > max) return fail(`Неверное число аргументов у ${e.name}`);
    return build(...args.map((x, i) => (e.name === 'limit' && i === 3 ? SIDES[x.value] : fromExpression(x))));
  }

  const isText = (x) => typeof x === 'string';
  const parse = (text) => new Parser(String(text), false).system();
  parse.nerdamer = (x) => (isText(x) ? whole(x, (p) => p.relation()) : fromExpression(x));
  parse.nerdamerSet = (x) => {
    if (isText(x)) return /^\{\s*all\s*\}$/.test(x) ? 'all' : whole(x, (p) => p.list('{', '}', () => p.sum()));
    return x.elements.some((e) => e.value === 'all') ? 'all' : x.elements.map(fromExpression);
  };
  parse.nerdamerSystem = (x) => {
    if (isText(x)) return whole(x, (p) => p.list('[', ']', () => p.solution()));
    return x.elements.map((d) => Object.fromEntries([...d._entries].map(([k, v]) => [A.key(nerdSymbol(k)), fromExpression(v)])));
  };
  Calc.core.parse = parse;
})();
