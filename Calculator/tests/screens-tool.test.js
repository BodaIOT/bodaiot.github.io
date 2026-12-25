'use strict';
// Раздел «Экраны»: эталоны посчитаны на бумаге, правила пересчёта полей, вписывание, слова на двух языках, готовые размеры.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { i18n } = Calc;
const S = Calc.tools.screens;
const inside = (lang, fn) => { i18n.use(lang); try { return fn(); } finally { i18n.use('ru'); } };
const plain = (s) => String(s).replaceAll('\u00a0', ' ');
const near = (a, b, by, at) => assert.ok(Math.abs(a - b) <= by, `${at ?? ''} ${a}, а нужно ${b}`);
const screen = (w, h, d = null, lock = null) => ({ w, h, d, lock });
function random(seed) { return (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return 1 + Math.floor(seed / 2147483648 * n); }; }

test('сантиметры и плотность: эталоны', () => {
  for (const [w, h, d, cw, ch, ppi] of [
    [2560, 1440, 27, 59.77, 33.62, 108.79], // диагональ 2937,21 px; 27·2,54 = 68,58 см
    [3440, 1440, 34, 79.66, 33.35, 109.68], [1920, 1080, 24, 53.13, 29.89, 91.79], [3840, 2160, 55, 121.76, 68.49, 80.11], [1179, 2556, 6.1, 6.49, 14.07, 461.44], [1000, 1000, 10, 17.96, 17.96, 141.42],
  ]) {
    const s = screen(w, h, d), c = S.size(s);
    near(c.w, cw, 0.006, `${w}×${h} ширина`);
    near(c.h, ch, 0.006, `${w}×${h} высота`);
    near(S.density(s), ppi, 0.006, `${w}×${h} PPI`);
  }
  assert.equal(S.size(screen(1920, 1080)), null);
  assert.equal(S.density(screen(1920, 1080)), null);
  const s = screen(2560, 1440, 27);
  assert.deepEqual([S.words.pixels(s), S.words.size(s), S.words.density(s), S.words.mega(s), S.words.diagonal(15.6)].map(plain), ['2560 × 1440', '59,8 × 33,6 см', '109 PPI', '3,7 Мп', '15,6″']);
  inside('en', () => assert.deepEqual([S.words.size(s), S.words.inches(s), S.words.mega(s)].map(plain), ['59.8 × 33.6 cm', '23.5 × 13.2 in', '3.7 MP']));
});

test('пропорция: точная и привычная', () => {
  for (const [w, h, exact, name, how] of [
    [1920, 1080, '16:9', '16:9', 'exact'], [1920, 1200, '16:10', '16:10', 'exact'], [1280, 1024, '5:4', '5:4', 'exact'], [2256, 1504, '3:2', '3:2', 'exact'], [1000, 1000, '1:1', '1:1', 'exact'],
    [1440, 3120, '9:19,5', '9:19,5', 'exact'], [1080, 2400, '9:20', '9:20', 'exact'], [3840, 1080, '32:9', '32:9', 'exact'], [2100, 900, '21:9', '21:9', 'exact'],
    [1366, 768, '683:384', '16:9', 'near'], [1360, 768, '85:48', '16:9', 'near'], [1179, 2556, '131:284', '9:19,5', 'near'], [2560, 1097, '2560:1097', '21:9', 'near'],
    [2560, 1080, '64:27', '21:9', 'sold'], [3440, 1440, '43:18', '21:9', 'sold'], [3840, 1600, '12:5', '21:9', 'sold'], [1440, 3440, '18:43', '9:21', 'sold'],
    [4096, 2160, '256:135', null, null], [3024, 1964, '756:491', null, null], [1200, 630, '40:21', null, null],
  ]) {
    const r = S.named(w, h);
    assert.deepEqual([r.exact, r.name, r.how], [exact, name, how], `${w}×${h}`);
  }
  assert.equal(S.words.ratio(screen(1366, 768)), 'почти 16:9');
  assert.equal(S.words.ratio(screen(3440, 1440)), 'называют 21:9');
  assert.equal(S.words.ratio(screen(1920, 1080)), '');
  assert.equal(plain(S.words.ratio(screen(630, 1200))), '≈ 1:1,9');
  assert.equal(inside('en', () => S.named(1440, 3120).exact), '9:19.5');
});

