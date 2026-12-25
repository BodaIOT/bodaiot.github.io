'use strict';
// Список решённых задач, новые сверху. Только данные, рисует их sheets.js.
//
//   const history = Calc.ui.history(store);
//   history.list()                      записи { id, rows, angle, result }
//   history.add(rows, ast, result, angle)   false, если такое не записываем
//   history.keep(rows, ast, angle)      ввод стирают: записать любой, даже незаконченный (ast тогда null)
//   history.remove(id), history.clear()
//
// rows     ввод в том виде, как набран.   result — ответ solve без альтернативных форм: их видно, вернув задачу
// angle    режим углов, только если ответ от него зависит: при возврате задачи он восстанавливается
//
// Та же задача второй раз не записывается, а поднимается наверх. Список перечитывается перед каждым изменением:
// другая вкладка могла его дополнить. Не хватает места — уходят самые старые записи.
(function () {
  const { ast: A } = Calc.core;
  const LIMIT = 100, LINES = 8; // записей; решений в одной записи
  const UNSOLVED = 'unsolved'; // стёрто без ответа
  const KINDS = [UNSOLVED, 'value', 'solutions', 'intervals', 'identity', 'none', 'undefined', 'cases', 'endless', 'diverges', 'nolimit'];

  const angular = (ast) => A.some(ast, (n) => n.t === 'deg' || (n.t === 'fn' && (A.TRIG.includes(n.name) || A.ARC.includes(n.name))));
  const isList = (v) => v === undefined || Array.isArray(v);
  // Ответ, который можно нарисовать; у разбора случаев внутри каждого случая свой ответ
  const sound = (r, inner = false) => !!r && KINDS.includes(r.kind) && ['main', 'integer', 'conditions', 'free', 'variables', 'when', 'spread', 'sides', 'constants'].every((k) => isList(r[k])) && (r.when || []).every(Array.isArray)
    && (r.kind !== 'cases' || (!inner && Array.isArray(r.cases) && r.cases.length > 0 && r.cases.every((c) => Array.isArray(c?.on) && c.on.length > 0 && sound(c.result, true))));
  const good = (e) => !!e && typeof e === 'object' && typeof e.id === 'string' && Calc.editor.formula.valid(e.rows)
    && [undefined, 'rad', 'deg'].includes(e.angle) && sound(e.result);
  const typed = (a, b) => JSON.stringify(a.rows) === JSON.stringify(b.rows);
  const same = (a, b) => typed(a, b) && (a.angle === b.angle || [a, b].some((e) => e.result.kind === UNSOLVED)); // решили то, что стирали: запись одна

  function short(result) {
    const { alt, complex, sets, main: exact, ...rest } = result;
    const { main } = result.kind === 'solutions' ? Calc.ui.answer.decimalFirst(exact, alt || []) : { main: exact }; // без alt десятичную запись уже не найти
    const out = { ...rest, main: main.slice(0, LINES) };
    if (rest.cases) {
      out.cases = rest.cases.slice(0, LINES).map((c) => ({ on: c.on, result: short(c.result) }));
      if (rest.cases.length > LINES) out.more = rest.cases.length - LINES;
    }
    if (rest.when) out.when = rest.when.slice(0, LINES);
    if (complex?.length) out.real = true; // «Нет действительных решений»
    if (main.length > LINES) out.more = main.length - LINES;
    return out;
  }

  const label = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function history(store) {
    function list() {
      const saved = store.get('history');
      return Array.isArray(saved) ? saved.filter(good).slice(0, LIMIT) : [];
    }
    function save(entries) {
      let left = entries;
      while (!store.set('history', left) && left.length > 1) left = left.slice(0, left.length >> 1);
      if (left.length < entries.length && !store.set('history', left)) store.set('history', entries); // дело не в месте: всё остаётся в памяти
    }
    return {
      list,
      add(rows, ast, result, angle) {
        if (!KINDS.includes(result.kind) || result.trivial) return false;
        const entry = { id: label(), rows, result: short(result) };
        if (angular(ast)) entry.angle = angle;
        const before = list();
        if (before.length && same(before[0], entry) && before[0].result.kind !== UNSOLVED) return false;
        save([entry, ...before.filter((e) => !same(e, entry))].slice(0, LIMIT));
        return true;
      },
      keep(rows, ast, angle) {
        const before = list(), entry = { id: label(), rows, result: { kind: UNSOLVED, main: [] } };
        if (ast && angular(ast)) entry.angle = angle;
        const old = before.find((e) => typed(e, entry) && (e.angle === entry.angle || e.result.kind === UNSOLVED)); // уже решена: поднимаем вместе с ответом
        const top = old && old.result.kind !== UNSOLVED ? old : entry;
        save([top, ...before.filter((e) => e !== old)].slice(0, LIMIT));
      },
      remove(id) { save(list().filter((e) => e.id !== id)); },
      clear() { save([]); },
    };
  }

  Calc.ui.history = Object.assign(history, { LIMIT });
})();
