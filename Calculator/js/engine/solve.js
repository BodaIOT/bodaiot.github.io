'use strict';
// Точка входа: Calc.engine.solve(ast, options) → результат (вид — в docs/ARCHITECTURE.md, раздел «Результат solve»).
//
//   options.angle: 'rad' (по умолчанию) или 'deg'
//   ast null или undefined: ввод пуст или не закончен → 'incomplete' (так отвечает редактор)
//
// Уравнения решает equation.js, неравенства inequality.js, системы system.js. Есть производная, интеграл
// или предел: calculus.js вычисляет эти узлы и возвращает сюда обычное выражение или уравнение.
//
// Каждый ответ и каждая альтернативная форма сверяются с исходным выражением через core.numeric.
// Главный ответ не прошёл проверку: 'failed'. Не прошла альтернативная форма: она просто не показывается.
(function () {
  const { ast: A, numeric, precise } = Calc.core;
  const X = Calc.engine.exact;
  const { evaluate, forms, equation, inequality, system, cases, calculus } = Calc.engine;
  const MAX_NUMBER = 40; // цифр в точном ответе; длиннее показываем приближённо

  const result = (kind, extra) => ({ kind, main: [], alt: [], complex: [], integer: [], exact: true, ...extra });

  function solve(ast, options = {}) {
    if (!ast) return result('incomplete');
    if (calculus.present(ast)) return calculus.solve(ast, options);
    if (ast.t === 'rel' || ast.t === 'system') {
      const r = ast.t === 'system' ? system.solve(ast, options) : ast.op === '=' ? equality(ast, options) : unequal(ast, options);
      if (r.kind === 'none' && !r.complex.length && beyond(ast)) return { ...r, real: true };
      return r.kind === 'intervals' ? { ...r, sets: inequality.sets(r.main) } : r;
    }
    try { return expression(ast, { angle: options.angle === 'deg' ? 'deg' : 'rad' }); } catch (e) {
      if (e instanceof X.TooBig || e instanceof X.Unsure || e instanceof evaluate.Unsupported || e instanceof RangeError) return result('failed');
      throw e;
    }
  }

  // sin x = 2, 2ˣ = −1: комплексные корни есть, но мы их не ищем. «Нет решений» было бы неправдой
  const WAVES = [...A.TRIG, ...A.ARC, 'exp', 'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch'];
  function beyond(ast) {
    const rows = ast.t === 'system' ? ast.rows : [ast];
    return rows.every((q) => q.op === '=') && A.some(ast, (n) => A.freeVars(n).length > 0 && ((n.t === 'fn' && WAVES.includes(n.name)) || (n.t === 'pow' && A.freeVars(n.n).length > 0)));
  }

  function equality(ast, options) {
    const start = performance.now(), r = system.definite(ast, options) || equation.solve(ast, options);
    // √(x + 1) = x + a: общее условие 1 ≥ √(5 − 4a) верно лишь там, где есть оба корня. Ищем своё для каждого
    const joint = r.kind === 'solutions' && r.main.length > 1 && (r.conditions || []).some((c) => c.op.endsWith('=') && c.op !== '=' && A.some(c, (n) => n.t === 'root'));
    const wrong = !joint && r.kind === 'solutions' && !fits(ast, r, options);
    if (r.kind === 'failed' && A.freeVars(ast).length === 1 && performance.now() - start < 1200) {
      return inequality.bands(ast, options) || equation.families(ast, options) || equation.nearest(ast, options) || r;
    }
    const lost = partial(ast, r, options);
    if (lost.length) return cases(ast, options, true) || (r.kind === 'none' || wrong ? result('failed') : { ...r, conditions: [...(r.conditions || []), ...lost] }); // a^x = 1: x = 0 при a ≠ 1
    const poor = r.kind === 'failed' || joint || wrong;
    if (poor && performance.now() - start < 1000) {
      const own = inequality.split(ast, options);
      if (own && !partial(ast, own, options).length) return own;
      const list = cases(ast, options, !!own); // |x| + |x − a| = 2: при a = ±2 подходит целый отрезок
      if (list || own) return list || result('failed');
    }
    return wrong ? result('failed') : r;
  }
  // ax > 1: ответ для первой буквы. Если для неё одной записью не ответить, разбираем случаи, и только потом другие буквы: x² > a
  function unequal(ast, options) {
    const letters = A.freeVars(ast).sort(equation.rank);
    if (letters.length < 2) return inequality.solve(ast, options);
    const r = inequality.solve(ast, options);
    if (r.kind === 'undefined' || (r.kind !== 'failed' && A.key(r.variable) === letters[0])) return r;
    return cases(ast, options) || r;
  }
  // Сокращённый множитель без x: a·x = a при a = 0 верно для всех x, |x| = a·x при a = 1 для x ≥ 0. Возвращает a ≠ … для таких a
  function partial(ast, r, options) {
    const letters = A.freeVars(ast);
    if (!['solutions', 'none'].includes(r.kind) || letters.length !== 2 || r.integer.length || r.variables) return [];
    const key = r.variable ? A.key(r.variable) : letters.sort(equation.rank)[0], param = letters.find((k) => k !== key);
    const probes = [-2, -1, 0, 1, 2].map((a) => ({ a, node: a < 0 ? A.neg(A.num(String(-a))) : A.num(String(a)) }));
    for (const c of [...(r.conditions || []), ...(r.when || []).flat()]) { // границы условий: отрезок между корнями бывает именно там
      const a = A.freeVars(c.r).length ? undefined : numeric.value(c.r, {}, options);
      if (a !== undefined && !probes.some((p) => p.a === a)) probes.push({ a, node: c.r });
    }
    return probes.filter(({ a }) => {
      if (!(r.conditions || []).every((c) => numeric.holds(c, { [param]: a }, options))) return false;
      const own = r.main.map((q) => numeric.value(q.r, { [param]: a }, options)).filter(Number.isFinite), between = own.flatMap((x) => own.flatMap((y) => (y > x ? [x + 0.37 * (y - x), x + 0.71 * (y - x)] : [])));
      return [-7.3, -4.1, -1.9, -1.2, -0.4, 0.3, 0.8, 1.7, 2.3, 3.1, 8.1, ...between].filter((x) => {
        const env = { [param]: a, [key]: x }, u = numeric.value(ast.l, env, options), v = numeric.value(ast.r, env, options);
        return u !== undefined && v !== undefined && Math.abs(u - v) <= 1e-13 * Math.max(Math.abs(u), Math.abs(v)) && !own.some((y) => Math.abs(y - x) < 1e-6);
      }).length > 1;
    }).map((p) => A.rel('≠', inequality.symbol(ast, param), p.node));
  }
  // Квадратный корень и один параметр: корень уравнения обязан подходить ровно тогда, когда выполнено его условие.
  // √(ax + 1) = x + 1: x = 0 годится при любом a, а условие a ≥ 1 нужно лишь второму корню
  const PROBES = [-23.7, -8.1, -4.7, -3.3, -2.6, -1.7, -0.9, -0.33, -0.07, 0.05, 0.41, 0.77, 1.3, 2.2, 2.9, 3.6, 5.7, 19.3];
  function fits(ast, r, options) {
    const letters = A.freeVars(ast), even = (n) => { const q = n.t === 'root' && A.rational(n.n); return !!q && q.p % 2n === 0n && A.freeVars(n.x).length > 0; };
    if (letters.length !== 2 || !r.variable || r.integer.length || !A.some(ast, even)) return true;
    const key = A.key(r.variable), param = letters.find((k) => k !== key), meets = (list, env) => (list || []).every((c) => numeric.holds(c, env, options));
    return PROBES.every((a) => r.main.every((row, i) => {
      const env = { [param]: a }, x = numeric.value(row.r, env, options);
      return x === undefined || numeric.holds(ast, { ...env, [key]: x }, { ...options, tolerance: 1e-8 }) === (meets(r.conditions, env) && meets(r.when?.[i], env));
    }));
  }

  function expression(ast, options) {
    if (['num', 'sym', 'const'].includes(ast.t) && !(ast.t === 'num' && ast.v.includes('.'))) {
      if (ast.name === 'inf') return result('undefined');
      if (ast.name === 'i') return result('failed');
      if (ast.t !== 'const') return result('value', { main: [ast], trivial: true });
    }
    evaluate.start(ast, options);
    X.context.decimalArgs = hasDecimals(ast);
    let v;
    try { v = evaluate.tidy(evaluate.toValue(ast)); } catch (e) {
      if (e instanceof X.Undefined) return notDefined(ast, options);
      if (e instanceof X.TooBig || e instanceof X.Unsure) return approximate(ast, options, e);
      throw e;
    }
    return X.isFree(v) || A.freeVars(ast).length ? symbolic(ast, v, options) : number(ast, v, options);
  }

  // ---- Числа ----

  const hasDecimals = (ast) => A.some(ast, (n) => (n.t === 'num' && n.v.includes('.')) || n.t === 'pct');

  function number(ast, v, options) {
    const q = X.ratOf(v);
    if (q) return rational(ast, q, options);
    const main = forms.toAst(v);
    if (!agrees(ast, main, options, v)) return result('failed');
    const r = precise.sure(main, {}, options), x = r && r.e < 1e-8 * Math.abs(r.v) ? r.v : X.precise(v);
    const near = x === null ? null : forms.approx(x);
    return result('value', { main: [main], alt: near ? [near] : [] });
  }

  // Ответ сам угол, а не синус угла: arcsin(1/3) + 30°
  const isAngle = (a) => a.t === 'deg' || (a.t === 'fn' ? A.ARC.includes(a.name) : ['add', 'mul', 'div', 'neg', 'abs', 'pct'].includes(a.t) && A.children(a).some(isAngle));

  function rational(ast, q, options) {
    const minutes = A.some(ast, (n) => n.t === 'deg' && n.m);
    const p = q.p < 0n ? -q.p : q.p;
    const exact = forms.toAst(X.rat(q)), decimal = forms.decimal(q);
    if (!agreesRational(ast, q, options)) return result('failed');
    const long = String(p).length + (q.q === 1n ? 0 : String(q.q).length) > MAX_NUMBER;
    let list;
    if (long) list = [decimal];
    else if (q.q !== 1n && hasDecimals(ast) && (!decimal.approx || String(q.q).length > 9)) // 1,5/7 = 3/14, но 1,1^20 ≈ 6,7275
      list = [decimal, exact, ...forms.numberForms(q).slice(0, -1)];
    else list = [exact, ...forms.numberForms(q)];
    const angular = options.angle === 'deg' && isAngle(ast);
    const turn = angular && (q.q !== 1n || minutes) ? forms.dms(q) : null; // 41°6′10″
    if (turn) list.splice(minutes ? 0 : list.length, 0, turn);
    const [main, ...alt] = list;
    return result('value', { main: [main], alt: alt.filter((a) => a.approx || !forms.same(a, ast)), exact: !main.approx });
  }

  // Точный ответ не получен: слишком большое число или не установлен знак.
  function approximate(ast, options, error) {
    if (A.freeVars(ast).length) return result('failed');
    const r = precise.sure(ast, {}, options);
    if (r && Number.isFinite(r.v) && r.e < 1e-8 * Math.abs(r.v)) return result('value', { main: [forms.approx(r.v)], exact: false });
    const m = error instanceof X.TooBig ? evaluate.magnitude(ast) : null;
    if (!m || !m.s || !(Math.abs(m.log) < 1e11)) return result('failed');
    const main = m.log > -6 && m.log < 15 ? forms.approx(m.s * 10 ** m.log) : forms.scientific(m.s, m.log);
    return result('value', { main: [main], exact: false });
  }

  function notDefined(ast, options) {
    if (A.freeVars(ast).length || A.some(ast, (n) => n.t === 'const' && n.name === 'inf')) return result('undefined');
    const r = precise.sure(ast, {}, options);
    if (r && Number.isFinite(r.v) && r.e < 1e-6 * Math.max(1, Math.abs(r.v))) return result('failed'); // numeric видит обычное число
    return result('undefined', { alt: complexForm(ast, options) });
  }
  // √(−4) → 2i
  function complexForm(ast, options) {
    try {
      evaluate.start(ast, { ...options, complex: true });
      const v = evaluate.toValue(ast), node = forms.toAst(v);
      const a = numeric.value(ast, {}, { ...options, complex: true }), b = numeric.value(node, {}, { ...options, complex: true });
      const ok = a && b && Math.hypot(a.re - b.re, a.im - b.im) <= 1e-9 * Math.max(1, Math.hypot(a.re, a.im));
      return ok && A.some(node, (n) => n.t === 'const' && n.name === 'i') ? [node] : [];
    } catch (e) {
      if (e instanceof X.Undefined || e instanceof X.TooBig || e instanceof X.Unsure || e instanceof evaluate.Unsupported) return [];
      throw e;
    }
  }

  // ---- Выражения с буквами ----

  const terms = (a) => (a.t === 'div' ? Math.max(terms(a.a), terms(a.b)) : a.t === 'neg' ? terms(a.x) : a.t === 'add' ? a.args.length : 1);
  function symbolic(ast, v, options) {
    const decimal = hasDecimals(ast);
    const expanded = forms.toAst(v), factored = forms.factored(v);
    const list = [];
    const q = X.ratOf(v);
    const values = q ? forms.numberForms(q) : X.isFree(v) ? [] : [forms.approx(numeric.value(expanded, {}, options))];
    const push = (node) => { if (node && !list.some((x) => forms.same(x, node))) list.push(node); };
    // √(x + 3,4) внутри записан с целыми коэффициентами, десятичный множитель перед ним только путает
    const rooted = X.gens(v).some((g) => (g.kind === 'r' || g.kind === 'a') && g.base.size > 1);
    if (decimal && !rooted) push(forms.toAst(v, { decimal: true }));
    if (factored && (terms(expanded) > 7 || (forms.same(expanded, ast) && !decimal))) push(factored);
    if (terms(expanded) <= 25 || !factored) push(expanded);
    push(factored);
    values.forEach(push);
    const good = list.filter((node) => agrees(ast, node, options));
    if (!good.length || good[0] !== list[0]) return result('failed');
    return result('value', { main: [good[0]], alt: good.slice(1).filter((node) => !forms.same(node, ast)) });
  }

  // ---- Сверка с независимым вычислителем ----

  // Целые точки нужны факториалу, отрицательные — корням и модулям.
  const POINTS = [0.37, 1.6, -0.62, -1.7, 2.3, 5.1, -2.4, 0.81, 3, 2, 7, 4, -3, 1, -0.33, 9.7, 0.05, -11.3, 30.5, 0.93];
  function samples(keys) {
    if (!keys.length) return [{}];
    const list = [];
    for (let i = 0; i < 40; i++) {
      const env = {};
      keys.forEach((k, j) => { env[k] = POINTS[(i + j * (3 + Math.floor(i / POINTS.length) * 4)) % POINTS.length]; });
      list.push(env);
    }
    return list;
  }

  // Там, где исходное выражение определено, ответ тоже определён и равен ему. Хотя бы одна точка обязана сравниться.
  // v: точное значение числа, в котором double теряет цифры: (1 − √2)³¹ = 54608393 − … сравниваем через него.
  function agrees(ast, node, options, v) {
    let compared = 0;
    const letters = A.freeVars(ast), estimate = letters.length ? numeric.estimate : precise.sure;
    for (const env of samples(letters)) {
      const a = estimate(ast, env, options);
      if (!a || !Number.isFinite(a.v)) continue;
      let b = estimate(node, env, options);
      if (!b) return false;
      if (v && !(b.e <= 1e-9 * Math.abs(b.v))) { const x = X.precise(v); if (x !== null) b = { v: x, e: 0 }; }
      if (!Number.isFinite(b.v)) continue; // не хватает точности double
      if (Math.abs(a.v - b.v) > 4 * (a.e + b.e) + (node.approx ? 1e-6 : 1e-9) * Math.max(Math.abs(a.v), Math.abs(b.v))) return false;
      if (a.e + b.e <= 1e-4 * Math.max(1, Math.abs(a.v))) compared++;
    }
    return compared > 0;
  }

  function agreesRational(ast, q, options) {
    const r = precise.sure(ast, {}, options);
    if (!r) return false;
    if (Number.isFinite(r.v)) {
      const x = ratio(q);
      return Math.abs(r.v - x) <= 4 * r.e + 1e-9 * Math.abs(x);
    }
    const m = evaluate.magnitude(ast); // больше, чем вмещает double: сверяем порядок
    if (!m) return !A.some(ast, (n) => ['fn', 'log', 'root'].includes(n.t)); // чистая арифметика на BigInt
    return m.s === (q.p < 0n ? -1 : 1) && Math.abs(m.log - (forms.log10(q.p < 0n ? -q.p : q.p) - forms.log10(q.q))) < 1e-6 * Math.max(1, Math.abs(m.log));
  }
  const ratio = (q) => {
    const a = Number(q.p), b = Number(q.q);
    if (Number.isFinite(a) && Number.isFinite(b)) return a / b;
    return (q.p < 0n ? -1 : 1) * 10 ** (forms.log10(q.p < 0n ? -q.p : q.p) - forms.log10(q.q));
  };

  Calc.engine.solve = solve;
})();
