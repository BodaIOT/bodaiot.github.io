'use strict';
// Физическая клавиатура: событие keydown → что сделать. DOM не трогает, поэтому проверяется в Node.
//
//   physical(event) → { run: 'left' }   команда редактора
//                     { type: 'x' }     набранный знак для ed.type
//                     { escape: true }  закрыть меню или панель
//                     null              не наше: сочетания с Ctrl и Cmd, Tab, F-клавиши
(function () {
  const COMMANDS = {
    ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Home: 'home', End: 'end',
    Backspace: 'backspace', Delete: 'delete', Enter: 'enter',
  };
  // Знаки латинской раскладки на клавишах, где в русской стоят буквы: б ю Б Ю
  const PUNCTUATION = { Comma: [',', '<'], Period: ['.', '>'] };

  function physical(e) {
    const graph = e.getModifierState?.('AltGraph'); // на части раскладок ^ и | набираются с AltGr
    if (e.isComposing || e.metaKey || ((e.ctrlKey || e.altKey) && !graph)) return null;
    if (e.key === 'Escape') return { escape: true };
    if (Object.hasOwn(COMMANDS, e.key)) return { run: COMMANDS[e.key] };
    if (typeof e.key !== 'string' || [...e.key].length !== 1) return null;
    if (/\p{Script=Cyrillic}/u.test(e.key)) {
      const latin = /^Key([A-Z])$/.exec(e.code)?.[1];
      if (latin) return { type: e.key === e.key.toLowerCase() ? latin.toLowerCase() : latin };
      const pair = PUNCTUATION[e.code];
      return pair ? { type: pair[e.shiftKey ? 1 : 0] } : null;
    }
    if (e.key === ':' && e.code === 'Digit6') return { type: '^' }; // русская раскладка: Shift+6 это «:»
    return /\s/.test(e.key) ? null : { type: e.key };
  }

  Calc.ui.physical = physical;
})();
