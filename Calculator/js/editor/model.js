'use strict';
// Редактор формул без экрана: курсор и команды. Устройство дерева описано в formula.js.
//
//   const ed = Calc.editor.create();      пустой ввод; create(saved) — из JSON.parse(JSON.stringify(ed)), испорченное отбрасывает
//   ed.run('frac')                        команда клавиши (список ниже); неизвестная — исключение
//   ed.type('s')                          знак с физической клавиатуры; false, если такого знака нет
//   ed.setCursor(path, pos)               курсор по нажатию; false, если такого места нет
//   ed.load(rows)                         заменить ввод (история: сохранённые rows или formula.fromAst(ast))
//   ed.rows, ed.cursor, ed.isEmpty        дерево, курсор, пуст ли ввод; снаружи не менять
//   ed.read() → { state, ast }, ed.toAst() → AST или null
//   ed.active() → { path, from, to }      что подчеркнуть пунктиром: операнд вокруг курсора
//
// КУРСОР: { path, pos }. path = [строка, индекс структуры, слот, индекс структуры, слот, …], pos — место между
//   элементами этой строки или слота, от 0 до длины. { path: [0, 2, 'den'], pos: 1 }: первая строка, структура
//   с индексом 2, знаменатель, после первого знака.
//
// КОМАНДЫ
//   Знаки, вставляют себя: 0–9 . + - * ÷ = < > ≤ ≥ ( ) % ! π e ∞ и буквы a–z A–Z α β γ θ λ φ. '=' после '<' и '>' даёт ≤ и ≥.
//   Основная:       paren (□)   frac   mixed   sqrt   cbrt   root (ⁿ√□)   sq (□²)   cube (□³)   pow (□^□)
//                   pi/2   pi/3   pi/4   pi/6   2pi
//   Функции:        abs   sub (индекс)   log10   log2   log (с основанием)   ln   exp   sign
//   Тригонометрия:  deg (□°)   deg-m (□°□′)   deg-s (□°□′□″)   и 24 функции по именам: sin, arcsin, sinh, arsinh, …
//   Анализ:         lim   lim+   lim-   diff (d/dx)   diff-v (d/d□)   diff-n (dⁿ/d□ⁿ)   int (∫□dx)   int-v (∫□d□)   int-ab (∫ от □ до □)
//   Панель:         left   right   up   down   home   end   enter   backspace   delete   clear
//
// ЧТО ЗАХВАТЫВАЕТСЯ СЛЕВА
//   Дробь берёт в числитель всё произведение без знаков до ближайшего + − × ÷ = < > или открытой скобки: числа, буквы,
//     парные скобки, функции, структуры целиком вместе со степенями и «!». 2x → (2x)/□, 3+12 → 3 + 12/□. Минус не берёт.
//     Скобки остаются как набраны. Слева ничего нет: пустая дробь, курсор в числителе.
//   Степень, «!», «%», «°» относятся к одному множителю: 2x² это 2·(x²). Число берётся целиком: 12² это 144.
//     Дробь, степень, смешанное число, lim, d/dx и ∫ сначала берутся в скобки: ½ → (½)², x² → (x²)².
//   Целая часть смешанного числа — цифры слева, индекс — только буква слева.
//   Основания нет: курсор встаёт перед постфиксом, на место пустого квадрата; → переводит в показатель.
//
// УДАЛЕНИЕ ⌫
//   Знак слева удаляется; у пустых скобок «(|)» удаляются обе. Перед структурой курсор заходит в конец последнего слота.
//   Все слоты пусты: удаляется вся структура. В начале слота — переход в конец предыдущего слота, но у дроби
//   с пустым знаменателем убирается черта и остаётся числитель (отмена случайной дроби).
//   В начале первого слота: у функции, корня, модуля, логарифма, lim, d/dx и ∫, где заполнен только он, исчезает
//   сам знак, а содержимое остаётся; из остальных структур курсор выходит влево.
//   В начале строки: пустая строка удаляется; пустая предыдущая тоже; если обе не пусты, курсор просто переходит в конец
//   предыдущей: склейка двух уравнений смысла не имеет.
//   delete делает то же вправо.
//
// СТРОКИ: ↵ добавляет пустую строку после текущей, строку не разрезает. Если текущая или следующая уже пуста, новая не нужна.
//
// СКОБКА «)» закрывает открытую левее в этом же слоте (готовую «)» перешагивает). Если такой нет, а курсор в конце
//   последнего слота, выходит из скобок функции или закрывает скобку снаружи: «(», 1, дробь, x, «)» → (1/x).
//
// СЛОВА (только type): буквы, набранные подряд, превращаются в структуру на последней букве, берётся самое длинное слово:
//   arcsin, а не a·r·c·sin. Короткое имя не мешает длинному: h сразу после sin делает sinh, а ar перед ним — arsinh.
//   «(» сразу после слова не удваивает скобку. sin и h подряд как произведение: → и ← между ними или клавиша sin.
(function () {
  const { TRIG, ARC, ARH, FUNCTIONS } = Calc.core.ast;
  const F = Calc.editor.formula;
  const { slots, pairs, unitStart, baseStart } = F;

  const fn = (name) => ({ t: 'fn', name, x: [] });
  // Структура и слот, куда встаёт курсор.
  const SIMPLE = {
    sqrt: () => [{ t: 'root', x: [] }, 'x'],
    cbrt: () => [{ t: 'root', n: '3', x: [] }, 'x'],
    root: () => [{ t: 'root', n: [], x: [] }, 'n'],
    abs: () => [{ t: 'abs', x: [] }, 'x'],
    log10: () => [{ t: 'log', base: '10', x: [] }, 'x'],
    log2: () => [{ t: 'log', base: '2', x: [] }, 'x'],
    log: () => [{ t: 'log', base: [], x: [] }, 'base'],
    lim: () => [{ t: 'lim', side: 'both', v: [], to: [], x: [] }, 'v'],
    'lim+': () => [{ t: 'lim', side: '+', v: [], to: [], x: [] }, 'v'],
    'lim-': () => [{ t: 'lim', side: '-', v: [], to: [], x: [] }, 'v'],
    diff: () => [{ t: 'diff', v: 'x', x: [] }, 'x'],
    'diff-v': () => [{ t: 'diff', v: [], x: [] }, 'v'],
    'diff-n': () => [{ t: 'diff', v: [], n: [], x: [] }, 'v'],
    int: () => [{ t: 'int', x: [], v: 'x' }, 'x'],
    'int-v': () => [{ t: 'int', x: [], v: [] }, 'x'],
    'int-ab': () => [{ t: 'int', lo: [], hi: [], x: [], v: [] }, 'lo'],
  };
  for (const name of FUNCTIONS) SIMPLE[name] = () => [fn(name), 'x'];
  // Постфикс и слот, куда встаёт курсор; без слота курсор остаётся после постфикса.
  const POSTFIXES = {
    sq: () => [{ t: 'pow', n: ['2'] }],
    cube: () => [{ t: 'pow', n: ['3'] }],
    pow: () => [{ t: 'pow', n: [] }, 'n'],
    sub: () => [{ t: 'sub', i: [] }, 'i'],
    mixed: () => [{ t: 'mixed', num: [], den: [] }, 'num'],
    deg: () => [{ t: 'deg' }],
    'deg-m': () => [{ t: 'deg', m: [] }, 'm'],
    'deg-s': () => [{ t: 'deg', m: [], s: [] }, 'm'],
  };
  const PI = (den) => () => [{ t: 'frac', num: ['π'], den: [den] }];
  const READY = { 'pi/2': PI('2'), 'pi/3': PI('3'), 'pi/4': PI('4'), 'pi/6': PI('6'), '2pi': () => ['2', 'π'] };
  const ACTIONS = ['paren', 'frac', 'left', 'right', 'up', 'down', 'home', 'end', 'enter', 'backspace', 'delete', 'clear'];
  const OUTPUT_ONLY = ['≠', '≈', 'i', ';']; // бывают в ответах; букву i вводит только type, «;» — раздел «Графики»
  const SIGNS = [...F.CHARS].filter((c) => !OUTPUT_ONLY.includes(c));
  const COMMANDS = [...SIGNS, ...Object.keys(SIMPLE), ...Object.keys(POSTFIXES), ...Object.keys(READY), ...ACTIONS];

  const WORDS = {};
  for (const w of [...TRIG, ...ARC, 'ln', 'exp', 'sqrt']) WORDS[w] = w;
  WORDS.log = 'log10';
  WORDS.pi = 'π';
  const BY_LENGTH = Object.keys(WORDS).sort((a, b) => b.length - a.length);
  const TYPED = { ',': '.', '/': 'frac', '^': 'pow', '×': '*', '·': '*', '−': '-', '|': 'bar', '(': 'open' };

  const VERTICAL = { frac: ['num', 'den'], mixed: ['num', 'den'], int: ['hi', 'lo'] };
  const UNWRAP = ['fn', 'log', 'root', 'abs', 'lim', 'diff', 'int'];
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  class Editor {
    constructor() { this.load([[]]); }

    // ---- Состояние ----
    load(rows) {
      this.rows = F.valid(rows) ? structuredClone(rows) : [[]];
      this.fresh = null; // структура, только что сделанная из слова: ждём h или «(»
      this.toRow(this.rows.length - 1);
    }
    toJSON() { return { rows: this.rows, cursor: this.cursor }; }
    get isEmpty() { return this.rows.length === 1 && !this.rows[0].length; }
    read() { return F.read(this.rows); }
    toAst() { return F.toAst(this.rows); }

    // Строка или слот по пути; undefined, если такого нет.
    at(path) {
      let row = Array.isArray(path) && Number.isInteger(path[0]) ? this.rows[path[0]] : undefined;
      for (let i = 1; row && i < path.length; i += 2) {
        const item = Number.isInteger(path[i]) ? row[path[i]] : undefined;
        row = item && slots(item).includes(path[i + 1]) ? item[path[i + 1]] : undefined;
      }
      return row;
    }
    setCursor(path, pos) {
      const row = this.at(path);
      if (!row || !Number.isInteger(pos) || pos < 0 || pos > row.length) return false;
      this.fresh = null;
      this.put([...path], pos);
      return true;
    }
    put(path, pos) { this.cursor = { path, pos }; }
    toRow(i, pos = this.rows[i].length) { this.put([i], pos); }
    get row() { return this.at(this.cursor.path); }
    // Структура вокруг курсора: { path, index, item, list, k } или null на верхнем уровне.
    outer(path = this.cursor.path) {
      if (path.length === 1) return null;
      const up = path.slice(0, -2), index = path.at(-2), item = this.at(up)[index], list = slots(item);
      return { path: up, index, item, list, k: list.indexOf(path.at(-1)) };
    }
    enter(index, key, atEnd) {
      const path = [...this.cursor.path, index, key];
      this.put(path, atEnd ? this.at(path).length : 0);
    }

    active() {
      const { path, pos } = this.cursor, row = this.row;
      const stop = (c) => c === '(' || c === ')' || F.OPERATORS.includes(c);
      let from = pos, to = pos;
      while (from > 0 && !stop(row[from - 1])) from--;
      while (to < row.length && !stop(row[to])) to++;
      return { path, from, to };
    }

    // ---- Команды ----
    run(command) {
      this.fresh = null;
      if (command === ')') return this.close();
      if (command === '=' && '<>'.includes(this.row[this.cursor.pos - 1] || ' ')) {
        const p = this.cursor.pos - 1;
        this.row[p] = this.row[p] === '<' ? '≤' : '≥';
        return undefined;
      }
      if (command === '!' || command === '%') { this.wrapBase(); return this.insert([command]); }
      if (SIGNS.includes(command)) return this.insert([command]);
      if (Object.hasOwn(SIMPLE, command)) return this.insertInto(...SIMPLE[command]());
      if (Object.hasOwn(POSTFIXES, command)) return this.insertPostfix(...POSTFIXES[command]());
      if (Object.hasOwn(READY, command)) {
        const items = READY[command]();
        return this.insert(F.isNumeral(items[0]) && F.isNumeral(this.row[this.cursor.pos - 1]) ? ['*', ...items] : items);
      }
      if (command === 'enter') return this.enterRow();
      if (ACTIONS.includes(command)) return this[command]();
      throw new TypeError('Нет команды ' + command);
    }

    type(ch) {
      const { fresh } = this;
      if (/^[a-z]$/.test(ch)) {
        if (ch === 'h' && fresh?.t === 'fn' && this.hyperbolic(fresh)) return true;
        this.fresh = null;
        this.insert([ch]);
        this.word();
        return true;
      }
      const command = Object.hasOwn(TYPED, ch) ? TYPED[ch] : ch;
      if (command === 'open') {
        if (fresh?.t === 'root') fresh.typed = true; // «)» потом выйдет из-под корня
        if (fresh) this.fresh = null; else this.run('(');
        return true;
      }
      if (command === 'bar') { this.fresh = null; this.bar(); return true; }
      if (!Object.hasOwn(TYPED, ch) && !SIGNS.includes(ch)) return false;
      this.run(command);
      return true;
    }
    word() {
      const { row, cursor: { pos } } = this;
      if (this.outer()?.item.t === 'sub') return; // в индексе просто буквы
      const word = BY_LENGTH.find((w) => w.length <= pos && same(row.slice(pos - w.length, pos), [...w]));
      if (!word) return;
      row.splice(pos - word.length, word.length);
      this.cursor.pos -= word.length;
      this.run(WORDS[word]);
      this.fresh = this.outer()?.item.x === this.row && word !== 'pi' ? this.outer().item : null;
    }
    hyperbolic(item) {
      if (TRIG.includes(item.name)) {
        item.name += 'h';
        const { path, index } = this.outer(), row = this.at(path);
        if (row[index - 2] === 'a' && row[index - 1] === 'r') {
          item.name = 'ar' + item.name;
          row.splice(index - 2, 2);
          this.put([...path, index - 2, 'x'], 0);
        }
      } else if (ARC.includes(item.name)) item.name = ARH[ARC.indexOf(item.name)]; // arcsinh → arsinh
      else return false;
      this.fresh = null;
      return true;
    }

    // ---- Вставка ----
    insert(items) {
      this.row.splice(this.cursor.pos, 0, ...items);
      this.cursor.pos += items.length;
    }
    insertInto(item, key) {
      this.insert([item]);
      this.enter(this.cursor.pos - 1, key);
    }
    wrapBase() {
      const { row, cursor: { pos } } = this;
      const start = F.WRAP.has(row[pos - 1]?.t) ? unitStart(row, pos) : -1;
      if (start < 0) return;
      row.splice(pos, 0, ')');
      row.splice(start, 0, '(');
      this.cursor.pos += 2;
    }
    insertPostfix(item, key) {
      if (item.t !== 'mixed' && item.t !== 'sub') this.wrapBase();
      this.insert([item]);
      const i = this.cursor.pos - 1;
      if (baseStart(this.row, i) < 0) this.cursor.pos = i;
      else if (key) this.enter(i, key);
    }
    paren() { this.insert(['(', ')']); this.cursor.pos--; }
    frac() {
      const { row, cursor: { pos } } = this;
      let start = pos;
      for (let s = pos; s >= 0; s = unitStart(row, s)) start = s;
      const num = row.splice(start, pos - start);
      this.cursor.pos = start;
      this.insertInto({ t: 'frac', num, den: [] }, num.length ? 'den' : 'num');
    }

    // Места «сразу после структуры» снаружи внутрь, пока курсор стоит в конце последнего слота.
    *exits() {
      let { path, pos } = this.cursor;
      while (pos === this.at(path).length) {
        const o = this.outer(path);
        if (!o || o.k !== o.list.length - 1) return;
        path = o.path;
        pos = o.index + 1;
        yield { item: o.item, path, pos };
      }
    }
    close() {
      const unclosed = (row, pos) => pairs(row.slice(0, pos)).some((p, i) => row[i] === '(' && p === pos);
      const put = (path, pos) => {
        const row = this.at(path);
        const ready = row[pos] === ')' && !pairs(row).includes(row.length); // пара «)» уже стоит: перешагнуть
        if (!ready) row.splice(pos, 0, ')');
        this.put(path, pos + 1);
      };
      const { path, pos } = this.cursor;
      if (unclosed(this.row, pos)) return put(path, pos);
      for (const e of this.exits()) {
        if (e.item.t === 'fn' || e.item.t === 'log' || e.item.typed) { delete e.item.typed; return this.put(e.path, e.pos); }
        if (unclosed(this.at(e.path), e.pos)) return put(e.path, e.pos);
      }
      return this.insert([')']);
    }
    // «|» с физической клавиатуры: закрывает модуль, если внутри законченный операнд, иначе открывает новый.
    bar() {
      const last = this.row[this.cursor.pos - 1];
      if (last !== undefined && last !== '(' && !F.OPERATORS.includes(last)) {
        for (const e of this.exits()) if (e.item.t === 'abs') return this.put(e.path, e.pos);
      }
      return this.run('abs');
    }

    // ---- Движение ----
    right() {
      const { path, pos } = this.cursor, row = this.row;
      if (pos < row.length) {
        const [first] = slots(row[pos]);
        return first ? this.enter(pos, first) : this.put(path, pos + 1);
      }
      const o = this.outer();
      if (!o) return path[0] < this.rows.length - 1 ? this.toRow(path[0] + 1, 0) : undefined;
      return o.k < o.list.length - 1 ? this.put([...o.path, o.index, o.list[o.k + 1]], 0) : this.put(o.path, o.index + 1);
    }
    left() {
      const { path, pos } = this.cursor;
      if (pos > 0) {
        const last = slots(this.row[pos - 1]).at(-1);
        return last ? this.enter(pos - 1, last, true) : this.put(path, pos - 1);
      }
      const o = this.outer();
      if (!o) return path[0] > 0 ? this.toRow(path[0] - 1) : undefined;
      return o.k > 0 ? this.toSlot(o, o.k - 1) : this.put(o.path, o.index);
    }
    toSlot(o, k) { this.put([...o.path, o.index, o.list[k]], o.item[o.list[k]].length); }
    // Вверх и вниз: между числителем и знаменателем, пределами интеграла, иначе между строками системы.
    vertical(step) {
      for (let path = this.cursor.path; path.length > 1; path = path.slice(0, -2)) {
        const o = this.outer(path), pair = VERTICAL[o.item.t] || [];
        const to = pair[pair.indexOf(path.at(-1)) + step];
        if (pair.includes(path.at(-1)) && to) return this.toSlot(o, o.list.indexOf(to));
      }
      const i = this.cursor.path[0] + step;
      return this.rows[i] ? this.toRow(i) : undefined;
    }
    up() { this.vertical(-1); }
    down() { this.vertical(1); }
    home() { this.toRow(this.cursor.path[0], 0); }
    end() { this.toRow(this.cursor.path[0]); }

    // ---- Строки ----
    enterRow() {
      const i = this.cursor.path[0];
      if (!this.rows[i].length) return this.toRow(i);
      if (this.rows[i + 1]?.length !== 0) this.rows.splice(i + 1, 0, []);
      return this.toRow(i + 1);
    }
    clear() { this.load([[]]); }

    // ---- Удаление ----
    remove(o) { this.at(o.path).splice(o.index, 1); this.put(o.path, o.index); }
    unwrap(o, content, pos) {
      this.at(o.path).splice(o.index, 1, ...content);
      this.put(o.path, o.index + pos);
    }
    backspace() {
      const { path, pos } = this.cursor, row = this.row;
      if (pos > 0) {
        const item = row[pos - 1];
        if (slots(item).some((k) => item[k].length)) return this.left();
        row.splice(pos - 1, item === '(' && row[pos] === ')' ? 2 : 1);
        return this.put(path, pos - 1);
      }
      const o = this.outer();
      if (!o) return this.backspaceRow(path[0]);
      const { item, list, k } = o, filled = list.filter((s) => item[s].length);
      if (!filled.length) return this.remove(o);
      if (item.t === 'frac' && k === 1 && !item.den.length) {
        const joins = F.isNumeral(item.num[0]) && F.isNumeral(this.at(o.path)[o.index - 1]); // 2 3/□ не превращать в 23
        if (!joins) return this.unwrap(o, item.num, item.num.length);
      }
      if (k > 0) return this.toSlot(o, k - 1);
      if (filled.length === 1 && UNWRAP.includes(item.t)) return this.unwrap(o, item[filled[0]], 0);
      return this.put(o.path, o.index);
    }
    backspaceRow(i) {
      if (this.rows.length === 1) return undefined;
      if (!this.rows[i].length) {
        this.rows.splice(i, 1);
        return i ? this.toRow(i - 1) : this.toRow(0, 0);
      }
      if (!i) return undefined;
      if (this.rows[i - 1].length) return this.toRow(i - 1);
      this.rows.splice(i - 1, 1);
      return this.toRow(i - 1, 0);
    }
    delete() {
      const { path, pos } = this.cursor, row = this.row;
      if (pos < row.length) {
        const item = row[pos];
        if (slots(item).some((k) => item[k].length)) return this.right();
        row.splice(pos, item === '(' && row[pos + 1] === ')' ? 2 : 1);
        return undefined;
      }
      const o = this.outer(), i = path[0];
      if (o) return o.list.some((s) => o.item[s].length) ? this.right() : this.remove(o);
      if (this.rows.length === 1) return undefined;
      if (!row.length) {
        this.rows.splice(i, 1);
        return i < this.rows.length ? this.toRow(i, 0) : this.toRow(i - 1);
      }
      if (this.rows[i + 1]?.length === 0) this.rows.splice(i + 1, 1);
      return undefined;
    }
  }

  function create(saved) {
    const ed = new Editor();
    if (saved && F.valid(saved.rows)) {
      ed.load(saved.rows);
      ed.setCursor(saved.cursor?.path, saved.cursor?.pos);
    }
    return ed;
  }

  Calc.editor.create = create;
  Calc.editor.commands = COMMANDS;
})();
