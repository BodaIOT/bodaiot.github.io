'use strict';
// Сравнение товаров по цене за единицу номинала. Всё считается точно, дробями на BigInt; DOM здесь нет.
//
//   clean(saved)       список товаров из хранилища: [{ cost: '1000', amount: '100' }], в полях то, что набрано
//   compare(items) →
//     rows             по товару: { state, price, lines, best, worst }
//                        state: 'empty' ничего не введено; 'part' заполнено одно поле; 'bad' причина в note; 'ready'
//                        price — точная дробь; lines — ['10 ₽ за 1'], а если у кого-то выходит меньше рубля, ещё и
//                        цена за 100 или 1000: одинаково у всех, чтобы их можно было сравнить
//     ready, skipped   сколько товаров сравнивается; номера (с нуля) начатых, но не готовых
//     order            [{ index, place, dearer, share }] от дешёвого к дорогому; place одинаков при равной цене,
//                        dearer — на сколько дороже лучшего (null у лучшего), share — доля от самой высокой цены
//     best, worst      номера товаров; worst пуст, если все цены равны
//     dearer, saving   худший дороже лучшего; лучший выгоднее худшего
//     gap              разница между ними в рублях, той же записью, что lines
//   names([0, 2]) → 'Товары 1 и 3'     speech(report) → одна фраза для скринридера
//
// ДВА ПРОЦЕНТА
//   10 ₽ и 15 ₽: второй дороже первого на 50 % (за 100 % взят дешёвый), первый выгоднее второго на 33,3 % (за 100 %
//   взят дорогой). Рядом с процентом всегда сказано, с чем сравнивают.
//   Они приходят готовыми словами: 'на 50 %', 'меньше чем на 0,01 %', 'больше чем на 99,9 %'.
(function () {
  const { read, format, fraction, mul, div, sub, order, NBSP } = Calc.tools.number;
  const LIMIT = 200, START = 2, LONG = 40; // товаров; пустых в начале; знаков в поле
  const ONE = fraction(1n), HUNDRED = fraction(100n);

  const blank = () => ({ cost: '', amount: '' });
  function clean(saved) {
    const list = Array.isArray(saved) ? saved.filter((e) => e && typeof e === 'object' && !Array.isArray(e)).slice(0, LIMIT) : [];
    const text = (v) => (typeof v === 'string' || Number.isFinite(v) ? String(v).slice(0, LONG) : '');
    return list.length ? list.map((e) => ({ cost: text(e.cost), amount: text(e.amount) })) : Array.from({ length: START }, blank);
  }

  // v — проценты дробью, больше нуля. whole: до 100 % не дошло, и округление этого не скрывает
  function percent(v, { whole = false } = {}) {
    const say = (text) => `на${NBSP}${text}${NBSP}%`;
    if (order(v, fraction(1n, 100n)) < 0) return `меньше чем ${say('0,01')}`;
    if (whole && order(v, fraction(999n, 10n)) > 0) return `больше чем ${say('99,9')}`;
    return say(format(v, { places: order(v, ONE) < 0 ? 2 : order(v, fraction(1000n)) < 0 ? 1 : 0 }));
  }

  const money = (v) => `${format(v, { pad: true })}${NBSP}₽`;
  const per = (price, scale) => `${money(mul(price, fraction(scale)))} за${NBSP}${format(fraction(scale))}`;

  function check({ cost, amount }) {
    const c = read(String(cost).replace(/(₽|руб\.?|р\.?)\s*$/i, '')), a = read(amount);
    if (c === undefined && a === undefined && !String(cost).trim()) return { state: 'empty' };
    const wrong = (note, field) => ({ state: 'bad', note, field });
    if (c === null) return wrong('Стоимость нужна числом', 'cost');
    if (a === null) return wrong('Номинал нужен числом', 'amount');
    if (c && c.n <= 0n) return wrong('Стоимость должна быть больше нуля', 'cost');
    if (a && a.n <= 0n) return wrong('Номинал должен быть больше нуля', 'amount');
    if (!c) return { state: 'part', note: 'Осталось ввести стоимость' };
    if (!a) return { state: 'part', note: 'Осталось ввести номинал' };
    return { state: 'ready', price: div(c, a) };
  }

  function compare(items) {
    const rows = items.map(check);
    const sorted = rows.map((r, index) => ({ index, price: r.price })).filter((r) => r.price).sort((a, b) => order(a.price, b.price) || a.index - b.index);
    const out = { rows, ready: sorted.length, skipped: rows.flatMap((r, i) => (r.state === 'part' || r.state === 'bad' ? [i] : [])), order: [], best: [], worst: [] };
    if (!sorted.length) return out;
    const low = sorted[0].price, high = sorted.at(-1).price;
    const scales = [1n];
    if (order(low, ONE) < 0) scales.push(order(mul(low, HUNDRED), ONE) >= 0 ? 100n : 1000n);
    const lines = (price) => scales.map((s) => per(price, s));
    const dearer = (price) => percent(mul(sub(div(price, low), ONE), HUNDRED));
    const differ = order(low, high) < 0;
    let place = 0;
    sorted.forEach(({ index, price }, i) => {
      if (!i || order(sorted[i - 1].price, price)) place = i + 1;
      const best = !order(price, low), worst = differ && !order(price, high), part = div(price, high);
      Object.assign(rows[index], { lines: lines(price), best: best && sorted.length > 1 && differ, worst });
      out.order.push({ index, place, dearer: best ? null : dearer(price), share: Number(part.n * 1000n / part.d) / 1000 });
      if (best) out.best.push(index);
      if (worst) out.worst.push(index);
    });
    if (differ) {
      out.dearer = dearer(high);
      out.saving = percent(mul(sub(ONE, div(low, high)), HUNDRED), { whole: true });
      out.gap = lines(sub(high, low));
    }
    return out;
  }

  const SHOWN = 5; // больше номеров подряд не перечисляем
  function names(list, many = 'Товары', one = 'Товар') {
    const ids = list.map((i) => String(i + 1));
    if (ids.length === 1) return `${one}${NBSP}${ids[0]}`;
    const rest = ids.length > SHOWN ? `ещё${NBSP}${ids.length - SHOWN + 1}` : ids.at(-1);
    return `${many}${NBSP}${ids.slice(0, Math.min(ids.length, SHOWN) - 1).join(', ')} и${NBSP}${rest}`;
  }
  function speech({ ready, rows, best, worst, saving }) {
    if (ready < 2) return '';
    const price = rows[best[0]].lines[0];
    if (!worst.length) return `Цена одинаковая: ${price}`;
    return `Выгоднее всего ${names(best, 'товары', 'товар')}: ${price}, ${saving} выгоднее самого дорогого`;
  }

  Calc.tools.prices = { clean, compare, names, speech, percent, blank, LIMIT, START, LONG };
})();