test('поля: что от чего считается', () => {
  const s = screen(1920, 1200, 27);
  const edit = (from, field, text) => S.edit(from, field, text).screen;
  assert.deepEqual(edit(s, 'ratio', '16:9'), screen(1920, 1080, 27)); // 1920 и 16:9 → 1080
  assert.deepEqual(edit(s, 'w', '2 560'), screen(2560, 1200, 27));
  assert.deepEqual(edit(s, 'h', '1440'), screen(1920, 1440, 27));
  assert.deepEqual(edit(s, 'd', '15,6'), screen(1920, 1200, 15.6));
  assert.deepEqual(edit(s, 'd', '15.6″'), screen(1920, 1200, 15.6));
  assert.deepEqual(edit(s, 'd', ''), screen(1920, 1200));
  // Замочек: вторая сторона по пропорции, и округление не копится
  const locked = S.lock(screen(1920, 1080, 24));
  assert.deepEqual(locked.lock, [1920, 1080]);
  assert.deepEqual([edit(locked, 'w', '1366').h, edit(edit(locked, 'w', '7'), 'w', '1920').h, edit(locked, 'h', '1440').w], [768, 1080, 2560]);
  assert.deepEqual(edit(locked, 'ratio', '4:3').lock, [4, 3]);
  assert.equal(S.lock(locked).lock, null);
  // Сантиметры меняют диагональ, пиксели прежние — и у экрана без диагонали
  for (const field of ['cw', 'ch']) {
    const next = edit(screen(2560, 1440), field, field === 'cw' ? '59,77' : '33,62');
    near(next.d, 27, 0.005);
    assert.deepEqual([next.w, next.h], [2560, 1440]);
  }
  assert.deepEqual(S.turn({ ...screen(2560, 1440, 27, [16, 9]) }), screen(1440, 2560, 27, [9, 16]));
  assert.deepEqual(S.turn(S.turn(s)), s);
});

test('поля: ошибки', () => {
  const s = screen(1920, 1080, 24);
  for (const [field, text, error] of [
    ['w', '0', 'positive'], ['w', '-5', 'positive'], ['w', 'abc', 'number'], ['w', '19.2', 'whole'], ['w', '1920,5', 'whole'], ['w', '100001', 'big'], ['w', '9'.repeat(39), 'big'], ['w', '1e5', 'number'], ['h', '−1080', 'positive'],
    ['d', '0', 'positive'], ['d', '-27', 'positive'], ['d', 'x', 'number'], ['d', '10001', 'wide'], ['cw', '0', 'positive'], ['cw', '99999', 'wide'],
    ['ratio', '16:0', 'positive'], ['ratio', '16:9:1', 'ratio'], ['ratio', 'кино', 'ratio'], ['ratio', '16:', 'ratio'], ['ratio', '-16:9', 'positive'], ['ratio', '1:1000', 'far'], ['ratio', '100000:1', 'far'],
  ]) {
    const r = S.edit(s, field, text);
    assert.equal(r.error, error, `${field} ${text}`);
    assert.equal(r.screen, undefined);
    assert.ok(i18n.find(`screens.errors.${error}`));
  }
  for (const field of ['w', 'h', 'ratio', 'cw', 'ch']) assert.deepEqual(S.edit(s, field, ' '), { empty: true }, field);
  assert.equal(S.edit({ ...s, lock: [1, 5000] }, 'w', '2000').error, 'far');
  for (const [text, a, b] of [['16:9', 16, 9], ['16/9', 16, 9], ['16x9', 16, 9], ['16×9', 16, 9], ['16х9', 16, 9], ['1,85', 1.85, 1], ['2.39:1', 2.39, 1], ['19,5 : 9', 19.5, 9]]) assert.deepEqual(S.ratio(text).value, [a, b], text);
});

