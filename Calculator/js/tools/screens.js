'use strict';
// Размеры экранов: пропорции, сантиметры, плотность, вписывание картинки, сравнение словами. DOM здесь нет.
//
// Экран: { w, h, d, lock }     w и h — целые пиксели; d — диагональ в дюймах или null, пока её не ввели;
//                              lock — null или [a, b]: пропорция, которую держит замочек
//
//   edit(s, поле, текст)       набрали в поле: w, h, ratio, d, cw, ch → { screen } | { error } | { empty: true }
//   turn(s), lock(s)           повернуть; закрыть или открыть замочек
//   stretch(s, x, y, { unit, near })   потянули за уголок: новый размер в пикселях или сантиметрах; near — радиус прилипания
//                              в тех же единицах, 0 — не прилипать. s — экран, каким он был до перетаскивания
//   nudge(s, ось, шаг, { unit, fast }) стрелки на уголке
//   size(s) → { w, h } в сантиметрах или null    density(s) — PPI или null      named(w, h) — пропорция
//   fit(картинка, экран)       полосы, обрезка и новые размеры, всё в целых пикселях
//   verdict(first, s, номер)   сравнение с первым экраном словами
//   view, layout, badges       где рисовать прямоугольники и кружки с номерами
//   real({ … }), hertz(метки)  что показывает «Мой экран»
//
// ЧТО ОТ ЧЕГО СЧИТАЕТСЯ
//   Пиксели и диагональ независимы: это два числа из описания экрана. Сантиметры и PPI всегда следуют из них, точки квадратные.
//   Ширина или высота в пикселях   вторая сторона прежняя; замочек закрыт — вторая по пропорции. Диагональ прежняя
//   Пропорция                      ширина прежняя, высота по пропорции. Диагональ прежняя
//   Диагональ                      пиксели прежние
//   Сантиметры                     пиксели прежние, меняется диагональ
//   Уголок, в пикселях             как поля ширины и высоты вместе
//   Уголок, в сантиметрах          плотность прежняя, пиксели следуют за размером; замочек закрыт — пиксели прежние, меняется диагональ
(function () {
  const { read, format, fraction, NBSP } = Calc.tools.number;
  const { i18n } = Calc, { t } = i18n;
  const LIMIT = 100000, WIDEST = 10000, COUNT = 4, INCH = 2.54; // пикселей в стороне, дюймов в диагонали, экранов
  const NEAR = 0.01; // «почти 16:9»: отличие до 1 %

  // ---- Числа ----
  const say = (v, places = 0) => format(fraction(BigInt(Math.round(v * 10 ** places)), 10n ** BigInt(places)), { places });
  function number(text) {
    const v = read(String(text).trim().replace(/["”″]$/, ''));
    return v ? Number(v.n) / Number(v.d) : v;
  }
  function amount(text, most, whole) {
    const value = number(text);
    if (value === undefined) return { empty: true };
    if (value === null) return { error: 'number' };
    if (value <= 0) return { error: 'positive' };
    if (value > most) return { error: whole ? 'big' : 'wide' };
    return whole && !Number.isInteger(value) ? { error: 'whole' } : { value };
  }
  const pixels = (text) => amount(text, LIMIT, true), inches = (text) => amount(text, WIDEST, false);
  // '16:9', '16/9', '16x9', '1,85', '2.39:1'; \u0445 — русская буква, её набирают вместо x
  function ratio(text) {
    const parts = String(text).split(/[:/×x*\u0445]/i);
    if (!String(text).trim()) return { empty: true };
    if (parts.length > 2) return { error: 'ratio' };
    const [a, b] = [number(parts[0]), parts.length > 1 ? number(parts[1]) : 1];
    if (a === undefined || b === undefined || a === null || b === null) return { error: 'ratio' };
    return a > 0 && b > 0 ? { value: [a, b] } : { error: 'positive' };
  }

  // ---- Пропорция ----
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  // x:y — та же пропорция в наименьших целых (19,5:9 это 13:6): они нужны прилипанию
  const KNOWN = [[1, 1], [5, 4], [4, 3], [3, 2], [16, 10], [16, 9], [19.5, 9], [20, 9], [21, 9], [32, 9]].flatMap(([a, b]) => {
    const g = gcd(a * 2, b * 2), one = { a, b, x: a * 2 / g, y: b * 2 / g };
    return a === b ? [one] : [one, { a: b, b: a, x: one.y, y: one.x }];
  });
  const spell = (a, b) => `${say(a, 1)}:${say(b, 1)}`;
  // { exact: '64:27', name: '21:9', how }   how: 'exact' — название и есть пропорция; 'near' — почти; 'sold' — так называют
  // в продаже (21:9 пишут на экранах от 2,33:1 до 2,4:1); null — названия нет, value — десятичная запись
  function named(w, h) {
    const g = gcd(w, h), long = Math.max(w, h) / Math.min(w, h);
    const same = KNOWN.find((k) => k.x * h === k.y * w);
    if (same) return { exact: spell(same.a, same.b), name: spell(same.a, same.b), how: 'exact' };
    const exact = `${w / g}:${h / g}`, off = (k) => Math.abs(Math.log(w * k.b / (h * k.a)));
    const near = KNOWN.filter((k) => off(k) < NEAR && (k.a + k.b !== 30 || off(k) < 0.003)).sort((a, b) => off(a) - off(b))[0];
    if (near) return { exact, name: spell(near.a, near.b), how: 'near' };
    if (long > 2.31 && long < 2.41) return { exact, name: w > h ? '21:9' : '9:21', how: 'sold' };
    return { exact, name: null, how: null, value: w >= h ? `${say(w / h, 2)}:1` : `1:${say(h / w, 2)}` };
  }

  // ---- Экран ----
  const diagonal = (s) => Math.hypot(s.w, s.h);
  const size = (s) => (s.d ? { w: s.d * INCH * s.w / diagonal(s), h: s.d * INCH * s.h / diagonal(s) } : null);
  const density = (s) => (s.d ? diagonal(s) / s.d : null);
  const good = (v) => v >= 1 && v <= LIMIT;
  const turn = (s) => ({ ...s, w: s.h, h: s.w, lock: s.lock && [s.lock[1], s.lock[0]] });
  const lock = (s) => ({ ...s, lock: s.lock ? null : [s.w, s.h] });

  function edit(s, field, text) {
    if (field === 'w' || field === 'h') {
      const { value, ...bad } = pixels(text);
      if (!value) return bad;
      const next = { ...s, [field]: value };
      if (s.lock) {
        const [a, b] = s.lock, other = field === 'w' ? 'h' : 'w';
        next[other] = Math.round(field === 'w' ? value * b / a : value * a / b);
        if (!good(next[other])) return { error: 'far' };
      }
      return { screen: next };
    }
    if (field === 'ratio') {
      const { value, ...bad } = ratio(text);
      if (!value) return bad;
      const h = Math.round(s.w * value[1] / value[0]);
      return good(h) ? { screen: { ...s, h, lock: s.lock && value } } : { error: 'far' };
    }
    const { value, ...bad } = inches(text);
    if (field === 'd') return bad.empty ? { screen: { ...s, d: null } } : value ? { screen: { ...s, d: value } } : bad;
    if (!value) return bad;
    const d = value / INCH * diagonal(s) / (field === 'cw' ? s.w : s.h);
    return d <= WIDEST ? { screen: { ...s, d } } : { error: 'wide' };
  }

  const clamp = (v) => Math.max(1, Math.min(LIMIT, Math.round(v)));
  const tenth = (d) => Math.max(0.1, Math.min(WIDEST, Math.round(d * 10) / 10));
  // Точка на луче из угла с наклоном a:b, ближайшая к (x, y): сколько раз взять (a, b)
  const along = (x, y, a, b) => Math.max(0, (x * a + y * b) / (a * a + b * b));
  function hold(k, a, b) { // обе стороны в пределах, пропорция цела
    k = Math.min(LIMIT / Math.max(a, b), Math.max(1 / Math.min(a, b), k));
    return { w: clamp(a * k), h: clamp(b * k) };
  }
  function stretch(s, x, y, { unit = 'px', near = 0 } = {}) {
    const ppi = density(s), scale = unit === 'cm' ? ppi / INCH : 1; // пикселей в единице
    x *= scale; y *= scale; near *= scale;
    if (unit === 'cm' && s.lock) return { ...s, d: tenth(s.d * along(x, y, s.w, s.h)) };
    let next;
    if (s.lock) next = hold(along(x, y, ...s.lock), ...s.lock);
    else {
      next = { w: clamp(x), h: clamp(y) };
      const off = (k) => Math.abs(x * k.y - y * k.x) / Math.hypot(k.x, k.y);
      const magnet = near && x > 0 && y > 0 ? KNOWN.filter((k) => off(k) < near).sort((a, b) => off(a) - off(b))[0] : null;
      if (magnet) { // целое число раз: пропорция получается точной
        const k = Math.max(1, Math.min(Math.floor(LIMIT / Math.max(magnet.x, magnet.y)), Math.round(along(x, y, magnet.x, magnet.y))));
        next = { w: magnet.x * k, h: magnet.y * k };
      }
    }
    return { ...s, ...next, d: unit === 'cm' ? Math.min(WIDEST, diagonal(next) / ppi) : s.d };
  }
  function nudge(s, axis, step, { unit = 'px', fast = false } = {}) {
    if (unit === 'cm' && s.lock) return { ...s, d: tenth(s.d + step * (fast ? 1 : 0.1)) };
    const ppi = density(s), by = unit === 'cm' ? Math.max(1, Math.round(ppi / INCH / (fast ? 1 : 10))) : fast ? 10 : 1;
    const next = { ...s, [axis]: clamp(s[axis] + step * by) };
    if (s.lock) {
      const [a, b] = s.lock, other = Math.round(axis === 'w' ? next.w * b / a : next.h * a / b);
      if (!good(other)) return s;
      next[axis === 'w' ? 'h' : 'w'] = other;
    }
    return { ...next, d: unit === 'cm' ? Math.min(WIDEST, diagonal(next) / ppi) : s.d };
  }

  // ---- Вписать ----
  // Полосы + картинка = экран ровно; лишний пиксель справа или снизу
  const halves = (n) => [Math.floor(n / 2), n - Math.floor(n / 2)];
  function fit(p, s) {
    const wide = p.w * s.h - s.w * p.h; // больше нуля — картинка шире экрана по пропорции
    const byWidth = { w: s.w, h: Math.max(1, Math.round(s.w * p.h / p.w)) }, byHeight = { w: Math.max(1, Math.round(s.h * p.w / p.h)), h: s.h };
    const inside = wide >= 0 ? byWidth : byHeight, cover = wide >= 0 ? byHeight : byWidth;
    const rates = [s.w / p.w, s.h / p.h];
    return {
      inside: { ...inside, scale: Math.min(...rates), x: halves(s.w - inside.w), y: halves(s.h - inside.h) },
      cover: { ...cover, scale: Math.max(...rates), x: halves(cover.w - s.w), y: halves(cover.h - s.h), lost: 1 - s.w * s.h / (cover.w * cover.h) },
    };
  }

  // ---- Слова ----
  const inchesOf = (cm) => say(cm / INCH, 1);
  const cross = (w, h) => `${w}${NBSP}×${NBSP}${h}`;
  const cm = (text) => t('screens.cm', { size: text }), inch = (text) => t('screens.inch', { size: text });
  const words = {
    pixels: (s) => cross(s.w, s.h),
    diagonal: (d) => `${say(d, d < 100 ? 2 : 0)}″`,
    size: (s) => { const c = size(s); return cm(cross(say(c.w, 1), say(c.h, 1))); },
    inches: (s) => { const c = size(s); return inch(cross(inchesOf(c.w), inchesOf(c.h))); },
    density: (s) => t('screens.ppi', { n: say(density(s)) }),
    mega: (s) => { const n = s.w * s.h / 1e6; return t('screens.mega', { n: n < 0.01 ? `<${say(0.01, 2)}` : say(n, n < 1 ? 2 : 1) }); },
    ratio(s) { // пояснение к точной пропорции; пусто, если она и так названа привычно
      const r = named(s.w, s.h);
      return r.how === 'exact' ? '' : r.how === 'near' ? t('screens.near', { name: r.name }) : r.how ? t('screens.sold', { name: r.name }) : `≈${NBSP}${r.value}`;
    },
  };
  const percent = (v) => t('screens.percent', { n: say(v, v < 0.1 ? 2 : v < 10 ? 1 : 0) });
  // «в 1,8 раза», «в 5 раз». Дробному числу по-русски всегда «раза»
  function times(r) {
    const places = r < 10 ? 1 : 0, n = Math.round(r * 10 ** places) / 10 ** places;
    return t(`screens.times.${Number.isInteger(n) ? i18n.plural(n) : i18n.lang === 'ru' ? 'few' : 'other'}`, { n: say(n, places) });
  }
  // how('screens.pixels', b, a): «пикселей больше на 32 %», от полутора — «в 1,8 раза»; у меньшего процент считается от первого
  function how(key, b, a) {
    if (Math.abs(b / a - 1) < 5e-4) return t(`${key}.same`);
    const more = b > a, r = more ? b / a : a / b;
    return t(`${key}.${more ? 'more' : 'less'}${r >= 1.5 ? 'Times' : ''}`, { n: r >= 1.5 ? times(r) : percent(100 * (more ? r - 1 : 1 - 1 / r)) });
  }
  function length(d, physical) {
    if (!physical) return t('screens.px', { n: String(d) });
    const text = cm(say(d, d < 10 ? 1 : 0));
    return i18n.lang === 'en' && d >= 0.05 * INCH ? `${text} (${inch(inchesOf(d))})` : text;
  }
  function clauses(first, s) {
    const physical = !!(first.d && s.d), a = physical ? size(first) : first, b = physical ? size(s) : s;
    const same = (x, y) => Math.abs(x - y) < (physical ? 0.05 : 0.5);
    const side = (k, more, less) => (b[k] > a[k] ? t(more, { n: length(b[k] - a[k], physical) }) : t(less, { n: length(a[k] - b[k], physical) }));
    const [eqW, eqH] = [same(a.w, b.w), same(a.h, b.h)], twins = first.w === s.w && first.h === s.h;
    if (eqW && eqH && twins) return [t('screens.twin')];
    const out = eqW && eqH ? [t('screens.sameSize')] : [eqW ? t('screens.sameWidth') : side('w', 'screens.wider', 'screens.narrower'), eqH ? t('screens.sameHeight') : side('h', 'screens.taller', 'screens.shorter')];
    if (physical && !(eqW && eqH)) out.push(how('screens.area', b.w * b.h, a.w * a.h));
    out.push(how('screens.pixels', s.w * s.h, first.w * first.h));
    return out;
  }
  const verdict = (first, s, i) => ({ who: i18n.find('screens.order')[i], text: clauses(first, s).join(', ') });

  // ---- Рисунок ----
  // sizes — [{ w, h }] в одних единицах; box — { w, h, pad, gap } в px. view — масштаб и начало: пока тянут уголок,
  // вызывающий держит прежний view, и под рукой ничего не прыгает
  function view(sizes, align, { w, h, pad, gap }) {
    const gaps = align === 'side' ? gap * (sizes.length - 1) : 0;
    const wide = align === 'side' ? sizes.reduce((n, s) => n + s.w, 0) : Math.max(...sizes.map((s) => s.w)), high = Math.max(...sizes.map((s) => s.h));
    const scale = Math.max(1e-9, Math.min(Math.max(1, w - 2 * pad - gaps) / wide, Math.max(1, h - 2 * pad) / high));
    return { scale, x: (w - wide * scale - gaps) / 2, y: (h - high * scale) / 2, cx: w / 2, cy: h / 2, gap };
  }
  function layout(sizes, align, { scale, x, y, cx, cy, gap }) {
    let left = x;
    return sizes.map((s) => {
      const w = s.w * scale, h = s.h * scale;
      if (align === 'center') return { x: cx - w / 2, y: cy - h / 2, w, h };
      const out = { x: align === 'side' ? left : x, y, w, h };
      left += w + gap;
      return out;
    });
  }
  // Кружки с номерами на уголках. Уголки совпали — следующий сдвигается по нижней стороне своего экрана, потом по правой
  function badges(rects, first, step) {
    const out = [], placed = [];
    const free = (p) => placed.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= step - 1);
    for (const i of [first, ...rects.keys()].filter((v, n, all) => rects[v] && all.indexOf(v) === n)) {
      const r = rects[i], at = { x: r.x + r.w, y: r.y + r.h }, spots = [at], steps = [1, 2, 3, 4, 5, 6];
      for (const k of steps) if (k * step <= r.w) spots.push({ x: at.x - k * step, y: at.y });
      for (const k of steps) if (k * step <= r.h) spots.push({ x: at.x, y: at.y - k * step });
      for (const k of steps) spots.push({ x: at.x + k * step, y: at.y });
      placed.push(out[i] = spots.find(free) ?? at);
    }
    return out;
  }

  // ---- Готовые размеры ----
  // [диагональ, ширина, высота]; у видео вместо диагонали имя из словаря
  const GROUPS = {
    monitors: [[19, 1280, 1024], [21.5, 1920, 1080], [23.8, 1920, 1080], [24, 1920, 1200], [27, 1920, 1080], [27, 2560, 1440], [27, 3840, 2160], [27, 5120, 2880], [29, 2560, 1080], [31.5, 2560, 1440], [31.5, 3840, 2160], [34, 3440, 1440], [37.5, 3840, 1600], [49, 3840, 1080], [49, 5120, 1440]],
    laptops: [[11.6, 1366, 768], [13.3, 1920, 1080], [13.3, 2560, 1600], [13.5, 2256, 1504], [13.6, 2560, 1664], [14, 1920, 1200], [14, 2880, 1800], [14.2, 3024, 1964], [15.6, 1366, 768], [15.6, 1920, 1080], [16, 2560, 1600], [16.2, 3456, 2234], [17.3, 1920, 1080]],
    phones: [[4.7, 750, 1334], [5.4, 1080, 2340], [6.1, 1170, 2532], [6.1, 1179, 2556], [6.2, 1080, 2340], [6.3, 1206, 2622], [6.5, 720, 1600], [6.5, 1080, 2400], [6.7, 1290, 2796], [6.8, 1440, 3120], [6.9, 1320, 2868], [10.2, 1620, 2160], [10.9, 1640, 2360], [12.9, 2048, 2732]],
    tvs: [[32, 1366, 768], [32, 1920, 1080], [43, 3840, 2160], [50, 3840, 2160], [55, 3840, 2160], [65, 3840, 2160], [75, 3840, 2160], [75, 7680, 4320], [85, 3840, 2160]],
    video: [['hd', 1280, 720], ['fullhd', 1920, 1080], ['qhd', 2560, 1440], ['uhd', 3840, 2160], ['dci', 4096, 2160], ['eightk', 7680, 4320], ['vertical', 1080, 1920], ['square', 1080, 1080], ['portrait', 1080, 1350], ['link', 1200, 630]],
  };
  const presets = Object.entries(GROUPS).flatMap(([group, list]) => list.map(([d, w, h]) => ({ id: `${group}-${d}-${w}x${h}`, group, name: typeof d === 'string' ? d : null, w, h, d: typeof d === 'number' ? d : null })));
  const NICK = { 720: 'hd 720p', 1080: 'full hd fhd 1080p', 1440: 'qhd 2k 1440p', 2160: 'uhd 4k 2160p', 2880: '5k 2880p', 4320: '8k uhd 4320p' };
  const nick = (p) => (named(p.w, p.h).name === '16:9' || p.name === 'dci' ? NICK[p.h] ?? '' : '');
  function describe(p) { // строка списка выбора
    const r = named(p.w, p.h);
    return {
      id: p.id, group: t(`screens.groups.${p.group}`), name: p.name ? t(`screens.sizes.${p.name}`) : words.diagonal(p.d), code: `${p.w}×${p.h}`,
      note: [r.name ?? r.exact, ...(p.d ? [words.density(p)] : [])].join(' · '),
    };
  }
  // Каждое слово запроса есть в группе, диагонали, размере, пропорции или в ходовом названии: '27 4k', '2560x1440', 'phone 6.1'
  function search(ids, query) {
    const plain = (s) => s.toLowerCase().replace(/[×\u0445]/g, 'x').replace(/(\d),(\d)/g, '$1.$2').replace(/["″]/g, '');
    const asked = query.toLowerCase().replace(/(\d)\s*[x×*\u0445]\s*(\d)/g, '$1x$2').replace(/(\d),(\d)/g, '$1.$2').replace(/["″]/g, '').split(/\s+/).filter(Boolean);
    return ids.filter((id) => {
      const p = presets.find((q) => q.id === id);
      if (!p) return !asked.length;
      const names = i18n.langs.flatMap((lang) => { const s = i18n.words[lang].screens; return [s.groups[p.group], p.name ? s.sizes[p.name] : '']; }).join(' ').toLowerCase();
      const facts = plain([p.d ?? '', `${p.w}x${p.h}`, p.h, named(p.w, p.h).name ?? '', nick(p)].join(' ')).split(/\s+/);
      return asked.every((q) => names.includes(q) || facts.some((w) => w.startsWith(q)));
    });
  }

  // ---- Мой экран ----
  const STANDARDS = [['720p', 1280, 720], ['1080p', 1920, 1080], ['1440p', 2560, 1440], ['4K', 3840, 2160]].map(([name, w, h]) => ({ name, w, h }));
  const COMMON = [...presets.map((p) => [p.w, p.h]), [1024, 768], [1280, 800], [1360, 768], [1440, 900], [1600, 900], [1680, 1050], [1920, 1280], [2048, 1152], [2160, 1440], [2400, 1600], [2560, 1600], [2880, 1620], [2880, 1920], [3000, 2000], [3200, 1800], [3200, 2000], [3840, 2400], [5120, 2160], [6016, 3384]];
  const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  function common(w, h, by = 0) { // ходовое разрешение не дальше by, стороны в том же порядке
    const close = COMMON.filter(([a, b]) => Math.abs(Math.max(a, b) - Math.max(w, h)) <= by && Math.abs(Math.min(a, b) - Math.min(w, h)) <= by);
    if (!close.length) return null;
    const [a, b] = close[0];
    return (a > b) === (w > h) ? { w: a, h: b } : { w: b, h: a };
  }
  // Браузер отдаёт размер экрана целым в логических точках, поэтому при дробном масштабе ошибка до половины точки: если рядом
  // есть ходовое разрешение, это оно. Масштаб страницы у Chrome входит в dpr, а в размер экрана нет, и число выходит завышенным.
  // Настоящее тогда получится делением; это догадка, поэтому она идёт отдельно (maybe), а не вместо числа.
  //   → { w, h, notes, maybe: { w, h, zoom } | null }    notes: 'hidden', 'apple', 'round'
  function real({ width, height, dpr, inner = 0, outer = 0, apple = false, hidden = false }) {
    const whole = Number.isInteger(dpr), near = common(width * dpr, height * dpr, whole ? 0 : dpr / 2 + 0.01);
    const out = near ?? { w: Math.round(width * dpr), h: Math.round(height * dpr) };
    const notes = hidden ? ['hidden'] : apple ? ['apple'] : whole ? [] : ['round'];
    let maybe = null;
    if (!near && !apple && !hidden && inner && outer) {
      const rate = outer / inner;
      for (const zoom of ZOOMS.filter((z) => Math.abs(z / rate - 1) < 0.06).sort((a, b) => Math.abs(a - rate) - Math.abs(b - rate))) {
        const found = common(width * dpr / zoom, height * dpr / zoom, dpr);
        if (found && !maybe) maybe = { ...found, zoom };
      }
    }
    return { ...out, notes, maybe };
  }
  const RATES = [24, 25, 30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 175, 180, 200, 240, 280, 300, 360, 480, 500];
  // По меткам времени кадров, мс. Промежутки у середины, чтобы пропущенный кадр не мешал. Мало кадров или разнобой — null
  function hertz(stamps) {
    const gaps = stamps.slice(1).map((v, i) => v - stamps[i]).filter((v) => v > 0).sort((a, b) => a - b);
    if (gaps.length < 20) return null;
    const middle = gaps[gaps.length >> 1], steady = gaps.filter((g) => Math.abs(g / middle - 1) < 0.25);
    if (steady.length < gaps.length * 0.6) return null;
    const rate = 1000 * steady.length / steady.reduce((a, b) => a + b, 0);
    const known = RATES.slice().sort((a, b) => Math.abs(a - rate) - Math.abs(b - rate))[0];
    return Math.abs(known / rate - 1) < 0.03 ? known : Math.round(rate);
  }
  const rank = (s) => STANDARDS.map((p) => ({ ...p, text: how('screens.yours', s.w * s.h, p.w * p.h) })); // место среди 720p … 4K

  const start = () => [{ w: 2560, h: 1440, d: 27, lock: null }, { w: 1920, h: 1080, d: 24, lock: null }];
  Calc.tools.screens = {
    LIMIT, COUNT, STANDARDS, KNOWN, start, say, pixels, inches, ratio, named, size, density, turn, lock, edit, stretch, nudge, fit, percent,
    words, verdict, view, layout, badges, presets, describe, search, real, hertz, rank,
  };
})();
