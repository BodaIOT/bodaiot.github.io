'use strict';
// Независимая сверка предела: значения самой функции всё ближе к точке, с повышенной точностью (core.precise).
//
//   approach.confirm(ast, key, { to, side }, claim, env)   'yes', 'no' или 'unknown'
//     to      AST точки, { t: 'const', name: 'inf' } или минус она          side  '+' или '−' у конечной точки
//     claim   { v: AST } | { inf: ±1 } | { wave: true } | { empty: true }, как у limit.find, но значение — AST
//
// Подходим двумя последовательностями: 1/t при t = 10^(3^j) (ловит и логарифмы) и t = 10·2^j (для экспонент, которые
// при больших t не помещаются никуда). Точки сбиты множителем 1,0372…: на целых sin(πt) кажется нулём.
// Сходимость: расстояние до ответа не просто мало, а убывает от шага к шагу. Предел 0,001 вместо 0 так не пройдёт.
(function () {
  const { ast: A, numeric, precise } = Calc.core;
  const FACTOR = 10372911n; // 1,0372911

  const isInf = (a) => (a.t === 'neg' ? isInf(a.x) : a.t === 'const' && a.name === 'inf');
  function point(to, side, t) { // t — AST большого числа
    if (isInf(to)) return to.t === 'neg' ? A.neg(t) : t;
    const step = A.div(1, t);
    return side === '-' ? A.sub(to, step) : A.add(to, step);
  }
  // Множитель √3: точка иррациональна, и xˣ слева от нуля не определено, как и положено, а 2^x не превращается в корень огромной степени
  const odd = (n) => A.mul(n, A.root(3, 2));
  const huge = (k) => odd(A.num(String(FACTOR) + '0'.repeat(k - 7)));
  const FAR = [huge(7 + 1), huge(7 + 3), huge(7 + 9), huge(7 + 27), huge(7 + 81), huge(7 + 243), huge(7 + 729)];
  const NEAR = Array.from({ length: 11 }, (_, j) => odd(A.num((5.98897 * 2 ** j).toFixed(6))));

  const read = (node, env) => { const r = precise(node, env, { far: false }); return !r ? undefined : Number.isFinite(r.v) ? r.v : null; }; // null: сосчитать не удалось

  function falls(d) { // расстояния до ответа стремятся к нулю
    const e = d.map(Math.abs), last = e.at(-1), start = e[0];
    if (last === 0 && e.at(-2) === 0) return true;
    if (last <= 1e-12) return true;
    let steps = 0;
    for (let i = e.length - 3; i < e.length; i++) if (i > 0 && e[i] <= 0.8 * e[i - 1]) steps++;
    return steps >= 3 && last <= 0.5 * start;
  }
  function grows(f) {
    const n = f.length, step = (i) => f[i] - f[i - 1];
    if (f.at(-1) > 1e6 && f.at(-1) > f.at(-2)) return true;
    return n >= 4 && [n - 3, n - 2, n - 1].every((i) => step(i) > 0) && step(n - 1) >= 0.75 * step(n - 2) && step(n - 2) >= 0.75 * step(n - 3) && f.at(-1) > 1;
  }

  function confirm(ast, key, { to, side }, claim, env = {}, budget = 400) {
    const x = (t) => Calc.engine.derive.replace(ast, key, point(to, side, t));
    const steep = A.some(ast, (n) => (n.t === 'pow' && A.freeVars(n.n).includes(key)) || (n.t === 'fn' && A.HYP.includes(n.name))); // e^(−10⁹) в точности не сосчитать
    if (claim.wave) return swings(x, env, steep);
    if (claim.empty && steep) { if (numeric.value(x(NEAR[3]), env) !== undefined) return 'no'; const seen = NEAR.slice(3, 9).map((t) => read(x(t), env)); return seen.every((v) => v === undefined) ? 'yes' : 'no'; }
    if (claim.empty && NEAR.slice(-3).some((t) => numeric.value(x(t), env) !== undefined)) return 'no';
    const target = claim.v ? (t) => A.sub(x(t), claim.v) : x;
    let verdict = 'unknown';
    for (const list of steep ? [NEAR, FAR] : [FAR, NEAR]) {
      const values = [], limit = performance.now() + budget;
      let missing = 0;
      for (const t of list) {
        if (performance.now() > limit) break;
        const v = read(target(t), env);
        if (v === undefined) { missing++; values.length = 0; } else if (v !== null) {
          missing = 0; values.push(v);
          if (list === FAR && !claim.empty && values.length >= 4 && (claim.v ? falls(values) : grows(values.map((u) => u * claim.inf)))) return 'yes'; // e^(−x) дальше считать долго
        } else if (list === FAR && values.length < 3) break;
      }
      if (claim.empty) { if (missing >= 3) return 'yes'; if (values.length >= 3) return 'no'; continue; }
      if (missing) { if (missing >= 3 && list === FAR) return 'no'; continue; }
      if (values.length < 4) continue;
      const ok = claim.v ? falls(values) : grows(values.map((v) => v * claim.inf));
      if (ok) return 'yes';
      if (claim.v && values.length >= 4 && values.every((d, i) => !i || Math.abs(d) < 0.995 * Math.abs(values[i - 1]))) return 'unknown'; // (ln x)^(−0,1) убывает, но слишком медленно
      verdict = claim.v && !wavy(x, env, claim.v, list) ? 'no' : 'unknown';
      if (verdict === 'unknown' && claim.v) return 'yes';
    }
    return verdict;
  }

  // Колебания с затухающим размахом: sin t/√t. Сравниваем наибольшее расстояние в окнах [T; 2T]
  function wavy(x, env, v, list) {
    const windows = list === FAR ? [1e2, 1e5, 1e8, 1e11] : [20, 80, 320, 1280], sizes = [];
    for (const T of windows) {
      let top = 0;
      for (let i = 0; i < 9; i++) {
        const r = read(A.sub(x(A.num((T * (1 + ((i * 0.618034 + 0.137) % 1))).toFixed(6))), v), env);
        if (r === undefined) return false;
        if (r !== null) top = Math.max(top, Math.abs(r));
      }
      sizes.push(top);
    }
    return sizes.every((s, i) => !i || s <= 0.7 * sizes[i - 1]);
  }
  // Предела нет: размах значений не уменьшается, как далеко ни уходи
  function swings(x, env, steep) {
    const f = (t) => numeric.estimate(x(A.num(t.toFixed(6))), env), sizes = [];
    for (const T of steep ? [15, 30, 60, 120] : [50, 1e3, 1e5, 1e7, 1e9]) {
      let lo = Infinity, hi = -Infinity, holes = 0, seen = 0;
      for (let i = 0; i < 40; i++) {
        const r = f(T * (1 + ((i * 0.618034 + 0.137) % 1)));
        if (!r) { holes++; continue; }
        if (!Number.isFinite(r.v) || r.e > 1e-3 * Math.max(1, Math.abs(r.v))) continue;
        seen++; lo = Math.min(lo, r.v); hi = Math.max(hi, r.v);
      }
      if (seen + holes < 20) continue;
      sizes.push(holes > 4 && seen > 4 ? Infinity : hi - lo); // определена не везде, как ни подходи: √(sin t)
    }
    return sizes.length >= 2 && sizes[0] > 1e-9 && sizes.at(-1) >= 0.4 * sizes[0] && sizes.every((s) => s >= 0.3 * sizes[0]) ? 'yes' : 'unknown';
  }

  Calc.engine.approach = { confirm, isInf };
})();
