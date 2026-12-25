'use strict';
// Всё, что хранится между запусками: localStorage, история, настройки, незаконченный ввод.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('./load.js');
const { storage, history, settings } = Calc.ui;
const { parse } = Calc.core;
const { create, formula } = Calc.editor;

// Поддельный localStorage: room — сколько знаков помещается
function area({ room = Infinity, data = {} } = {}) {
  return {
    data, room,
    getItem(k) { return Object.hasOwn(data, k) ? data[k] : null; },
    removeItem(k) { delete data[k]; },
    setItem(k, v) {
      const size = Object.entries(data).reduce((n, [key, text]) => n + (key === k ? 0 : text.length), v.length);
      if (size > this.room) throw new Error('QuotaExceededError');
      data[k] = v;
    },
  };
}
const memory = () => { const a = area(); return storage(() => a); };
const denied = () => { throw new Error('SecurityError'); };
const BROKEN = ['', '{', 'null', '0', '"x"', '[]', '{}', '[null,1,"a",{}]', 'undefined', '{"rows":5}', '{"rows":[["§"]]}', '{"__proto__":1}'];
const rowsOf = (text) => formula.fromAst(parse(text));
const put = (h, text, angle = 'rad') => { const ast = parse(text); return h.add(rowsOf(text), ast, Calc.engine.solve(ast, { angle }), angle); };
const shown = (h) => h.list().map((e) => Calc.core.print(formula.toAst(e.rows)));

test('хранилище: приставка, чужие ключи целы, битое и запрет не бросают исключений', () => {
  const a = area({ data: { history: 'чужое', 'calculator.bad': '{' } }), s = storage(() => a);
  assert.equal(s.set('history', [1]), true);
  assert.deepEqual(a.data, { history: 'чужое', 'calculator.bad': '{', 'calculator.history': '[1]' });
  assert.deepEqual(s.get('history'), [1]);
  assert.equal(s.get('bad'), undefined);
  assert.equal(s.get('none'), undefined);
  for (const lost of [storage(denied), storage(() => null), storage(() => area({ room: 0 }))]) {
    assert.equal(lost.get('k'), undefined);
    assert.equal(lost.set('k', { a: 1 }), false);
    assert.deepEqual(lost.get('k'), { a: 1 }, 'до перезагрузки значение живёт в памяти');
  }
});

test('история: новые сверху, повтор не дублируется, без ответа не записывается', () => {
  const h = history(memory());
  assert.equal(put(h, '1+2'), true);
  assert.equal(put(h, '1+2'), false);
  put(h, 'x^2=4');
  put(h, '3*4');
  assert.deepEqual(shown(h), ['3*4', 'x^2=4', '1+2']);
  put(h, '1+2');
  assert.deepEqual(shown(h), ['1+2', '3*4', 'x^2=4'], 'повтор старой поднимается наверх');
  assert.equal(put(h, '5'), false, 'одно число');
  assert.equal(h.add(rowsOf('1+1'), parse('1+1'), { kind: 'failed', main: [] }, 'rad'), false);
  h.remove(h.list()[1].id);
  assert.deepEqual(shown(h), ['1+2', 'x^2=4']);
  h.clear();
  assert.deepEqual(h.list(), []);
});

test('история: стёртое записывается, даже недописанное, и возвращается целиком', () => {
  const h = history(memory()), type = (...keys) => { const ed = create(); for (const k of keys) ed.run(k); return ed; };
  const keep = (ed, angle = 'rad') => h.keep(structuredClone(ed.rows), ed.read().ast, angle), kinds = () => h.list().map((e) => e.result.kind);
  const cut = type('x', '+', 'frac', '2');
  assert.notEqual(cut.read().state, 'ready');
  keep(cut);
  assert.deepEqual(kinds(), ['unsolved']);
  const back = create();
  back.load(h.list()[0].rows);
  assert.deepEqual(back.rows, cut.rows);
  keep(cut);
  assert.equal(h.list().length, 1, 'то же самое второй раз не появляется');
  keep(type('5'));
  assert.deepEqual(kinds(), ['unsolved', 'unsolved'], 'одно число тоже');
  put(h, '1+2');
  put(h, '3*4');
  keep({ rows: rowsOf('1+2'), read: () => ({ ast: parse('1+2') }) });
  assert.deepEqual(kinds(), ['value', 'value', 'unsolved', 'unsolved'], 'решённая поднимается вместе с ответом');
  assert.equal(shown({ list: () => h.list().slice(0, 1) })[0], '1+2');
  keep({ rows: rowsOf('7*8'), read: () => ({ ast: parse('7*8') }) });
  assert.equal(put(h, '7*8'), true);
  assert.deepEqual(kinds(), ['value', 'value', 'value', 'unsolved', 'unsolved'], 'решили стёртую: запись одна, с ответом');
});

