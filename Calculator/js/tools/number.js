'use strict';
// Числа разделов «Сравнение цен», «Конвертер» и «Валюты»: чтение набранного и печать. Точно, дробями на BigInt; DOM здесь нет.
//
//   read('1 299,90')          { n: 12999n, d: 10n }; undefined — поле пустое, null — это не число
//   format(v)                 '1 299,9': от единицы два знака после запятой, меньше единицы три значащие цифры
//   format(v, { places: 1 })  столько знаков, сколько сказано
//   format(v, { pad: true })  деньги: '12,50' вместо '12,5', но '12' без нулей
//   mul(a, b), div(a, b), sub(a, b), order(a, b), fraction(n, d)
//
// Запятая и точка равноправны, пробелы любые. Если есть и та и другая, дробная часть после последней: 1.299,90 и 1,299.90.
// Один знак всегда отделяет дробную часть: 1,299 это не тысяча. Очень большое и очень малое пишется как 1,23·10¹⁵.
(function () {
  const LENGTH = 40; // длиннее не читаем: испорченное хранилище не должно вешать страницу
  const NBSP = '\u00a0';
  const HUGE = 10n ** 12n, TINY = 10n ** 6n; // от 10¹² и меньше 10⁻⁶ — со степенью десяти

  function gcd(a, b) { while (b) [a, b] = [b, a % b]; return a < 0n ? -a : a; }
  function fraction(n, d = 1n) {
    if (d < 0n) { n = -n; d = -d; }
    const g = gcd(n, d) || 1n;
    return { n: n / g, d: d / g };
  }
  const mul = (a, b) => fraction(a.n * b.n, a.d * b.d);
  const div = (a, b) => fraction(a.n * b.d, a.d * b.n);
  const sub = (a, b) => fraction(a.n * b.d - b.n * a.d, a.d * b.d);
  const order = (a, b) => { const x = a.n * b.d, y = b.n * a.d; return x < y ? -1 : x > y ? 1 : 0; };

  function read(text) {
    let s = String(text ?? '').replace(/[\s\u200b\ufeff]/g, '').replace(/[−–—]/g, '-');
    if (!s) return undefined;
    if (s.length > LENGTH) return null;
    const last = Math.max(s.lastIndexOf(','), s.lastIndexOf('.')), mark = s[last], other = mark === ',' ? '.' : ',';
    const groups = (sep) => new RegExp(`^[-+]?\\d{1,3}(\\${sep}\\d{3})+$`);
    if (last >= 0 && s.includes(other)) { // 1.299,90
      const whole = s.slice(0, last);
      if (!groups(other).test(whole)) return null;
      s = whole.replaceAll(other, '') + s.slice(last);
    } else if (last >= 0 && s.indexOf(mark) !== last) { // 1.000.000
      if (!groups(mark).test(s)) return null;
      s = s.replaceAll(mark, '');
    }
    const m = /^([-+]?)(\d*)(?:[.,](\d*))?$/.exec(s);
    if (!m || !(m[2] || m[3])) return null;
    const tail = m[3] || '', n = BigInt(m[2] + tail);
    return fraction(m[1] === '-' ? -n : n, 10n ** BigInt(tail.length));
  }

  // Округление до знака после запятой, половина от нуля: целое число единиц последнего знака
  const units = (v, places) => (2n * v.n * 10n ** BigInt(places) + v.d) / (2n * v.d);
  function plain(v, places, pad) {
    const digits = units(v, places).toString().padStart(places + 1, '0');
    const whole = digits.slice(0, digits.length - places).replace(/\B(?=(\d{3})+$)/g, NBSP);
    let tail = digits.slice(digits.length - places).replace(/0+$/, '');
    if (pad && tail) tail = tail.padEnd(2, '0');
    return tail ? `${whole},${tail}` : whole;
  }
  function power(v) {
    let e = v.n.toString().length - v.d.toString().length;
    const ten = (k) => (k >= 0 ? { n: 10n ** BigInt(k), d: 1n } : { n: 1n, d: 10n ** BigInt(-k) });
    if (order(v, ten(e)) < 0) e--;
    let head = plain(div(v, ten(e)), 2);
    if (head === '10') { head = '1'; e++; }
    return `${head}·10${[...String(e)].map((c) => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[c])).join('')}`;
  }
  function format(v, { places, pad = false } = {}) {
    if (v.n < 0n) return `−${format({ n: -v.n, d: v.d }, { places, pad })}`;
    if (v.n === 0n) return '0';
    if (v.n >= HUGE * v.d || (places === undefined && v.n * TINY < v.d)) return power(v);
    if (places === undefined) {
      places = 2;
      if (v.n < v.d) for (let x = v.n * 10n; x < v.d; x *= 10n) places++; // нули после запятой
      if (v.n < v.d) places++;
    }
    return plain(v, places, pad);
  }

  Calc.tools.number = { read, format, fraction, mul, div, sub, order, NBSP };
})();
