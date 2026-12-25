'use strict';
// Ответ одной строкой для эталонов этапа 4 (запись описана в cases/systems.js)
const { print } = require('./load.js').core;

const row = (r) => (r.approx || (r.t === 'rel' && r.r.approx) ? '≈' : '') + print(r);
const part = (s) => (s.t === 'system' ? s.rows.map(row).join('; ') : row(s));
const join = (list) => list.map(part).join(' | ');
// Разбор случаев: «cases a>0: x=-a/2 || a<0: none»; ближайшие корни: «endless ≈… по одному …»
const line = (r) => (r.kind === 'cases' ? `cases ${r.cases.map((c) => `${join(c.on)}: ${line(c.result)}`).join(' || ')}` : plain(r) + (r.kind === 'endless' ? `${r.infinite ? '' : ' много'}${r.spread ? ` по одному ${join(r.spread)}` : ''}` : ''));
exports.line = line;
const plain = (r) => [
  ['solutions', 'intervals'].includes(r.kind) ? '' : r.kind, r.when ? r.main.map((s, i) => part(s) + (r.when[i].length ? ` при ${r.when[i].map(row).join(', ')}` : '')).join(' | ') : join(r.main), r.alt.length ? `alt ${join(r.alt)}` : '', r.complex.length ? `C ${join(r.complex)}` : '',
  r.conditions && r.conditions.length ? `при ${r.conditions.map(row).join(', ')}` : '', r.free ? `free ${r.free.map(print).join(', ')}` : '',
].filter(Boolean).join(' ');
