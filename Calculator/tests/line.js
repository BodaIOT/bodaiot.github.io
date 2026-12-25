'use strict';
// Ответ одной строкой для эталонов этапа 4 (запись описана в cases/systems.js)
const { print } = require('./load.js').core;

const row = (r) => (r.approx || (r.t === 'rel' && r.r.approx) ? '≈' : '') + print(r);
const part = (s) => (s.t === 'system' ? s.rows.map(row).join('; ') : row(s));
const join = (list) => list.map(part).join(' | ');
exports.line = (r) => [
  ['solutions', 'intervals'].includes(r.kind) ? '' : r.kind, join(r.main), r.alt.length ? `alt ${join(r.alt)}` : '', r.complex.length ? `C ${join(r.complex)}` : '',
  r.conditions && r.conditions.length ? `при ${r.conditions.map(row).join(', ')}` : '', r.free ? `free ${r.free.map(print).join(', ')}` : '',
].filter(Boolean).join(' ');
