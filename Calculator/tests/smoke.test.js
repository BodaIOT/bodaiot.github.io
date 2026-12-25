'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Calc = require('./load.js');
const { equations } = require('./cases/golden.js');
const root = path.join(__dirname, '..');

test('все файлы, подключённые в Calculator.html, существуют', () => {
  const html = fs.readFileSync(path.join(root, 'Calculator.html'), 'utf8');
  const files = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1].replace(/\?v=.*/, ''));
  assert.ok(files.length >= 3);
  for (const f of files) assert.ok(fs.existsSync(path.join(root, f)), f);
  const css = fs.readFileSync(path.join(root, 'css/theme.css'), 'utf8');
  for (const [, u] of css.matchAll(/url\("([^"]+)"\)/g)) assert.ok(fs.existsSync(path.join(root, 'css', u)), u);
});

test('пространство имён и nerdamer загружены', () => {
  for (const layer of ['core', 'engine', 'editor', 'ui']) assert.equal(typeof Calc[layer], 'object');
  assert.equal(nerdamer.solve('5/x=32/4828', 'x').text(), '{6035/8}');
  assert.equal(nerdamer('defint(x^2,x,0,3)').text(), '9');
});

test('эталоны: корни верны и на [-10; 10] ни один не пропущен', () => {
  for (const { text, f, roots } of equations) {
    for (const r of roots) assert.ok(Math.abs(f(r)) < 1e-9, `${text}: x=${r}, невязка ${f(r)}`);
    for (let x = -10; x < 10; x += 0.0037) { // смена знака без разрыва = корень
      const a = f(x), b = f(x + 0.0037);
      if (!(a * b < 0) || Math.abs(a - b) > 1) continue;
      assert.ok(roots.some((r) => r > x - 1e-6 && r < x + 0.0037 + 1e-6), `${text}: пропущен корень около ${x}`);
    }
  }
});
