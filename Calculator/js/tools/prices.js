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
  const { i18n } = Calc, { t } = i18n;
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
    const say = (n, options) => t('prices.percent', { n: format(n, options) }), least = fraction(1n, 100n), most = fraction(999n, 10n);
    if (order(v, least) < 0) return t('prices.less', { percent: say(least) });
    if (whole && order(v, most) > 0) return t('prices.more', { percent: say(most) });
    return say(v, { places: order(v, ONE) < 0 ? 2 : order(v, fraction(1000n)) < 0 ? 1 : 0 });
  }

  const money = (v) => t('prices.money', { n: format(v, { pad: true }) });
  const per = (price, scale) => t('prices.per', { price: money(mul(price, fraction(scale))), n: format(fraction(scale)) });
  // «1000 ₽», «1000 руб.», «₽1000»: на любом языке понятны слова обоих. Длинные раньше: «руб.», потом «р.»
  const SUFFIXES = i18n.langs.flatMap((lang) => i18n.words[lang].prices.suffixes).map((s) => s.toLowerCase()).sort((a, b) => b.length - a.length);
  function bare(cost) {
    const s = String(cost).trim().replace(/^₽/, ''), low = s.toLowerCase(), found = SUFFIXES.find((x) => low.endsWith(x));
    return found ? s.slice(0, -found.length) : s;
  }

  function check({ cost, amount }) {
    const c = read(bare(cost)), a = read(amount);
    if (c === undefined && a === undefined && !String(cost).trim()) return { state: 'empty' };
    const wrong = (note, field) => ({ state: 'bad', note, field });
    if (c === null) return wrong(t('prices.costNumber'), 'cost');
    if (a === null) return wrong(t('prices.amountNumber'), 'amount');
    if (c && c.n <= 0n) return wrong(t('prices.costPositive'), 'cost');
    if (a && a.n <= 0n) return wrong(t('prices.amountPositive'), 'amount');
    if (!c) return { state: 'part', note: t('prices.costLeft') };
    if (!a) return { state: 'part', note: t('prices.amountLeft') };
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
  function names(list, { inside = false } = {}) { // inside — внутри фразы, с маленькой буквы
    const ids = list.map((i) => String(i + 1)), word = (one) => t(`prices.${one ? 'one' : 'many'}${inside ? 'Inside' : ''}`);
    if (ids.length === 1) return `${word(true)}${NBSP}${ids[0]}`;
    const last = ids.length > SHOWN ? t('prices.others', { n: ids.length - SHOWN + 1 }) : ids.at(-1);
    return `${word(false)}${NBSP}${t('prices.and', { list: ids.slice(0, Math.min(ids.length, SHOWN) - 1).join(', '), last })}`;
  }
  function speech({ ready, rows, best, worst, saving }) {
    if (ready < 2) return '';
    const [price] = rows[best[0]].lines;
    return worst.length ? t('prices.spokenBest', { items: names(best, { inside: true }), price, saving }) : t('prices.spokenTie', { price });
  }

  Calc.tools.prices = { clean, compare, names, speech, percent, blank, LIMIT, START, LONG };
})();