test('хранилище: удаление ключа не трогает остальные и не бросает исключений', () => {
  const a = area({ data: { draft: 'чужое', 'calculator.draft': '1', 'calculator.history': '[]' } });
  storage(() => a).drop('draft');
  assert.deepEqual(a.data, { draft: 'чужое', 'calculator.history': '[]' });
  const s = storage(denied);
  s.set('k', 1);
  s.drop('k');
  assert.equal(s.get('k'), undefined);
});

test('история: не больше 100, старые уходят', () => {
  const h = history(memory()), result = Calc.engine.solve(parse('1+1'));
  for (let i = 0; i < 130; i++) h.add(rowsOf(`1+${i}`), parse(`1+${i}`), result, 'rad');
  assert.equal(h.list().length, 100);
  assert.equal(shown(h)[0], '1+129');
  assert.equal(shown(h)[99], '1+30');
});

test('история: режим углов запоминается, только если ответ от него зависит', () => {
  const h = history(memory());
  put(h, 'sin(30)', 'rad');
  put(h, 'sin(30)', 'deg');
  put(h, 'arctan(1)', 'deg');
  put(h, '2+2', 'deg');
  put(h, 'sinh(1)', 'deg');
  assert.deepEqual(h.list().map((e) => e.angle), [undefined, undefined, 'deg', 'deg', 'rad']);
});

test('история: ответ без альтернативных форм, длинный список урезан, слова ответа те же', () => {
  const h = history(memory());
  put(h, 'x^2+1=0');
  let [e] = h.list();
  assert.equal(e.result.alt, undefined);
  assert.equal(Calc.ui.answer(e.result, { ast: formula.toAst(e.rows) }).main[0][0].text, 'Нет действительных решений');
  const main = Array.from({ length: 30 }, (_, i) => parse(`x=${i}`));
  h.add(rowsOf('x=x'), parse('x=x'), { kind: 'solutions', main, alt: [], complex: [], integer: [] }, 'rad');
  [e] = h.list();
  assert.equal(e.result.main.length + e.result.more, 30);
  assert.ok(e.result.main.length < 10);
});

test('история: разбор случаев и ближайшие корни сохраняются коротко и рисуются, испорченные записи отбрасываются', () => {
  const words = (r) => { const v = Calc.ui.answer(r); return [...v.main, ...v.notes].map((parts) => parts.map((p) => p.label || p.text).join(' ')); };
  for (const [text, want] of [
    ['abs(x)=x+a', ['при a > 0: x = −a/2', 'при a = 0: x ≥ 0', 'при a < 0: нет решений']],
    ['tan(x)=x', ['x ≈ −7,725252', 'x ≈ −4,493409', 'x = 0']],
    ['x*sin(x)>0', ['−π−2·π·k < x < −2·π·k или 2·π·k < x < π+2·π·k k ∈ ℤ k ≥ 0']],
  ]) {
    const a = area(), h = history(storage(() => a));
    put(h, text);
    const [e] = history(storage(() => a)).list(), got = words(e.result);
    assert.deepEqual(got.slice(0, want.length), want, text);
    assert.equal(JSON.stringify(e.result).includes('"alt"'), false, text);
    for (const spoil of [(r) => { r.cases = []; }, (r) => { r.cases = [{ on: [], result: r.cases?.[0].result }]; }, (r) => { r.cases = [{ on: r.cases?.[0].on || r.main, result: { kind: 'cases', main: [], cases: [] } }]; }, (r) => { r.cases = [null]; }, (r) => { r.cases = 5; }]) {
      if (e.result.kind !== 'cases') continue;
      const [key] = Object.keys(a.data).filter((k) => k.endsWith('history')), before = a.data[key], data = JSON.parse(before);
      const list = Array.isArray(data) ? data : data.list || Object.values(data)[0];
      spoil(list[0].result);
      a.data[key] = JSON.stringify(data);
      assert.deepEqual(history(storage(() => a)).list(), [], text);
      a.data[key] = before;
    }
  }
});