test('уголок: пиксели, замочек, сантиметры', () => {
  const s = screen(2560, 1440, 27);
  assert.deepEqual(S.stretch(s, 3000.4, 1000.6), screen(3000, 1001, 27));
  assert.deepEqual(S.stretch(s, -50, 1e9), screen(1, S.LIMIT, 27));
  const locked = S.lock(s), wide = S.stretch(locked, 5120, 2880);
  assert.deepEqual([wide.w, wide.h, wide.d], [5120, 2880, 27]);
  const cm = S.size(s), same = S.stretch(s, cm.w, cm.h, { unit: 'cm' });
  assert.deepEqual([same.w, same.h], [2560, 1440]);
  near(same.d, 27, 1e-9);
  const big = S.stretch(s, cm.w * 2, cm.h, { unit: 'cm' }); // плотность прежняя, пикселей вдвое больше
  assert.deepEqual([big.w, big.h], [5120, 1440]);
  near(S.density(big), S.density(s), 1e-9);
  const scaled = S.stretch(locked, cm.w * 32 / 27, cm.h * 32 / 27, { unit: 'cm' }); // замочек: та же картинка на экране побольше
  assert.deepEqual([scaled.w, scaled.h, scaled.d], [2560, 1440, 32]);
});

test('прилипание: рядом с известной пропорцией она точная, дальше и без него — нет', () => {
  const s = screen(1000, 1000);
  for (const { a, b, x, y } of S.KNOWN) {
    const k = 2000 / Math.max(a, b), w = a * k, h = b * k, r = S.stretch(s, w + 6, h - 5, { near: 12 });
    assert.equal(r.w * y, r.h * x, `${a}:${b} → ${r.w}×${r.h}`);
    assert.ok(Math.abs(r.w - w) <= 3 * x + 12, `${a}:${b}: прыгнул на ${r.w}`);
    assert.deepEqual([S.stretch(s, w + 6, h - 5).w, S.stretch(s, w + 6, h - 5).h], [Math.round(w + 6), Math.round(h - 5)]);
  }
  const far = S.stretch(s, 1450, 700, { near: 12 }); // между 20:9 и 16:9
  assert.deepEqual([far.w, far.h], [1450, 700]);
});

test('стрелки на уголке', () => {
  const s = screen(1920, 1080, 24), one = (o) => S.nudge(s, 'w', 1, o);
  assert.deepEqual([one().w, one({ fast: true }).w, S.nudge(s, 'h', -1).h], [1921, 1930, 1079]);
  assert.equal(S.nudge(S.lock(s), 'h', 1, { fast: true }).w, 1938); // 1090·16/9 = 1937,8
  assert.equal(S.nudge(S.lock(s), 'w', 1, { unit: 'cm' }).d, 24.1);
  assert.equal(S.nudge(S.lock(s), 'w', -1, { unit: 'cm', fast: true }).d, 23);
  const cm = one({ unit: 'cm' });
  assert.equal(cm.w, 1924); // 0,1 см = 3,6 точки при 91,8 PPI
  near(S.density(cm), S.density(s), 1e-9);
  assert.equal(S.nudge(screen(1, 5), 'w', -1).w, 1);
  assert.equal(S.nudge(screen(S.LIMIT, 5), 'w', 1).w, S.LIMIT);
});

test('вписать: эталоны', () => {
  const both = (a, b, c, d) => S.fit({ w: a, h: b }, { w: c, h: d });
  let r = both(1080, 1920, 1920, 1080); // 1080·1080/1920 = 607,5 → 608; полосы 1312 = 656 + 656
  assert.deepEqual([r.inside.w, r.inside.h, r.inside.x, r.inside.y], [608, 1080, [656, 656], [0, 0]]);
  assert.deepEqual([r.cover.w, r.cover.h, r.cover.y], [1920, 3413, [1166, 1167]]); // 1920·1920/1080 = 3413,3
  near(r.cover.lost, 0.6836, 0.0001);
  near(r.inside.scale, 0.5625, 1e-9);
  r = both(2560, 1080, 1920, 1080); // 64:27 в 16:9: 1920·1080/2560 = 810, полосы 270 = 135 + 135
  assert.deepEqual([r.inside.w, r.inside.h, r.inside.y], [1920, 810, [135, 135]]);
  assert.deepEqual([r.cover.w, r.cover.h, r.cover.x], [2560, 1080, [320, 320]]);
  near(r.cover.lost, 0.25, 1e-9);
  r = both(3440, 1440, 1920, 1080); // 803,7 → 804; полосы 276
  assert.deepEqual([r.inside.h, r.inside.y], [804, [138, 138]]);
  r = both(1000, 999, 1000, 1002); // нечётный остаток: 3 = 1 + 2
  assert.deepEqual(r.inside.y, [1, 2]);
  r = both(1280, 720, 3840, 2160);
  assert.deepEqual([r.inside.w, r.inside.h, r.inside.scale, r.inside.x, r.inside.y, r.cover.w, r.cover.h, r.cover.lost], [3840, 2160, 3, [0, 0], [0, 0], 3840, 2160, 0]);
});

