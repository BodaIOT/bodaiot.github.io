'use strict';
// Сколько работы сделал расчёт: timed(fn) → [результат, мс].
//
// Часы на стене для пределов времени не годятся: npm test запускает файлы параллельно, и пока процесс ждёт
// ядра, часы идут. Процессорное время такого ожидания не считает, но прибавляет фоновые потоки V8 (сборка мусора,
// компиляция), поэтому без нагрузки оно больше. Берём меньшее из двух: зависший или медленный расчёт увеличивает оба.
function timed(fn) {
  const cpu = process.cpuUsage(), start = performance.now();
  const result = fn();
  const wall = performance.now() - start, { user, system } = process.cpuUsage(cpu);
  return [result, Math.min(wall, (user + system) / 1000)];
}
module.exports = { timed };
