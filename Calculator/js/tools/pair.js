'use strict';
// Два поля конвертера: что набрано, в каком поле и какие две единицы (или валюты) выбраны. DOM здесь нет.
//
//   { a: 'km', b: 'mi', side: 'a', text: '100' }     набрано 100 в первом поле; второе всегда считается из первого
//   type(p, side, text), pick(p, side, code), swap(p), negate(p) → новое состояние
//   from(p), to(p)                    код единицы набранного и код единицы посчитанного
//   clean(saved, has, start)          из хранилища; has(код) — есть ли такая единица, негодное берётся из start
//
// Хранится только набранное, посчитанное никогда: сколько ни меняй единицы и стороны, ошибка не копится.
// Одинаковых единиц не бывает: выбор той, что стоит в другом поле, меняет их местами.
(function () {
  const LONG = 40; // знаков в поле
  const other = (side) => (side === 'a' ? 'b' : 'a');
  const type = (p, side, text) => ({ ...p, side, text: String(text).slice(0, LONG) });
  const swap = (p) => ({ ...p, a: p.b, b: p.a });
  const pick = (p, side, code) => (p[other(side)] === code ? swap(p) : { ...p, [side]: code });
  const negate = (p) => type(p, p.side, /^\s*[-−–—]/.test(p.text) ? p.text.replace(/^\s*[-−–—]\s*/, '') : `−${p.text.trim()}`);
  const from = (p) => p[p.side], to = (p) => p[other(p.side)];
  function clean(saved, has, start) {
    const s = saved && typeof saved === 'object' ? saved : {};
    const good = typeof s.a === 'string' && typeof s.b === 'string' && s.a !== s.b && has(s.a) && has(s.b);
    return {
      a: good ? s.a : start.a,
      b: good ? s.b : start.b,
      side: s.side === 'b' ? 'b' : 'a',
      text: typeof s.text === 'string' ? s.text.slice(0, LONG) : start.text,
    };
  }
  Calc.tools.pair = { type, swap, negate, pick, from, to, other, clean, LONG };
})();
