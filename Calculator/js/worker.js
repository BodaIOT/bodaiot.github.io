'use strict';
// Расчёт в отдельном потоке. Своего списка файлов нет: страница присылает его первым сообщением (адреса скриптов ядра
// из Calculator.html вместе с ?v=…), поэтому здесь всегда те же файлы той же версии.
//
//   ← { scripts: [адреса] }        → { ready: true } или { broken: текст }
//   ← { id, ast, options }         → { id, result }
self.onmessage = ({ data }) => {
  if (data.scripts) {
    try { importScripts(...data.scripts); } catch (e) { self.postMessage({ broken: String(e) }); return; }
    self.postMessage({ ready: true });
    return;
  }
  let result;
  try { result = Calc.engine.solve(data.ast, data.options); } catch (e) { console.error(e); result = { kind: 'failed' }; }
  self.postMessage({ id: data.id, result });
};