test('вписать: случайные размеры, полосы и картинка дают экран ровно', () => {
  const next = random(7);
  for (let i = 0; i < 20000; i++) {
    const top = [40, 5000, S.LIMIT][i % 3], p = { w: next(top), h: next(top) }, s = { w: next(top), h: next(top) }, { inside: a, cover: b } = S.fit(p, s), at = JSON.stringify([p, s]);
    for (const [k, axis] of [['w', 'x'], ['h', 'y']]) {
      assert.equal(a[k] + a[axis][0] + a[axis][1], s[k], at);
      assert.equal(b[k] - b[axis][0] - b[axis][1], s[k], at);
      assert.ok([...a[axis], ...b[axis]].every((v) => Number.isInteger(v) && v >= 0), at);
      for (const r of [a, b]) assert.ok(r[axis][1] - r[axis][0] === 0 || r[axis][1] - r[axis][0] === 1, at);
      if (a[k] > 1) assert.ok(Math.abs(a[k] - p[k] * a.scale) <= 0.5 + 1e-6, at); // пропорция цела с точностью до округления
      assert.ok(Math.abs(b[k] - p[k] * b.scale) <= 0.5 + 1e-6, at);
    }
    assert.ok((a.w === s.w || a.h === s.h) && (b.w === s.w || b.h === s.h), at);
    assert.ok(b.lost >= 0 && b.lost < 1, at);
  }
});

test('случайные экраны: поля, уголок и поворот остаются в пределах и согласованы', () => {
  const next = random(11), ok = (s, at) => {
    for (const k of ['w', 'h']) assert.ok(Number.isInteger(s[k]) && s[k] >= 1 && s[k] <= S.LIMIT, at);
    assert.ok(s.d === null || (s.d > 0 && Number.isFinite(s.d)), at);
  };
  for (let i = 0; i < 6000; i++) {
    const s = { ...screen(next(8000), next(8000), i % 3 ? next(900) / 10 : null), lock: i % 2 ? [next(40), next(40)] : null }, at = JSON.stringify(s);
    const { exact } = S.named(s.w, s.h), [a, b] = exact.split(':').map((v) => Number(v.replace(',', '.')));
    assert.ok(Math.abs(a * s.h - b * s.w) < 1e-6, `${at} ${exact}`);
    if (s.d) {
      const c = S.size(s);
      near(Math.hypot(c.w, c.h) / 2.54, s.d, 1e-9, at);
      near(c.w / c.h, s.w / s.h, 1e-9 * s.w / s.h, at);
    }
    for (const unit of s.d ? ['px', 'cm'] : ['px']) {
      ok(S.stretch(s, next(9000) - 500, next(9000) - 500, { unit, near: i % 5 ? 20 : 0 }), at);
      ok(S.nudge(s, i % 4 ? 'w' : 'h', i % 7 ? 1 : -1, { unit, fast: i % 5 === 0 }), at);
    }
    const r = S.edit(s, 'w', String(next(9000)));
    if (r.screen) ok(r.screen, at); else assert.equal(r.error, 'far', at);
  }
});

const said = (a, b) => { const { who, text } = S.verdict(a, b, 1); return plain(i18n.t('screens.said', { who, text })); };
test('итог словами', () => {
  const a = screen(1920, 1080, 24), b = screen(2560, 1440, 27);
  assert.equal(said(a, b), 'Второй шире на 6,6 см, выше на 3,7 см, площадь больше на 27 %, пикселей больше в 1,8 раза');
  assert.equal(said(b, a), 'Второй уже на 6,6 см, ниже на 3,7 см, площадь меньше на 21 %, пикселей меньше в 1,8 раза');
  assert.equal(said(a, { ...a }), 'Второй точно такой же');
  assert.equal(said(a, screen(3840, 2160, 24)), 'Второй такого же размера, пикселей больше в 4 раза');
  assert.equal(said(screen(1920, 1080), screen(1920, 1200)), 'Второй такой же ширины, выше на 120 px, пикселей больше на 11 %');
  assert.equal(said(a, screen(1080, 1920, 24)), 'Второй уже на 23 см, выше на 23 см, площадь такая же, пикселей столько же');
  assert.equal(said(screen(100, 100), screen(500, 100)), 'Второй шире на 400 px, такой же высоты, пикселей больше в 5 раз');
  assert.equal(S.verdict(a, b, 3).who, 'Четвёртый');
  inside('en', () => {
    assert.equal(said(a, b), 'Second: 6.6 cm (2.6 in) wider, 3.7 cm (1.5 in) taller, 27% more area, 1.8× as many pixels');
    assert.equal(said(b, a), 'Second: 6.6 cm (2.6 in) narrower, 3.7 cm (1.5 in) shorter, 21% less area, 1.8× fewer pixels');
    assert.equal(said(a, { ...a }), 'Second: exactly the same');
  });
});

