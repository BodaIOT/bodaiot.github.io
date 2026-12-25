'use strict';
// Результат solve → что написать на экране. DOM здесь нет, рисует render.js.
//
//   answer(result) → { state, main, notes, alt }
//     state  'nothing'  ничего не показывать: ввод пуст или одно число без операций
//            'warning'  задача не закончена     'busy' идёт расчёт
//            'message'  ответа нет, в main одна строка со словами
//            'answer'   есть ответ
//   Анализ: kind 'diverges' (интеграл расходится), 'nolimit' (предела нет; sides — пределы слева и справа), у неопределённого
//   интеграла в constants лежат его постоянные: «x²/2 + C, C ∈ ℝ».
//   Разбор случаев (kind 'cases') — строка на случай: «при a > 0: x = −a/2».
//     main, notes, alt — массивы строк. Строка — массив частей, между частями можно перенести:
//            { row, label }  формула (элементы formula.js и layout.js) и её описание словами
//            { text, tone }  обычный текст; tone: 'yes' «Истина», 'no' «Ложь» — цвет
//   Кроме результатов solve понимает kind: 'empty', 'busy', 'unsupported' (состояния редактора и расчёта).
(function () {
  const { ast: A, print, numeric } = Calc.core;
  const F = Calc.editor.formula;

  const { t, count } = Calc.i18n;
  const message = (kind) => t(`answer.${['incomplete', 'undefined'].includes(kind) ? kind : 'failed'}`);
  const SIGNS = { '<=': '≤', '>=': '≥', '*': '·', '-': '−', get '.'() { return Calc.i18n.decimal; }, get ','() { return `${Calc.i18n.semi} `; }, pi: 'π', inf: '∞' };
  // Для чтения вслух: запись print с привычными знаками
  const speak = (a) => (a.approx && a.t !== 'rel' ? '≈ ' : '') + (a.t === 'rel'
    ? `${speak(a.l)} ${a.approx ? '≈' : SIGNS[a.op] || a.op} ${speak(a.approx ? { ...a.r, approx: false } : a.r)}`
    : print(a).replace(/<=|>=|[*\-.,]|\bpi\b|\binf\b/g, (c) => SIGNS[c]));

  const rowOf = (a) => F.fromAst(a, { answer: true })[0];
  const formula = (a) => ({ row: rowOf(a), label: speak(a) });
  const sep = (v) => ({ t: 'sep', v });
  const joined = (list, v) => list.flatMap((x, i) => (i ? [sep(v), ...x] : x));
  const group = (l, x, r) => ({ t: 'group', l, r, x });
  const withComma = (p) => (p.row ? { ...p, row: [...p.row, sep(',')] } : { ...p, text: `${p.text},` });

  const hasDecimal = (row) => row.some((c) => c === '.' || (typeof c === 'object' && Object.values(c).some((v) => Array.isArray(v) && hasDecimal(v))));

  // (x, y) = (6035/8, 8779/8)
  function solution(s) {
    if (s.t !== 'system') return formula(s);
    if (!s.rows.every((r) => r.op === '=')) return { row: joined(s.rows.map(rowOf), ','), label: s.rows.map(speak).join(', ') };
    const sign = s.rows.some((r) => r.approx || r.r.approx) ? '≈' : '=';
    const value = (r) => (r.r.approx ? { ...r.r, approx: false } : r.r);
    // По-русски (0,5, 1,25) не разобрать: рядом с дробной запятой числа разделяет точка с запятой, как и в промежутках
    const cells = s.rows.map((r) => rowOf(value(r))), semi = cells.some(hasDecimal) ? Calc.i18n.semi : ',';
    const side = (list) => group('(', joined(list, semi), ')');
    const spoken = (pick) => `(${s.rows.map((r) => speak(pick(r))).join(`${Calc.i18n.semi} `)})`;
    return { row: [side(s.rows.map((r) => rowOf(r.l))), sign, side(cells)], label: `${spoken((r) => r.l)} ${sign} ${spoken(value)}` };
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
  const either = (list) => list.flatMap((p, i) => (i ? [{ text: t('answer.or') }, part(p)] : [part(p)]));

  // (−∞; −2) ∪ (2; +∞), по-английски (−∞, −2) ∪ (2, +∞)
  function intervals(sets) {
    const isInf = (a) => a.t === 'const' && a.name === 'inf';
    const edge = (a) => (isInf(a) ? ['+', '∞'] : rowOf(a));
    const spoken = (a) => (isInf(a) ? '+∞' : speak(a)), { semi } = Calc.i18n;
    return sets.map((s, i) => {
      const point = A.equal(s.lo, s.hi);
      const l = point ? '{' : s.left ? '[' : '(', r = point ? '}' : s.right ? ']' : ')';
      const more = i < sets.length - 1 ? [{ t: 'text', v: ' ∪' }] : [];
      return {
        row: [group(l, point ? rowOf(s.lo) : [...edge(s.lo), sep(semi), ...edge(s.hi)], r), ...more],
        label: `${l}${point ? speak(s.lo) : `${spoken(s.lo)}${semi} ${spoken(s.hi)}`}${r}${more.length ? ' ∪' : ''}`,
      };
    });
  }

  const names = (list) => ({ row: joined(list.map(rowOf), ','), label: list.map(speak).join(', ') });
  const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
  // Формы подряд через запятую; каждая форма — массив частей
  const flow = (forms) => forms.flatMap((parts, i) => (i < forms.length - 1 ? [...parts.slice(0, -1), withComma(parts.at(-1))] : parts));
  const words = (text) => [{ text }];
  // Внутри случая фраза стоит после двоеточия, поэтому со строчной буквы
  const inner = (r) => ({ none: r.real ? 'answer.noRealHere' : 'answer.noneHere', diverges: 'answer.divergesHere', nolimit: 'answer.nolimitHere', undefined: 'answer.undefinedHere' }[r.kind]);

  // У уравнений и систем главный ответ десятичный, точный уходит в альтернативную форму: x ≈ 158,222222, ниже 1424/9 и 158 2/9.
  // Ядро пишет обе записи в одном порядке, значения на всякий случай сверяем. Не трогаем: целые, ответы с буквами и сериями, углы 30°15′, корни, неразличимые в шести знаках.
  const rowsOf = (s) => (s.t === 'system' ? s.rows : [s]);
  const plainNumber = (a) => a.t === 'num' || (a.t === 'neg' && a.x.t === 'num');
  const isDecimal = (s) => rowsOf(s).every((r) => r.op === '=' && (r.approx || r.r.approx || plainNumber(r.r)));
  const isExact = (s) => !isDecimal(s) && rowsOf(s).every((r) => r.op === '=' && !A.freeVars(r.r).length && !A.some(r.r, (n) => n.t === 'deg'));
  const valueIn = (a, angle) => { const v = numeric.value(a.approx ? { ...a, approx: false } : a, {}, { angle }); return typeof v === 'number' ? v : NaN; };
  const twin = (s, d) => ['rad', 'deg'].some((angle) => {
    const a = rowsOf(s), b = rowsOf(d);
    return a.length === b.length && a.every((r, i) => {
      if (!A.equal(r.l, b[i].l)) return false;
      const x = valueIn(r.r, angle), y = valueIn(b[i].r, angle);
      return Math.abs(x - y) <= 6e-6 * Math.abs(x) + 1e-6; // запись округлена до шести знаков
    });
  });
  function decimalFirst(main, alt) {
    const exact = main.filter(isExact), short = alt.filter(isDecimal);
    const same = (a, b) => rowsOf(a).every((r, i) => A.equal(r, rowsOf(b)[i]));
    if (!exact.length || exact.length !== short.length || !exact.every((s, i) => twin(s, short[i]))) return { main, alt };
    if (short.some((d, i) => short.slice(0, i).some((e) => same(d, e)))) return { main, alt };
    return { main: main.map((s) => (exact.includes(s) ? short[exact.indexOf(s)] : s)), alt: [...exact, ...alt.filter((d) => !short.includes(d))] };
  }

  function answer(result) {
    if (result.kind === 'solutions') result = { ...result, ...decimalFirst(result.main, result.alt || []) };
    const { kind, main = [], alt = [], complex = [], integer = [], conditions = [], free = [], when = [], sets } = result;
    const view = (state, lines, notes = [], more = []) => ({ state, main: lines, notes, alt: more });
    if (kind === 'empty' || (kind === 'value' && result.trivial)) return view('nothing', []);
    if (kind === 'busy') return view('busy', []);
    if (kind === 'incomplete') return view('warning', [words(message('incomplete'))]);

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
    if (loose.length) notes.push([names(loose), { text: count(partial ? 'answer.anyValid' : 'answer.any', loose.length) }]);
    if (other.length) notes.push([{ text: t('answer.for') }, between(other) || names(other)]);

    // При a > 0: x = −a/2; x = a. Решения одного случая идут подряд через запятую
    const choice = ({ on, result: own }) => {
      const conditions = either(on).map((p) => ({ ...p, soft: true })), last = conditions.at(-1), view = answer(own);
      const lines = inner(own) ? [words(t(inner(own))), ...view.notes] : [...view.main, ...view.notes];
      return [{ text: t('answer.for') }, ...conditions.slice(0, -1), { ...last, row: [...last.row, { t: 'text', v: ':' }], label: `${last.label}:` }, ...flow(lines)];
    };

    const roots = complex.length ? [flow(complex.map((s) => [solution(s)]))] : [];
    // Букв нет: 2 + 2 = 5, 3 > 2
    const truth = (yes) => [{ text: t(yes ? 'answer.yes' : 'answer.no'), tone: yes ? 'yes' : 'no' }];

    switch (kind) {
      case 'value': return view('answer', main.map((a) => {
        const own = (result.constants || []).filter((c) => A.freeVars(a).includes(A.key(c)));
        return own.length ? flow([[formula(a)], [{ row: [...names(own).row, { t: 'text', v: ' ∈ ℝ' }], label: `${names(own).label} ∈ ℝ`, soft: true }]]) : [formula(a)];
      }), notes, alt.length ? [flow(alt.map((a) => [formula(a)]))] : []);
      case 'solutions': return view('answer', main.map(line), notes, alt.length ? [flow(alt.map((s) => [solution(s)]))] : []);
      case 'intervals': {
        const more = alt.length ? chunks(alt, main.length).map(either) : [];
        return view('answer', [wide(either(main))], notes, [...(sets?.length ? [wide(intervals(sets))] : []), ...more.map(wide)]);
      }
      case 'identity': {
        const unknown = result.variables || (result.variable ? [result.variable] : []);
        if (!unknown.length) return view('answer', [truth(true)], notes);
        return view('answer', [[names(unknown), { text: count('answer.any', unknown.length) }], ...main.map(line)], notes);
      }
      case 'none':
        if (!result.variable && !result.variables) return view('answer', [truth(false)]);
        return view('answer', [words(t(complex.length || result.real ? 'answer.noReal' : 'answer.none'))], notes, roots);
      case 'undefined': return view('answer', [words(message('undefined'))], [], alt.length ? [flow(alt.map((a) => [formula(a)]))] : []);
      case 'diverges': return view('answer', [words(t('answer.diverges'))], notes);
      case 'nolimit': { // слева −∞, справа ∞
        const [left, right] = result.sides || [];
        return view('answer', [words(t('answer.nolimit'))], [...(left && right ? [flow([[{ text: t('answer.left') }, formula(left)], [{ text: t('answer.right') }, formula(right)]])] : []), ...notes]);
      }
      case 'cases': return view('answer', result.cases.map(choice));
      case 'endless': { // tan x = x
        const spread = result.spread?.length ? [[{ text: t('answer.oneEach') }, ...series(either(result.spread), result.spread)]] : [];
        return view('answer', main.map(line), [words(t(result.infinite ? 'answer.endless' : 'answer.plenty')), ...spread]);
      }
      default: return view('message', [words(message(kind))]);
    }
  }

  Calc.ui.answer = Object.assign(answer, { decimalFirst, speak });
})();
