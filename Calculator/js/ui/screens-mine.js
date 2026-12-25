'use strict';
// Вкладка «Мой экран» раздела «Экраны»: что браузер знает о мониторе, место среди 720p … 4K, диагональ, проверка на весь экран.
//
//   const view = Calc.ui.monitors.mine({ state, signal, send(экран) });   view.main, view.side, view.show(), view.hide(), view.draw()
// Числа из браузера ненадёжны, что и когда врёт — описано у real() в js/tools/screens.js. Диагональ браузер не знает: её вводят,
// она одна во всём разделе хранится между запусками (ключ screen).
(function () {
  const { t } = Calc.i18n;
  const { store } = Calc.ui;
  const { make, button, put, field, speaker } = Calc.ui.parts;
  const { stored, shown } = Calc.tools.number;
  const tool = Calc.tools.screens, { words, say } = tool;
  const KEY = 'screen', FRAMES = 90, WAIT = 4000, CHECK = 1000; // кадров на измерение и сколько мс их ждать; мс: перенос окна на другой монитор события не даёт

  const agent = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
  function read() {
    const { screen } = window, tall = matchMedia('(orientation: portrait)').matches;
    let { width, height } = screen;
    if (apple && tall !== height > width) [width, height] = [height, width]; // iPhone не меняет стороны при повороте
    const hidden = /Firefox/.test(agent) && width === window.innerWidth && height === window.innerHeight && !document.fullscreenElement;
    return { width, height, dpr: window.devicePixelRatio || 1, inner: window.innerWidth, tall: window.innerHeight, outer: window.outerWidth, depth: screen.colorDepth, apple, hidden };
  }

  function mine({ state, signal, send }) {
    const stand = (name, w, h, most, className) => { const el = make('div', className, name ? make('span', '', name) : ''); Object.assign(el.style, { width: `${100 * w / most.w}%`, height: `${100 * h / most.h}%` }); return el; };
    const main = make('div', 'mon-mine'), facts = make('dl', 'facts mon-facts');
    const saved = store.get(KEY)?.diagonal;
    let text = typeof saved === 'string' ? shown(saved.slice(0, 20)) : '', info = read(), real = tool.real(info), rate = null, busy = false, timer = 0, frame = 0, late = 0, open = false;

    // ---- Диагональ ----
    const diagonal = field(t('screens.me.diagonal'), { mode: 'decimal', placeholder: '27' }), actual = make('p', 'mon-actual'), error = make('p', 'mon-error bad');
    diagonal.input.value = text;
    diagonal.input.addEventListener('input', () => {
      text = diagonal.input.value;
      const { value, empty } = tool.inches(text);
      if (value) store.set(KEY, { diagonal: stored(text) }); else if (empty) store.drop(KEY);
      drawSize();
    });
    const inches = () => tool.inches(text).value ?? null;
    const mine = () => ({ w: real.w, h: real.h, d: inches(), lock: null, own: true });
    const plus = button('add mon-add', () => send(mine()));
    const quiet = make('p', 'quiet'), speak = speaker(quiet);
    function drawSize(silent) {
      const s = mine(), { error: wrong } = tool.inches(text);
      if (wrong) diagonal.input.setAttribute('aria-invalid', 'true'); else diagonal.input.removeAttribute('aria-invalid');
      put(error, wrong ? t(`screens.errors.${wrong}`) : '');
      put(actual, s.d ? [words.size(s), ...(Calc.i18n.lang === 'en' ? [words.inches(s)] : []), words.density(s)].join(' · ') : wrong ? '' : t('screens.me.ask'));
      actual.classList.toggle('known', !!s.d);
      put(plus, state.list.length < tool.COUNT ? t('screens.me.send') : t('screens.me.instead', { n: state.active + 1 }));
      speak(s.d ? actual.textContent : '', silent);
    }

    // ---- Частота: кадры считаем, только пока вкладка на виду ----
    function measure() {
      cancelAnimationFrame(frame);
      clearTimeout(late);
      busy = false;
      if (!open || document.hidden) return;
      busy = true;
      const stamps = [];
      const next = (time) => {
        stamps.push(time);
        if (stamps.length < FRAMES && time - stamps[0] < WAIT) { frame = requestAnimationFrame(next); return; }
        busy = false;
        rate = tool.hertz(stamps);
        drawFacts();
      };
      frame = requestAnimationFrame(next);
      late = setTimeout(() => { if (!stamps.length) { busy = false; drawFacts(); } }, WAIT); // окно чем-то закрыто: кадров нет, но счёт начнётся с первым
      drawFacts();
    }

    function drawFacts() {
      const { width, height, dpr, inner, tall, depth } = info, ratio = tool.named(real.w, real.h), points = { w: width, h: height };
      const rows = [
        [t('screens.me.ratio'), ratio.exact, words.ratio(real)],
        [t('screens.me.logical'), words.pixels(points), t('screens.me.logicalNote')],
        [t('screens.me.scale'), tool.percent(100 * dpr), t('screens.me.scaleNote', { n: say(dpr, 2) })],
        [t('screens.me.window'), words.pixels({ w: inner, h: tall }), ''],
        [t('screens.me.rate'), rate ? t('screens.me.hertz', { n: rate }) : busy ? t('screens.me.measuring') : t('screens.me.unknown'), ''],
        ...(depth ? [[t('screens.me.depth'), t('screens.me.bits', { n: depth }), t('screens.me.depthNote')]] : []),
        [t('screens.me.orientation'), t(width === height ? 'screens.me.square' : width > height ? 'screens.me.landscape' : 'screens.me.portrait'), ''],
      ];
      facts.replaceChildren(...rows.map(([name, value, note]) => make('div', 'fact', make('dt', '', name), make('dd', '', make('b', '', value), ...(note ? [make('span', 'fact-note', note)] : [])))));
    }
    function drawMain() {
      const { notes, maybe } = real, known = tool.presets.some((p) => Math.max(p.w, p.h) === Math.max(real.w, real.h) && Math.min(p.w, p.h) === Math.min(real.w, real.h));
      const warn = maybe ? [t('screens.me.zoom', { zoom: tool.percent(100 * maybe.zoom), size: words.pixels(maybe) })] : notes.length ? notes.map((n) => t(`screens.me.${n}`)) : known || matchMedia('(pointer: coarse)').matches ? [] : [t('screens.me.odd')];
      const own = { w: Math.max(real.w, real.h), h: Math.min(real.w, real.h) }, all = [...tool.STANDARDS, own];
      const most = { w: Math.max(...all.map((s) => s.w)), h: Math.max(...all.map((s) => s.h)) };
      const place = make('div', 'mon-place', ...tool.STANDARDS.slice().reverse().map((s) => stand(s.name, s.w, s.h, most, 'mon-standard')), stand('', own.w, own.h, most, 'mon-own'));
      place.style.aspectRatio = `${most.w} / ${most.h}`;
      place.setAttribute('aria-hidden', 'true');
      main.replaceChildren(
        make('div', 'verdict', make('p', 'verdict-title', t('screens.me.physical')), make('p', 'verdict-name', words.pixels(real)), make('p', 'verdict-note', [words.mega(real), tool.named(real.w, real.h).name].filter(Boolean).join(' · '))),
        ...warn.map((line) => make('p', 'tool-note mon-warn', line)),
        make('div', 'tool-head', make('h2', 'tool-title', t('screens.me.place')), make('span', 'mon-legend', t('screens.me.yours'))),
        make('div', 'mon-place-box', place),
        make('ul', 'mon-ranks', ...tool.rank(real).map((s) => make('li', s.w === own.w && s.h === own.h ? 'same' : '', make('b', '', s.name), make('span', '', words.pixels(s)), make('span', '', s.text)))),
        make('p', 'tool-note', t('screens.me.placeNote')),
      );
    }
    function draw(silent) { real = tool.real(info); drawMain(); drawFacts(); drawSize(silent); }
    function look() {
      if (!open) return;
      const next = read(), moved = next.width !== info.width || next.height !== info.height || next.dpr !== info.dpr;
      if (JSON.stringify(next) === JSON.stringify(info)) return;
      info = next;
      draw(true);
      if (moved) measure();
    }
    window.addEventListener('resize', look, { signal });
    window.screen.orientation?.addEventListener?.('change', look, { signal });
    document.addEventListener('visibilitychange', () => { look(); measure(); }, { signal });

    const { check } = Calc.ui.monitors;
    const test = (kind, title, note) => make('div', 'mon-test', button('choice', () => check.open(kind), title), make('p', 'tool-note', note));
    diagonal.el.dataset.keep = '';
    return {
      main: [main],
      side: [
        make('div', 'tool-head', make('h2', 'tool-title', t('screens.me.size'))), diagonal.el, error, actual, plus,
        make('div', 'tool-head', make('h2', 'tool-title', t('screens.me.tests'))), make('div', 'mon-tests', test('lines', t('screens.me.lines'), t('screens.me.linesNote')), test('fills', t('screens.me.fills'), t('screens.me.fillsNote'))),
        facts, quiet,
      ],
      draw,
      show() { open = true; info = read(); draw(true); measure(); timer = setInterval(look, CHECK); },
      hide() { open = false; clearInterval(timer); clearTimeout(late); cancelAnimationFrame(frame); check.close(); },
    };
  }

  Calc.ui.monitors.mine = mine;
})();