test('склонения: раз, раза', () => {
  const times = (n) => /в (.*)$/.exec(said(screen(100, 1), screen(Math.round(100 * n), 1)))[1];
  for (const [n, want] of [[1.5, '1,5 раза'], [2, '2 раза'], [2.5, '2,5 раза'], [4, '4 раза'], [5, '5 раз'], [5.3, '5,3 раза'], [11, '11 раз'], [12.4, '12 раз'], [21, '21 раз'], [22, '22 раза'], [104, '104 раза'], [111, '111 раз'], [1.96, '2 раза']]) assert.equal(times(n), want);
});

test('готовые размеры: настоящие числа, поиск на обоих языках', () => {
  assert.equal(new Set(S.presets.map((p) => p.id)).size, S.presets.length);
  for (const p of S.presets) {
    assert.ok(Number.isInteger(p.w) && Number.isInteger(p.h), p.id);
    if (p.d) { // плотность в пределах, какие бывают у такого рода экранов: опечатка в числе сразу видна
      const ppi = S.density(p), [low, high] = { monitors: [80, 220], laptops: [100, 260], phones: [220, 530], tvs: [45, 120] }[p.group];
      assert.ok(ppi >= low && ppi <= high, `${p.id}: ${ppi}`);
      assert.equal(p.group === 'phones', p.h > p.w, p.id);
    }
    for (const lang of i18n.langs) inside(lang, () => { const d = S.describe(p); assert.ok(d.name && d.group && d.note && d.code && !/screens\.|undefined|NaN/.test(JSON.stringify(d)), p.id); });
  }
  const all = ['custom', ...S.presets.map((p) => p.id)];
  for (const lang of i18n.langs) inside(lang, () => {
    const find = (q) => S.search(all, q);
    assert.deepEqual(find(''), all);
    assert.deepEqual(find('27 4k'), ['monitors-27-3840x2160']);
    assert.deepEqual(find('6.1 1179'), ['phones-6.1-1179x2556']);
    assert.deepEqual(find('6,1 1179x2556'), ['phones-6.1-1179x2556']);
    assert.ok(find('2560×1440').includes('monitors-27-2560x1440') && find('2560 х 1440').length === find('2560x1440').length);
    assert.ok(find('телефон').every((id) => id.startsWith('phones')) && find('tv').length === 9 && find('monitor 34').length === 1);
    assert.deepEqual(find('нет такого'), []);
  });
});

test('рисунок: всё помещается, кружки не налезают друг на друга', () => {
  const box = { w: 300, h: 220, pad: 30, gap: 34 };
  const sets = [[[2560, 1440], [1920, 1080]], [[1920, 1080], [1920, 1080], [1920, 1080], [1920, 1080]], [[3840, 1080], [1080, 1920]], [[5120, 1440], [1080, 2400], [1000, 1000], [2, 9000]], [[1, 100000], [100000, 1]], [[1920, 1080], [1921, 1081]], [[1, 1]]];
  for (const set of sets) for (const align of ['corner', 'center', 'side']) {
    const sizes = set.map(([w, h]) => ({ w, h })), view = S.view(sizes, align, box), rects = S.layout(sizes, align, view), at = `${align} ${JSON.stringify(set)}`;
    for (const r of rects) assert.ok(r.x >= 29.9 && r.y >= 29.9 && r.x + r.w <= 270.1 && r.y + r.h <= 190.1, at);
    if (align === 'side') for (let i = 1; i < rects.length; i++) near(rects[i].x - rects[i - 1].x - rects[i - 1].w, 34, 1e-6, at);
    for (let first = 0; first < set.length; first++) {
      const spots = S.badges(rects, first, 27);
      near(spots[first].x, rects[first].x + rects[first].w, 1e-9, at); // у выбранного кружок ровно на уголке
      for (let i = 0; i < set.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y) > 25.9, at); // кружок 24 px
    }
  }
  // Почти одинаковые: кружки стоят подряд, без пустых мест
  const close = [[2560, 1440], [1921, 1080], [2560, 1439]].map(([w, h]) => S.size(screen(w, h, 27))), rects = S.layout(close, 'corner', S.view(close, 'corner', { w: 290, h: 198, pad: 30, gap: 34 }));
  assert.ok(S.badges(rects, 2, 27).every((p) => p.x > rects[2].x + rects[2].w - 55));
});

