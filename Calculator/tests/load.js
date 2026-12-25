'use strict';
// Загружает в Node те же файлы и в том же порядке, что и страница. Возвращает Calc.
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

function scripts() {
  const html = fs.readFileSync(path.join(root, 'Calculator.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  return [...html.matchAll(/<script\b([^>]*)>/g)].map(([, attrs]) => ({
    src: /\bsrc="([^"]+)"/.exec(attrs)?.[1],
    ui: /\bdata-ui\b/.test(attrs),
  })).filter((s) => s.src);
}

for (const { src, ui } of scripts()) {
  if (ui) continue;
  const exported = require(path.join(root, src));
  if (src.endsWith('nerdamer.js')) globalThis.nerdamer = exported;
}

module.exports = globalThis.Calc;
module.exports.scripts = scripts;
