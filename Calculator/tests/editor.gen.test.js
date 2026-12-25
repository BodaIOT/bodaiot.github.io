'use strict';
// Редактор на случайных нажатиях и деревьях.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { ast: A, parse } = Calc.core;
const { create, formula: F, commands } = Calc.editor;
const { check, randomTree } = require('./gen/random.js');

const OPERANDS = ['1', '2', '3', 'x', 'y', 'e', 'π', '.'];
const LINKS = ['+', '-', '*', '=', '(', ')', 'paren', 'frac', 'pow', 'sq', 'mixed', 'sub', 'deg-m'];
const MOVES = ['left', 'right', 'up', 'down', 'backspace', 'delete', 'enter'];
const TYPED = [...'sincoharctgqpilnexp()|/^23,+=<>'];

const makeKeys = (r) => Array.from({ length: 40 }, () => {
  const p = r.next();
  if (p < 0.3) return r.pick(OPERANDS);
  if (p < 0.5) return r.pick(LINKS);
  if (p < 0.65) return r.pick(MOVES);
  if (p < 0.8) return 'type:' + r.pick(TYPED);
  const c = r.pick(commands);
  return c === 'clear' ? 'x' : c;
});
const apply = (ed, k) => (k.startsWith('type:') ? ed.type(k.slice(5)) : ed.run(k));
const place = (ed) => JSON.stringify(ed.cursor);
const legal = (ed) => {
  const row = ed.at(ed.cursor.path);
  return row && Number.isInteger(ed.cursor.pos) && ed.cursor.pos >= 0 && ed.cursor.pos <= row.length;
};
// Все места курсора: по строке и слоту на каждую позицию
const places = (row) => row.length + 1 + row.reduce((n, c) => n + F.slots(c).reduce((m, k) => m + places(c[k]), 0), 0);

// Второй способ прочитать ввод: записать его строкой и отдать core.parse. Скобок ставим с запасом.
function linear(row) {
  if (typeof row === 'string') return row;
  const whole = (i) => { const s = F.integerStart(row, i), c = row[i]; return s >= 0 && [c.num, c.den].every((r) => r.length && r.every((d) => d >= '0' && d <= '9')) ? s : -1; };
  let out = '';
  row.forEach((c, i) => {
    const next = row[i + 1];
    if (F.isNumeral(c)) {
      const end = row.findIndex((d, j) => j > i && !F.isNumeral(d)), f = row[end];
      if (!(end > 0 && (f.t === 'mixed' || f.t === 'frac') && whole(end) >= 0)) out += c;
    } else if (c.t === 'frac' || c.t === 'mixed') {
      const s = whole(i);
      out += s >= 0 ? ` mixed(${row.slice(s, i).join('')},${linear(c.num)},${linear(c.den)})` : `((${linear(c.num)})/(${linear(c.den)}))`;
    } else if (c.t === 'sub') out += `_{${c.i.join('')}}`;
    else if (c.t === 'pow') out += `^(${linear(c.n)})`;
    else if (c.t === 'deg') out += '°' + (c.m ? `(${linear(c.m)})'` : '') + (c.s ? `(${linear(c.s)})"` : '');
    else if (c.t === 'fn') out += ` ${c.name}(${linear(c.x)})`;
    else if (c.t === 'log') out += ` log(${linear(c.base)},${linear(c.x)})`;
    else if (c.t === 'root') out += ` root(${c.n ? linear(c.n) : 2},${linear(c.x)})`;
    else if (c.t === 'abs') out += ` abs(${linear(c.x)})`;
    else if (c.t === 'lim') out += ` lim(${linear(c.x)},${linear(c.v)},${linear(c.to)}${c.side === 'both' ? '' : ',' + c.side})`;
    else if (c.t === 'diff') out += ` diff(${linear(c.x)},${linear(c.v)}${c.n ? ',' + linear(c.n) : ''})`;
    else if (c.t === 'int') out += ` int(${linear(c.x)},${linear(c.v)}${c.lo ? `,${linear(c.lo)},${linear(c.hi)}` : ''})`;
    else out += (/\p{L}|∞/u.test(c) ? ' ' : '') + c;
    if (typeof next === 'string' && !F.isNumeral(next) && !F.isPostfix(next)) out += ' ';
  });
  return out + ')'.repeat(F.pairs(row).filter((p, i) => row[i] === '(' && p === row.length).length);
}