test('разница меньше 0,05 дюйма: без «(0 in)»', () => inside('en', () => {
  assert.match(said(screen(2560, 1440, 27), screen(5120, 1440, 49)), /0\.1 cm taller/);
  assert.ok(!said(screen(2560, 1440, 27), screen(5120, 1440, 49)).includes('(0 in)'));
}));

test('мой экран: разрешение и чему верить', () => {
  const real = (width, height, dpr, more) => { const r = S.real({ width, height, dpr, ...more }); return [r.w, r.h, r.notes.join(), r.maybe && `${r.maybe.w}×${r.maybe.h} ${r.maybe.zoom}`]; };
  assert.deepEqual(real(1920, 1080, 1, { inner: 1920, outer: 1920 }), [1920, 1080, '', null]);
  assert.deepEqual(real(1536, 864, 1.25), [1920, 1080, 'round', null]);
  assert.deepEqual(real(1707, 960, 1.5), [2560, 1440, 'round', null]); // 2560,5: браузер округлил 1706,67
  assert.deepEqual(real(1097, 617, 1.75), [1920, 1080, 'round', null]);
  assert.deepEqual(real(960, 1707, 1.5), [1440, 2560, 'round', null]);
  assert.deepEqual(real(1920, 1080, 1.1, { inner: 1745, outer: 1920 }), [2112, 1188, 'round', '1920×1080 1.1']); // Chrome, страница увеличена
  assert.deepEqual(real(1920, 1080, 1.25, { inner: 1536, outer: 1920 })[3], '1920×1080 1.25');
  assert.deepEqual(real(1536, 864, 1.25, { inner: 1229, outer: 1536 })[3], null); // боковая панель браузера: число и так ходовое
});

test('мой экран: частота по меткам кадров', () => {
  const stamps = (hz, n = 90, noise = 0) => { const next = random(3), out = [0]; for (let i = 1; i < n; i++) out.push(i * 1000 / hz + noise * (next(100) / 100 - 0.5)); return out; };
  for (const hz of [24, 30, 50, 60, 75, 90, 120, 144, 165, 240, 360]) assert.equal(S.hertz(stamps(hz, 90, 0.1)), hz);
  assert.equal(S.hertz(stamps(59.94)), 60);
  assert.equal(S.hertz(stamps(143.98)), 144);
  assert.equal(S.hertz(stamps(41)), 41);
  assert.equal(S.hertz(stamps(60).filter((_, i) => i % 9)), 60); // пропущенные кадры
  assert.equal(S.hertz(stamps(60, 10)), null);
  assert.equal(S.hertz([]), null);
  assert.equal(S.hertz(Array.from({ length: 60 }, (_, i) => i * i * 7)), null);
  assert.deepEqual(S.rank(screen(2560, 1440)).map((r) => plain(r.text)), ['у вас больше в 4 раза', 'у вас больше в 1,8 раза', 'столько же, сколько у вас', 'у вас меньше в 2,3 раза']);
});

test('цвета экранов: на своём фоне и под номером видны в обеих темах', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../css/theme.css'), 'utf8'), { contrast } = Calc.ui.settings;
  const parts = { dark: css.split('[data-theme="dark"] {')[1].split('}')[0], light: css.split('[data-theme="light"] {')[1].split('}')[0] };
  for (const [theme, part] of Object.entries(parts)) {
    const color = (name) => new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(part)[1];
    for (const n of [1, 2, 3, 4]) for (const back of ['page', 'header', 'on-screen']) assert.ok(contrast(color(`screen-${n}`), color(back)) >= 4.5, `${theme} ${n} на ${back}`);
  }
});
