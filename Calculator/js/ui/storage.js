'use strict';
// Память между запусками. DOM здесь нет: хранилище передаёт вызывающий.
//
//   const store = Calc.ui.storage(() => localStorage);   обращение само может бросить исключение, поэтому функция
//   store.get('history')          прочитанное из JSON или undefined: ключа нет, данные битые, доступ запрещён
//   store.set('history', value)   false, если записать не удалось (запрет, нет места)
//   store.drop('draft')          удалить ключ
//   store.fresh('history')        другая вкладка записала своё: значение из памяти вкладки больше не нужно
//
// Незаписанное остаётся в памяти вкладки, и get его возвращает: до перезагрузки всё работает как обычно.
// На домене живут другие страницы пользователя, поэтому у всех ключей приставка PREFIX, чужие ключи не трогаем.
(function () {
  const PREFIX = 'calculator.';

  function storage(area) {
    const memory = new Map(); // ключ → JSON, который не удалось записать
    return {
      get(key) {
        try { return JSON.parse(memory.get(key) ?? area().getItem(PREFIX + key) ?? undefined); } catch { return undefined; }
      },
      set(key, value) {
        const text = JSON.stringify(value);
        try { area().setItem(PREFIX + key, text); } catch { memory.set(key, text); return false; }
        memory.delete(key);
        return true;
      },
      drop(key) { memory.delete(key); try { area().removeItem(PREFIX + key); } catch { /* доступа нет, значит и записи нет */ } },
      fresh(key) { memory.delete(key); },
    };
  }

  Calc.ui.storage = Object.assign(storage, { PREFIX });
})();