test('история: ответы анализа сохраняются и рисуются теми же словами', () => {
  const words = (r) => { const v = Calc.ui.answer(r); return [...v.main, ...v.notes].map((parts) => parts.map((p) => p.label || p.text).join(' ')); };
  for (const text of ['int(2x,x)', 'int(x^n,x)', 'int(1/x,x,-1,1)', 'lim(1/x,x,0)', 'lim(sin(x),x,inf)', 'lim(1/x^2,x,0)', 'int(e^(-a*x),x,0,inf)', 'lim(e^(a*x),x,inf)', 'diff(x^2,x)', 'int(e^(-x^2),x,0,1)', 'diff(x^3,x)=3']) {
    const a = area();
    assert.ok(put(history(storage(() => a)), text), text);
    const [e] = history(storage(() => a)).list();
    assert.ok(e, `${text}: запись отброшена`);
    assert.deepEqual(words(e.result), words(Calc.engine.solve(parse(text))), text);
    assert.equal(Calc.core.print(formula.toAst(e.rows)), Calc.core.print(parse(text)), text);
  }
  const key = (a) => Object.keys(a.data).find((k) => k.endsWith('history'));
  for (const [text, field] of [['lim(1/x,x,0)', 'sides'], ['int(2x,x)', 'constants']]) {
    const a = area();
    put(history(storage(() => a)), text);
    a.data[key(a)] = a.data[key(a)].replace(new RegExp(`"${field}":\\[`), `"${field}":5,"zzz":[`);
    assert.deepEqual(history(storage(() => a)).list(), [], text);
  }
});

test('история: главный ответ тот же, что на экране, — десятичный', () => {
  const h = history(memory());
  for (const [text, want] of [['16/9=x/89', ['x ≈ 158,222222']], ['x^2=2', ['x ≈ −1,414214', 'x ≈ 1,414214']], ['x+y=1;x-y=1/3', ['(x; y) ≈ (0,666667; 0,333333)']], ['1/3+1/6', ['1/2']]]) {
    put(h, text);
    const { result, rows } = h.list()[0], screen = Calc.ui.answer(Calc.engine.solve(parse(text)));
    const main = (v) => v.main.map((parts) => parts.map((p) => p.label || p.text).join(' '));
    assert.deepEqual(main(Calc.ui.answer(result, { ast: formula.toAst(rows) })), want, text);
    assert.deepEqual(main(screen), want, text);
  }
});

test('история: две вкладки не затирают записи друг друга', () => {
  const a = area(), one = history(storage(() => a)), two = history(storage(() => a));
  put(one, '1+1');
  put(two, '2+2');
  put(one, '3+3');
  assert.deepEqual(shown(two), ['3+3', '2+2', '1+1']);
  two.remove(two.list()[2].id);
  assert.deepEqual(shown(one), ['3+3', '2+2']);
});

test('история: нет места — уходят старые; запрет — живёт в памяти', () => {
  const a = area({ room: 3000 }), h = history(storage(() => a)), result = Calc.engine.solve(parse('1+1'));
  for (let i = 0; i < 60; i++) h.add(rowsOf(`1+${i}`), parse(`1+${i}`), result, 'rad');
  const list = shown(h);
  assert.equal(list[0], '1+59');
  assert.ok(list.length > 3 && list.length < 60, String(list.length));
  assert.ok(a.data['calculator.history'].length <= 3000);
  assert.deepEqual(shown(history(storage(() => a))), list, 'записано то же, что видно');
  const m = history(storage(denied));
  for (let i = 0; i < 5; i++) m.add(rowsOf(`1+${i}`), parse(`1+${i}`), result, 'rad');
  assert.equal(m.list().length, 5);
});

test('битый localStorage: история пуста или без плохих записей, настройки по умолчанию, ввод пуст', () => {
  for (const text of BROKEN) {
    const data = { 'calculator.history': text, 'calculator.settings': text, 'calculator.draft': text };
    const s = storage(() => area({ data }));
    const h = history(s);
    assert.deepEqual(h.list(), [], text);
    assert.equal(put(h, '1+1'), true, text);
    assert.equal(h.list().length, 1, text);
    assert.deepEqual(settings(s).value, settings.DEFAULTS, text);
    assert.equal(create(s.get('draft')).isEmpty, true, text);
  }
  const s = memory(), h = history(s);
  put(h, '1+1');
  const [good] = h.list();
  s.set('history', [{ ...good, rows: [['?']] }, { ...good, result: null }, { ...good, result: { kind: 'value', main: 5 } }, { ...good, angle: 'x' }, { ...good, id: 7 }, good]);
  assert.deepEqual(h.list(), [good]);
});

