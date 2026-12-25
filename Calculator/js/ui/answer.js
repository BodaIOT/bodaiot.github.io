'use strict';
// Результат solve → что написать на экране. DOM здесь нет, рисует render.js.
//
//   answer(result, { ast }) → { state, main, notes, alt }
//     ast нужен только для слов «равенство» или «неравенство», когда букв нет
//     state  'nothing'  ничего не показывать: ввод пуст или одно число без операций
//            'warning'  задача не закончена     'busy' идёт расчёт
//            'message'  ответа нет, в main одна строка со словами
//            'answer'   есть ответ
//     main, notes, alt — массивы строк. Строка — массив частей, между частями можно перенести:
//            { row, label }  формула (элементы formula.js и layout.js) и её описание словами
//            { text }        обычный текст
//   Кроме результатов solve понимает kind: 'empty', 'busy', 'unsupported' (состояния редактора и расчёта).
(function () {
  const { ast: A, print } = Calc.core;
  const F = Calc.editor.formula;

  const MESSAGES = {
    incomplete: 'Введите математическую задачу полностью, чтобы мы смогли её решить!',
    failed: 'Не удалось решить эту задачу',
    many: 'Решений очень много, и общей формулы для них нет',
    unsupported: 'Не удалось решить эту задачу',
    undefined: 'Выражение не определено',
  };
  const SIGNS = { '<=': '≤', '>=': '≥', '*': '·', '-': '−', '.': ',', ',': '; ', pi: 'π', inf: '∞' };
  // Для чтения вслух: запись print с привычными знаками
  const speak = (a) => (a.approx && a.t !== 'rel' ? '≈ ' : '') + (a.t === 'rel'
    ? `${speak(a.l)} ${a.approx ? '≈' : SIGNS[a.op] || a.op} ${speak(a.approx ? { ...a.r, approx: false } : a.r)}`
    : print(a).replace(/<=|>=|[*\-.,]|\bpi\b|\binf\b/g, (c) => SIGNS[c]));

  const rowOf = (a) => F.fromAst(a, { answer: true })[0];
  const formula = (a) => ({ row: rowOf(a), label: speak(a) });
  const sep = (v) => ({ t: 'sep', v });
  const joined = (list, v) => list.flatMap((x, i) => (i ? [sep(v), ...x] : x));
  const group = (l, x, r) => ({ t: 'group', l, r, x });
  const withComma = (p) => ({ ...p, row: [...p.row, sep(',')] });

  // (x, y) = (6035/8, 8779/8)
  function solution(s) {
    if (s.t !== 'system') return formula(s);
    if (!s.rows.every((r) => r.op === '=')) return { row: joined(s.rows.map(rowOf), ','), label: s.rows.map(speak).join(', ') };
    const sign = s.rows.some((r) => r.approx || r.r.approx) ? '≈' : '=';
    const value = (r) => (r.r.approx ? { ...r.r, approx: false } : r.r);
    const side = (pick) => group('(', joined(s.rows.map((r) => rowOf(pick(r))), ','), ')');
    const spoken = (pick) => `(${s.rows.map((r) => speak(pick(r))).join('; ')})`;
    return { row: [side((r) => r.l), sign, side(value)], label: `${spoken((r) => r.l)} ${sign} ${spoken(value)}` };
  }

  // x ≥ −2 и x ≤ 1 одной записью; иначе через запятую
  const isLower = (r) => r.op === '>' || r.op === '>=';
  const isUpper = (r) => r.op === '<' || r.op === '<=';
  function between(rels) {
    const lo = rels.find(isLower), hi = rels.find(isUpper);
    if (rels.length !== 2 || !lo || !hi || !A.equal(lo.l, hi.l)) return null;
    const flip = lo.op === '>' ? '<' : '≤';
    return {
      row: [...rowOf(lo.r), flip, ...rowOf(hi)],
      label: `${speak(lo.r)} ${flip} ${speak(hi)}`,
    };
  }
  const part = (p) => (p.t === 'system' ? between(p.rows) || { row: joined(p.rows.map(rowOf), ','), label: p.rows.map(speak).join(', ') } : formula(p));
  const either = (list) => list.flatMap((p, i) => (i ? [{ text: 'или' }, part(p)] : [part(p)]));

  // (−∞; −2) ∪ (2; +∞)
  function intervals(sets) {
    const isInf = (a) => a.t === 'const' && a.name === 'inf';
    const edge = (a) => (isInf(a) ? ['+', '∞'] : rowOf(a));
    const spoken = (a) => (isInf(a) ? '+∞' : speak(a));
    return sets.map((s, i) => {
      const point = A.equal(s.lo, s.hi);
      const l = point ? '{' : s.left ? '[' : '(', r = point ? '}' : s.right ? ']' : ')';
      const more = i < sets.length - 1 ? [{ t: 'text', v: ' ∪' }] : [];
      return {
        row: [group(l, point ? rowOf(s.lo) : [...edge(s.lo), sep(';'), ...edge(s.hi)], r), ...more],
        label: `${l}${point ? speak(s.lo) : `${spoken(s.lo)}; ${spoken(s.hi)}`}${r}${more.length ? ' ∪' : ''}`,
      };
    });
  }

  const names = (list) => ({ row: joined(list.map(rowOf), ','), label: list.map(speak).join(', ') });
  const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
  // Формы подряд через запятую; каждая форма — массив частей
  const flow = (forms) => forms.flatMap((parts, i) => (i < forms.length - 1 ? [...parts.slice(0, -1), withComma(parts.at(-1))] : parts));
  const words = (text) => [{ text }];

  function answer(result, { ast } = {}) {
    const { kind, main = [], alt = [], complex = [], integer = [], conditions = [], free = [], when = [], sets } = result;
    const view = (state, lines, notes = [], more = []) => ({ state, main: lines, notes, alt: more });
    if (kind === 'empty' || (kind === 'value' && result.trivial)) return view('nothing', []);
    if (kind === 'busy') return view('busy', []);
    if (kind === 'incomplete') return view('warning', [words(MESSAGES.incomplete)]);

    const usesInteger = (a) => A.freeVars(a).filter((v) => integer.includes(v));
    const about = conditions.filter((c) => usesInteger(c).length); // условия на номер серии
    const other = conditions.filter((c) => !about.includes(c));
    // x = π/6 + 2πk, k ∈ ℤ, k ≥ 0
    const series = (parts, nodes) => {
      const used = integer.filter((k) => nodes.some((a) => usesInteger(a).includes(k)));
      if (!used.length) return parts;
      const tail = [{ row: [...joined(used.map((k) => [k]), ','), { t: 'text', v: ' ∈ ℤ' }], label: `${used.join(', ')} ∈ ℤ`, soft: true }];
      const limits = about.filter((c) => usesInteger(c).some((k) => used.includes(k)));
      if (limits.length) tail.push({ ...(between(limits) || names(limits)), soft: true });
      return flow([parts, ...tail.map((p) => [p])]);
    };
    // (x, y) = (6 − y, y), 0 ≤ y ≤ 6
    const own = (list) => (list?.length ? [{ ...(between(list) || names(list)), soft: true }] : []);
    const line = (s, i) => { const parts = series([solution(s)], [s]), more = own(when[i]); return more.length ? flow([parts, more]) : parts; };
    // k ∈ ℤ у неравенств sin x > 1/2 относится ко всей строке
    const wide = (parts) => series(parts, main);

    const notes = [];
    const bounded = free.filter((v) => [...other, ...when.flat()].some((c) => A.freeVars(c).includes(A.key(v))));
    const loose = free.filter((v) => !bounded.includes(v));
    // x = √(1 − y²): y не совсем любое
    const held = (n) => ((n.t === 'root' && !(n.n?.t === 'num' && Number(n.n.v) % 2)) || n.t === 'log' || (n.t === 'fn' && ['ln', 'arcsin', 'arccos', 'arcosh', 'artanh'].includes(n.name))
      ? n : null);
    const partial = main.some((s) => A.some(s, (n) => { const h = held(n); return !!h && A.freeVars(h).some((v) => loose.some((u) => A.key(u) === v)); }));
    if (loose.length) notes.push([names(loose), { text: loose.length > 1 ? `— любые числа${partial ? ', при которых ответ имеет смысл' : ''}` : `— любое число${partial ? ', при котором ответ имеет смысл' : ''}` }]);
    if (other.length) notes.push([{ text: 'при' }, between(other) || names(other)]);

    const roots = complex.length ? [flow(complex.map((s) => [solution(s)]))] : [];
    const equation = !ast || (ast.t === 'rel' && ast.op === '=');
    const truth = (yes) => (ast?.t === 'system' ? (yes ? 'Верно при любых значениях' : 'Нет решений') : `${equation ? 'Равенство' : 'Неравенство'} ${yes ? 'верно' : 'неверно'}`);

    switch (kind) {
      case 'value': return view('answer', main.map((a) => [formula(a)]), notes, alt.length ? [flow(alt.map((a) => [formula(a)]))] : []);
      case 'solutions': return view('answer', main.map(line), notes, alt.length ? [flow(alt.map((s) => [solution(s)]))] : []);
      case 'intervals': {
        const more = alt.length ? chunks(alt, main.length).map(either) : [];
        return view('answer', [wide(either(main))], notes, [...(sets?.length ? [wide(intervals(sets))] : []), ...more.map(wide)]);
      }
      case 'identity': {
        const unknown = result.variables || (result.variable ? [result.variable] : []);
        if (!unknown.length) return view('answer', [words(truth(true))], notes);
        return view('answer', [[names(unknown), { text: unknown.length > 1 ? '— любые числа' : '— любое число' }], ...main.map(line)], notes);
      }
      case 'none':
        if (!result.variable && !result.variables) return view('answer', [words(truth(false))]);
        return view('answer', [words(complex.length || result.real ? 'Нет действительных решений' : 'Нет решений')], notes, roots);
      case 'undefined': return view('answer', [words(MESSAGES.undefined)], [], alt.length ? [flow(alt.map((a) => [formula(a)]))] : []);
      case 'failed':
        if (result.near) return view('message', [words(MESSAGES.many)], [flow([[{ text: 'Ближайшие к нулю:' }, solution(result.near[0])], ...result.near.slice(1).map((s) => [solution(s)])])]);
      // falls through
      default: return view('message', [words(MESSAGES[kind] || MESSAGES.failed)]);
    }
  }

  Calc.ui.answer = Object.assign(answer, { speak, MESSAGES });
})();
