'use strict';
// Величины и единицы раздела «Конвертер». Коэффициенты точные, дробями на BigInt; DOM здесь нет.
//
//   quantities                          [{ id, a, b, signed, units: [{ id, k, zero }] }] по порядку на экране
//     k     сколько основных единиц в одной этой (основная — та, у которой k = 1)
//     zero  сколько основных единиц в её нуле: только у температуры, 0 °C = 273,15 K
//     a, b  какие единицы стоят сначала; signed — отрицательные значения имеют смысл
//   isSigned('angle')                   отрицательные значения имеют смысл
//   convert('length', 'km', 'mi', v)    точная дробь
//   check('temperature', 'C', v)        '' или 'negative' (меньше нуля не бывает), 'cold' (ниже абсолютного нуля)
//   coldest('C')                        абсолютный ноль в этой единице
//   title('length'), name('length', 'km'), sign('length', 'km'), note('length', 'km')     слова на нынешнем языке
//
// Коды величин и единиц лежат в хранилище пользователя: не переименовывать. Слова отдельно, в js/i18n: units.
// Определения: дюйм 25,4 мм, фунт 0,45359237 кг, g = 9,80665 м/с², калория 4,184 Дж (термохимическая) и 4,1868 Дж
// (международная), эВ 1,602176634·10⁻¹⁹ Дж (СИ 2019), мм рт. ст. 133,322387415 Па, год 365,2425 суток (григорианский).
// π взято с 38 знаками после запятой: радианы — единственные, у кого коэффициент не точный.
(function () {
  const { parse, fraction, mul, div, add, sub, order } = Calc.tools.number;
  const num = (text) => { const [head, e = 0] = text.split('e'), v = parse(head), s = 10n ** BigInt(Math.abs(e)); return e < 0 ? fraction(v.n, v.d * s) : fraction(v.n * s, v.d); };
  // '1852/3600', '75*9.80665', '1.6e-19': слева направо
  const exact = (text) => text.split(/(?=[*/])/).map((part) => part.trim()).reduce((v, part) => (part[0] === '*' ? mul(v, num(part.slice(1))) : part[0] === '/' ? div(v, num(part.slice(1))) : num(part)), null);

  const PI = '3.14159265358979323846264338327950288420';
  const PSI = '0.45359237*9.80665/0.0254/0.0254';
  const ZERO = fraction(0n);
  const quantity = (id, a, b, units, more = {}) => ({
    id, a, b, signed: false, ...more,
    units: Object.entries(units).map(([code, k]) => (Array.isArray(k) ? { id: code, k: exact(k[0]), zero: exact(k[1]) } : { id: code, k: exact(k), zero: ZERO })),
  });

  const quantities = [
    quantity('length', 'in', 'cm', { nm: '1e-9', um: '1e-6', mm: '0.001', cm: '0.01', dm: '0.1', m: '1', km: '1000', in: '0.0254', ft: '0.3048', yd: '0.9144', mi: '1609.344', nmi: '1852' }),
    quantity('mass', 'lb', 'kg', { ug: '1e-9', mg: '1e-6', g: '0.001', kg: '1', q: '100', t: '1000', ct: '0.0002', oz: '0.028349523125', ozt: '0.0311034768', lb: '0.45359237', st: '6.35029318', ston: '907.18474', lton: '1016.0469088' }),
    quantity('speed', 'kmh', 'ms', { ms: '1', kms: '1000', mmin: '1/60', kmh: '1000/3600', mph: '0.44704', kn: '1852/3600', fps: '0.3048' }),
    quantity('time', 'd', 'h', { ms: '0.001', s: '1', min: '60', h: '3600', d: '86400', wk: '604800', mo: '365.2425/12*86400', y365: '365*86400', y: '365.2425*86400' }),
    quantity('temperature', 'C', 'F', { C: ['1', '273.15'], F: ['5/9', '459.67*5/9'], K: ['1', '0'], R: ['5/9', '0'] }, { signed: true }),
    quantity('area', 'a', 'm2', { mm2: '1e-6', cm2: '1e-4', dm2: '0.01', m2: '1', a: '100', ha: '1e4', km2: '1e6', in2: '0.0254*0.0254', ft2: '0.3048*0.3048', yd2: '0.9144*0.9144', ac: '4840*0.9144*0.9144', mi2: '1609.344*1609.344' }),
    quantity('volume', 'galus', 'l', { ml: '0.001', l: '1', m3: '1000', tsp: '0.005', tbsp: '0.015', in3: '0.016387064', ft3: '28.316846592', flozus: '3.785411784/128', ptus: '3.785411784/8', qtus: '3.785411784/4', galus: '3.785411784', flozuk: '4.54609/160', ptuk: '4.54609/8', galuk: '4.54609', bbl: '42*3.785411784' }),
    quantity('data', 'GB', 'GiB', { bit: '1/8', kbit: '1000/8', Mbit: '1e6/8', Gbit: '1e9/8', B: '1', KB: '1000', KiB: '1024', MB: '1e6', MiB: '1048576', GB: '1e9', GiB: '1073741824', TB: '1e12', TiB: '1099511627776' }),
    quantity('pressure', 'atm', 'bar', { Pa: '1', hPa: '100', kPa: '1000', MPa: '1e6', bar: '1e5', atm: '101325', at: '98066.5', mmHg: '133.322387415', torr: '101325/760', mmH2O: '9.80665', inHg: '25.4*133.322387415', psi: PSI }),
    quantity('energy', 'kcal', 'kJ', { J: '1', kJ: '1000', MJ: '1e6', cal: '4.184', kcal: '4184', calit: '4.1868', kcalit: '4186.8', Wh: '3600', kWh: '3.6e6', BTU: '1055.05585262', eV: '1.602176634e-19' }),
    quantity('power', 'ps', 'kW', { W: '1', kW: '1000', MW: '1e6', ps: '75*9.80665', hp: '550*0.3048*0.45359237*9.80665', kcalh: '4186.8/3600', Gcalh: '4186.8e6/3600', BTUh: '1055.05585262/3600' }),
    quantity('angle', 'deg', 'rad', { deg: '1', arcmin: '1/60', arcsec: '1/3600', rad: `180/${PI}`, mrad: `0.18/${PI}`, gon: '0.9', rev: '360' }, { signed: true }),
  ];

  // Слова нынешнего языка: { length: { title, km: [название, знак, пояснение] } }
  const words = (q) => Calc.i18n.words[Calc.i18n.lang].units[q];

  const byId = new Map(quantities.map((q) => [q.id, { ...q, map: new Map(q.units.map((u) => [u.id, u])) }]));
  const unit = (q, id) => byId.get(q).map.get(id);
  const hasQuantity = (q) => byId.has(q);
  const has = (q, id) => byId.has(q) && byId.get(q).map.has(id);
  const base = (u, v) => add(mul(v, u.k), u.zero);
  const convert = (q, from, to, v) => { const t = unit(q, to); return div(sub(base(unit(q, from), v), t.zero), t.k); };
  function check(q, id, v) {
    if (q === 'temperature') return order(base(unit(q, id), v), ZERO) < 0 ? 'cold' : '';
    return v.n < 0n && !byId.get(q).signed ? 'negative' : '';
  }
  const coldest = (id) => convert('temperature', 'K', id, ZERO);

  Calc.tools.units = {
    quantities, hasQuantity, isSigned: (q) => byId.get(q).signed, has, convert, check, coldest,
    get WORDS() { return Calc.i18n.words[Calc.i18n.lang].units; },
    title: (q) => words(q).title, name: (q, id) => words(q)[id][0], sign: (q, id) => words(q)[id][1], note: (q, id) => words(q)[id][2] || '',
  };
})();
