'use strict';
// Числа разделов «Сравнение цен», «Конвертер» и «Валюты»: чтение набранного и печать. Точно, дробями на BigInt; DOM здесь нет.
//
//   read('1 299,90')          { n: 12999n, d: 10n }; undefined — поле пустое, null — это не число
//   format(v)                 '1 299,9': от единицы два знака после запятой, меньше единицы три значащие цифры
//   format(v, { places: 1 })  столько знаков, сколько сказано
//   format(v, { pad: true })  деньги: '12,50' вместо '12,5', но '12' без нулей
//   format(v, { long: true }) конвертер: точно, если хватает 12 значащих цифр, иначе 8; целая часть до 10¹⁵ не округляется
//   mul(a, b), div(a, b), add(a, b), sub(a, b), order(a, b), fraction(n, d)
//   parse(text)               как read, но без оглядки на язык: коэффициенты, курсы ЦБ, хранилище
//   stored(text), shown(text) набранное → для хранилища и обратно
//
// Запятая и точка равноправны, пробелы любые. Если есть и та и другая, дробная часть после последней: 1.299,90 и 1,299.90.
// Одинаковые знаки подряд — разряды: 1,000,000. Очень большое и очень малое пишется как 1,23·10¹⁵, и эту же запись read
// понимает: посчитанное число можно править.
//
// ОДИН ЗНАК В ЧИСЛЕ отделяет дробную часть: 1,5 и 1.5 одинаковы на обоих языках, 1.299 это всегда чуть больше единицы.
//   Единственное исключение — английский: 1,299 там тысяча двести девяносто девять, так пишет и сам format. Нужны ровно
//   три цифры после запятой и от одной до трёх перед ней, первая не ноль: 0,299 и 1,29 по-прежнему дроби.
//   Из-за исключения набранное хранится без языка, по правилам parse: английское 1,299 ложится в хранилище как «1 299»,
//   а сохранённое по-русски 1,299 по-английски покажется как 1.299. Значение при смене языка не меняется.
(function () {
  const { i18n } = Calc;
  const LENGTH = 40; // длиннее не читаем: испорченное хранилище не должно вешать страницу
  const NBSP = '\u00a0';
  const HUGE = 10n ** 12n, TINY = 10n ** 6n; // от 10¹² и меньше 10⁻⁶ — со степенью десяти
  const HUGE_LONG = 10n ** 15n, EXACT = 12, ROUGH = 8; // для long: предел и сколько значащих цифр показать
  const UPPER = '⁰¹²³⁴⁵⁶⁷⁸⁹';

  function gcd(a, b) { while (b) [a, b] = [b, a % b]; return a < 0n ? -a : a; }
  function fraction(n, d = 1n) {
    if (d < 0n) { n = -n; d = -d; }
    const g = gcd(n, d) || 1n;
    return { n: n / g, d: d / g };
  }
  const mul = (a, b) => fraction(a.n * b.n, a.d * b.d);
  const div = (a, b) => fraction(a.n * b.d, a.d * b.n);
  const add = (a, b) => fraction(a.n * b.d + b.n * a.d, a.d * b.d);
  const sub = (a, b) => fraction(a.n * b.d - b.n * a.d, a.d * b.d);
  const order = (a, b) => { const x = a.n * b.d, y = b.n * a.d; return x < y ? -1 : x > y ? 1 : 0; };

  const SCALED = /^(.+)·10(⁻?)([⁰¹²³⁴⁵⁶⁷⁸⁹]{1,2})$/, THOUSANDS = /^[1-9]\d{0,2},\d{3}$/;
  // Цифры без пробелов и знака числа → { whole, tail, grouped }; tail: undefined — дробной части нет. commas — запятая бывает разрядом
  function split(s, commas) {
    const last = Math.max(s.lastIndexOf(','), s.lastIndexOf('.')), mark = s[last], other = mark === ',' ? '.' : ',';
    const groups = (sep) => new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`);
    let grouped = false;
    if (last >= 0 && s.includes(other)) { // 1.299,90
      const whole = s.slice(0, last);
      if (!groups(other).test(whole)) return null;
      s = whole.replaceAll(other, '') + s.slice(last);
      grouped = true;
    } else if (last >= 0 && (s.indexOf(mark) !== last || (commas && THOUSANDS.test(s)))) { // 1.000.000
      if (!groups(mark).test(s)) return null;
      s = s.replaceAll(mark, '');
      grouped = true;
    }
    const m = /^(\d*)(?:[.,](\d*))?$/.exec(s);
    return m && (m[1] || m[2]) ? { whole: m[1], tail: m[2], grouped } : null;
  }
  function number(text, commas) {
    const s = String(text ?? '').replace(/[\s\u200b\ufeff]/g, '').replace(/[−–—]/g, '-');
    if (!s) return undefined;
    if (s.length > LENGTH) return null;
    const scaled = SCALED.exec(s);
    if (scaled) {
      const head = number(scaled[1], commas), scale = 10n ** BigInt([...scaled[3]].map((c) => UPPER.indexOf(c)).join(''));
      return head && (scaled[2] ? fraction(head.n, head.d * scale) : fraction(head.n * scale, head.d));
    }
    const parts = split(s.replace(/^[-+]/, ''), commas);
    if (!parts) return null;
    const tail = parts.tail || '', n = BigInt(parts.whole + tail);
    return fraction(s[0] === '-' ? -n : n, 10n ** BigInt(tail.length));
  }
  const commas = () => i18n.group === ',';
  const read = (text) => number(text, commas()), parse = (text) => number(text, false);

  // ---- Хранилище: набранное хранится так, чтобы его одинаково прочитали на обоих языках ----
  const grouping = (whole, sep) => whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+$)/g, sep);
  // Число в начале набранного; то, что после него (₽, ·10⁷, лишние буквы), остаётся как есть, ₽ впереди тоже
  function rewrite(text, fn) {
    const m = /^(\s*[-+−–—₽]?\s*)([\d.,\s]*\d[.,]?|[.,]\d+)([^]*)$/.exec(text), digits = m?.[2].replace(/\s/g, '');
    if (!digits || digits.length > LENGTH) return text;
    const out = fn(digits, /\d\s+\d/.test(m[2]));
    return out === null ? text : m[1] + out + m[3];
  }
  const stored = (text) => rewrite(text, (s) => (commas() && THOUSANDS.test(s) ? grouping(s.replace(',', ''), ' ') : null));
  const shown = (text) => rewrite(text, (s, spaced) => {
    const parts = split(s, false);
    if (!parts) return null;
    return (parts.grouped || spaced ? grouping(parts.whole, i18n.group) : parts.whole) + (parts.tail === undefined ? '' : i18n.decimal + parts.tail);
  });

  // Округление до знака после запятой, половина от нуля: целое число единиц последнего знака
  const units = (v, places) => (2n * v.n * 10n ** BigInt(places) + v.d) / (2n * v.d);
  function plain(v, places, pad) {
    const digits = units(v, places).toString().padStart(places + 1, '0');
    const whole = digits.slice(0, digits.length - places).replace(/\B(?=(\d{3})+$)/g, i18n.group);
    let tail = digits.slice(digits.length - places).replace(/0+$/, '');
    if (pad && tail) tail = tail.padEnd(2, '0');
    return tail ? whole + i18n.decimal + tail : whole;
  }
  function power(v, places = 2) {
    let e = v.n.toString().length - v.d.toString().length;
    const ten = (k) => (k >= 0 ? { n: 10n ** BigInt(k), d: 1n } : { n: 1n, d: 10n ** BigInt(-k) });
    if (order(v, ten(e)) < 0) e--;
    let head = plain(div(v, ten(e)), places);
    if (head === '10') { head = '1'; e++; }
    return `${head}·10${[...String(e)].map((c) => (c === '-' ? '⁻' : UPPER[c])).join('')}`;
  }
  // Нулей после запятой до первой значащей цифры, у чисел меньше единицы
  function zeros(v) { let count = 0; for (let x = v.n * 10n; x < v.d; x *= 10n) count++; return count; }
  function precise(v) {
    if (v.n >= HUGE_LONG * v.d || v.n * TINY < v.d) return power(v, ROUGH - 1);
    const before = v.n < v.d ? -zeros(v) : (v.n / v.d).toString().length;
    const exact = Math.max(0, EXACT - before);
    return plain(v, 10n ** BigInt(exact) % v.d === 0n ? exact : Math.max(0, ROUGH - before), false);
  }
  function format(v, { places, pad = false, long = false } = {}) {
    if (v.n < 0n) return `−${format({ n: -v.n, d: v.d }, { places, pad, long })}`;
    if (v.n === 0n) return '0';
    if (long) return precise(v);
    if (v.n >= HUGE * v.d || (places === undefined && v.n * TINY < v.d)) return power(v);
    if (places === undefined) {
      places = v.n < v.d ? zeros(v) + 3 : 2;
    }
    return plain(v, places, pad);
  }

  Calc.tools.number = { read, parse, stored, shown, format, fraction, mul, div, add, sub, order, NBSP };
})();
