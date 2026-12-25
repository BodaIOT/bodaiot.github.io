'use strict';
// После обновления сайта страница и worker не должны взять из кеша старые файлы: см. tools/version.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { links, version, stamp } = require('../tools/version.js');

test('у всех файлов страницы один номер версии, и он соответствует содержимому', () => {
  const list = links(), now = version();
  assert.ok(list.length > 25);
  assert.ok(list.some((l) => l.file === 'js/ui/app.js') && list.some((l) => l.file === 'css/app.css'));
  for (const { file, version: v } of list) assert.equal(v, now, `${file}: файлы изменились, запусти npm run version`);
});

test('новый файл без номера получает его, повторная запись ничего не меняет', () => {
  const html = '<link href="css/app.css"><script src="js/ui/app.js?v=old"></script><a href="https://x.y/js/z.js">';
  const out = stamp(html), v = version(html);
  assert.equal(out, `<link href="css/app.css?v=${v}"><script src="js/ui/app.js?v=${v}"></script><a href="https://x.y/js/z.js">`);
  assert.equal(stamp(out), out);
});