test('случайные нажатия: курсор допустим, стрелки обходят все места, удаление доходит до пустого ввода', () => {
  const met = new Set(); // разные прочитанные выражения
  check({
    seed: 600000, count: 3000, make: makeKeys, show: (keys) => keys.join(' '),
    test: (keys) => {
      const ed = create();
      for (const k of keys) {
        apply(ed, k);
        assert.ok(legal(ed), `после ${k}: ${place(ed)}`);
        const { state, ast } = ed.read();
        assert.equal(state === 'ready', ast !== null);
        if (!ast) continue;
        met.add(JSON.stringify(ast));
        assert.deepEqual(parse(ed.rows.map(linear).join(';')), ast, ed.rows.map(linear).join(';'));
        assert.deepEqual(F.toAst(F.fromAst(ast)), ast);
      }
      assert.ok(F.valid(ed.rows));
      const saved = JSON.stringify(ed), copy = create(JSON.parse(saved));
      assert.equal(JSON.stringify(copy), saved);

      const total = ed.rows.reduce((n, r) => n + places(r), 0);
      const last = JSON.stringify({ path: [ed.rows.length - 1], pos: ed.rows.at(-1).length });
      const walk = (dir, goal) => {
        const seen = [place(ed)];
        while (place(ed) !== goal) { ed.run(dir); seen.push(place(ed)); assert.ok(seen.length <= total, 'стрелка зациклилась'); }
        return seen;
      };
      walk('right', last); // из любого места до конца
      const back = walk('left', JSON.stringify({ path: [0], pos: 0 }));
      assert.equal(back.length, total, 'стрелка влево пропустила место');
      assert.equal(new Set(back).size, total);
      assert.deepEqual(walk('right', last), back.reverse());
      assert.equal(JSON.stringify(ed.rows), JSON.stringify(copy.rows), 'стрелки не меняют ввод');

      const size = JSON.stringify(ed.rows).length;
      for (let i = 0; !ed.isEmpty; i++) { ed.run('backspace'); assert.ok(legal(ed) && i <= 3 * size, 'удаление не заканчивается'); }
      copy.run('home');
      copy.setCursor([0], 0);
      for (let i = 0; !copy.isEmpty; i++) {
        copy.run('delete');
        if (copy.cursor.pos === copy.row.length && copy.cursor.path.length === 1 && copy.row.length) copy.setCursor([copy.cursor.path[0]], 0);
        else if (copy.cursor.path.length === 1 && copy.rows.length > 1 && copy.cursor.path[0] > 0) copy.setCursor([0], 0);
        assert.ok(legal(copy) && i <= 5 * size, 'delete не заканчивается');
      }
    },
  });
  if (!process.env.CALC_SEED) assert.ok(met.size > 3000, `прочитано всего ${met.size}`);
});

test('fromAst → toAst сохраняет дерево', () => {
  // Смешанное число не из целых в редакторе не набрать: оно становится суммой в скобках.
  const plain = (n) => n.t === 'num' && !n.v.includes('.');
  const lower = (a) => {
    const b = A.map(a, lower);
    return b.t === 'mixed' && ![b.n, b.a, b.b].every(plain) ? A.add(b.n, A.div(b.a, b.b)) : b;
  };
  const seen = new Set();
  check({
    seed: 700000, count: 3000, make: (r) => lower(randomTree(r, { depth: r.int(1, 5) })),
    test: (tree) => {
      A.some(tree, (n) => { seen.add(n.t); return false; });
      const rows = F.fromAst(tree);
      assert.ok(F.valid(rows));
      assert.deepEqual(F.toAst(rows), tree);
      assert.deepEqual(F.fromAst(F.toAst(rows)), rows);
    },
  });
  if (!process.env.CALC_SEED) assert.deepEqual([...seen].sort(), Object.keys(A.SLOTS).sort());
});