test('настройки: негодное поле не портит остальные, изменения доходят до слушателей', () => {
  const a = area({ data: { 'calculator.settings': '{"theme":"dark","accent":"red;}","angle":"grad","more":1}' } });
  const s = settings(storage(() => a)), log = [];
  assert.deepEqual(s.value, { theme: 'dark', accent: '#eb1e77', angle: 'rad', language: 'auto' });
  s.watch((v, before) => log.push([before.angle, v.angle, v.accent]));
  s.set({ angle: 'deg' });
  s.set({ angle: 'deg' });
  s.set({ angle: 'turn', accent: '#12' });
  assert.deepEqual(log, [['rad', 'deg', '#eb1e77']]);
  s.set({ language: 'en' });
  assert.equal(s.value.language, 'en');
  s.set({ language: 'de' });
  assert.equal(s.value.language, 'en');
  s.set({ accent: '#ABCDEF' }, { keep: false }); // цвет ещё выбирают
  assert.equal(JSON.parse(a.data['calculator.settings']).accent, '#eb1e77');
  s.set({ accent: '#abcdef' });
  assert.equal(JSON.parse(a.data['calculator.settings']).accent, '#abcdef');
  const other = settings(storage(() => a));
  other.set({ theme: 'system' });
  s.reload();
  assert.equal(s.value.theme, 'system');
  assert.deepEqual(settings(storage(denied)).value, { theme: 'dark', accent: '#eb1e77', angle: 'rad', language: 'auto' }); // первый запуск
  const kept = area({ data: { 'calculator.settings': '{"theme":"light","accent":"#bf0c34","angle":"rad"}' } }); // выбранное раньше новые значения по умолчанию не меняют
  assert.deepEqual(settings(storage(() => kept)).value, { theme: 'light', accent: '#bf0c34', angle: 'rad', language: 'auto' });
});

test('акцентный цвет: готовых девять, розовый первый, любой становится виден на обеих темах', () => {
  const { ACCENTS, DEFAULTS, visible, contrast } = settings;
  assert.equal(new Set(ACCENTS.map(([c]) => c)).size, 9);
  assert.equal(new Set(ACCENTS.map(([, name]) => name)).size, 9);
  assert.equal(ACCENTS[1][0], '#bf0c34');
  assert.equal(ACCENTS[0][0], DEFAULTS.accent);
  assert.ok(Math.abs(contrast('#000000', '#ffffff') - 21) < 0.01);
  for (const page of ['#ffffff', '#121214']) {
    for (const c of [...ACCENTS.map(([v]) => v), '#ffffff', '#fefefe', '#000000', '#010101', '#ffff00', '#0000ff', '#121214']) {
      const v = visible(c, page);
      assert.match(v, /^#[0-9a-f]{6}$/);
      assert.ok(contrast(v, page) >= 3, `${c} на ${page}: ${v}`);
    }
  }
  assert.equal(visible(DEFAULTS.accent, '#ffffff'), DEFAULTS.accent);
});

test('ввод и курсор восстанавливаются из записи, негодный курсор не мешает', () => {
  const s = memory(), ed = create();
  for (const c of ['x', 'sq', '+', '1', 'frac', 'enter', 'sqrt', '2', 'left']) ed.run(c);
  s.set('draft', ed);
  const again = create(s.get('draft'));
  assert.deepEqual(JSON.parse(JSON.stringify(again)), JSON.parse(JSON.stringify(ed)));
  for (const cursor of [null, 5, {}, { path: 'x', pos: 0 }, { path: [9], pos: 0 }, { path: [0, 0, 'zz'], pos: 0 }, { path: [0], pos: 99 }, { path: [], pos: 0 }, { path: [0, 'length'], pos: 0 }]) {
    const e = create({ rows: ed.rows, cursor });
    assert.deepEqual(e.rows, ed.rows);
    e.run('1');
    e.run('backspace');
    assert.deepEqual(e.rows, ed.rows, JSON.stringify(cursor));
  }
});
