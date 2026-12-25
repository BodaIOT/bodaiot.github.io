'use strict';
// Курсы ЦБ РФ: разбор ответа, пересчёт, поиск валюты и загрузка с сохранением. DOM и часов здесь нет, их передают.
//
//   parse(text)                     XML или JSON зеркала → { date: '2026-12-26', list: [{ code, name, nominal, value }] };
//                                   null, если это не курсы. value — строка '81,9040': рублей за nominal единиц
//   rateOf(data, 'USD')             точная дробь: рублей за единицу; у RUB 1; незнакомый код — undefined
//   convert(data, from, to, v)      точная дробь
//   nameOf(data, code), find(codes, data, 'доллар'), codes(data)     сначала ходовые, остальные по алфавиту
//   const r = rates({ fetch, now, store, changed })
//     r.open()      раздел открыли: сохранённое показать сразу, старше TTL обновить
//     r.refresh()   кнопка «Обновить» или «Повторить»
//     r.reread()    другая вкладка записала свои курсы
//     r.state       { data, loaded, busy, failed }: data и loaded пусты, пока показать нечего; loaded — время загрузки, мс;
//                   failed — последняя попытка не удалась. После каждого изменения зовётся changed()
//
// Сам cbr.ru странице недоступен (нет Access-Control-Allow-Origin), поэтому данные берутся с зеркала. Запрос ничего
// не говорит о пользователе: без cookie, без адреса страницы, без параметров.
(function () {
  const { parse: number, fraction, mul, div } = Calc.tools.number; // курсы пишет ЦБ, язык интерфейса ни при чём
  const { i18n } = Calc;
  const URLS = ['https://www.cbr-xml-daily.ru/daily_utf8.xml', 'https://www.cbr-xml-daily.ru/daily_json.js'];
  const TTL = 180 * 60 * 1000, TIMEOUT = 8000, KEY = 'rates';
  const LIMIT = 200, SIZE = 300000; // валют; знаков в ответе
  const HOME = 'RUB';

  const FIRST = ['RUB', 'USD', 'EUR', 'CNY', 'GBP', 'JPY', 'CHF', 'TRY', 'KZT', 'BYN', 'AED'];

  // ---- Разбор ----
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const text = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, k) => ENTITIES[k]).replace(/\s+/g, ' ').trim();
  function day(y, m, d) { // дата существует
    const t = new Date(Date.UTC(+y, m - 1, +d));
    return +y > 1990 && t.getUTCMonth() === m - 1 && t.getUTCDate() === +d ? `${y}-${m}-${d}` : null;
  }
  // Одна проверка на всё: ответ сети и сохранённое раньше
  function clean(data) {
    const date = /^(\d{4})-(\d\d)-(\d\d)$/.exec(data?.date);
    if (!date || !day(date[1], date[2], date[3]) || !Array.isArray(data.list)) return null;
    const seen = new Set([HOME]), list = [];
    for (const e of data.list.slice(0, LIMIT)) {
      const code = String(e?.code ?? ''), nominal = String(e?.nominal ?? ''), value = String(e?.value ?? '').replace('.', ',');
      if (!/^[A-Z]{3}$/.test(code) || seen.has(code) || !/^[1-9]\d{0,8}$/.test(nominal) || !/^\d{1,12}(,\d{1,12})?$/.test(value) || !/[1-9]/.test(value)) continue;
      seen.add(code);
      list.push({ code, name: (typeof e.name === 'string' ? e.name : '').slice(0, 80) || code, nominal, value });
    }
    return seen.has('USD') ? { date: data.date, list } : null;
  }
  function parse(raw) {
    const s = String(raw ?? '');
    if (s.length > SIZE) return null;
    if (/^\s*\{/.test(s)) {
      let json;
      try { json = JSON.parse(s); } catch { return null; }
      if (!json.Valute || typeof json.Valute !== 'object') return null;
      return clean({ date: String(json.Date ?? '').slice(0, 10), list: Object.values(json.Valute).map((v) => ({ code: v?.CharCode, name: v?.Name, nominal: v?.Nominal, value: v?.Value })) });
    }
    const date = /<ValCurs\b[^>]*\bDate="(\d\d)\.(\d\d)\.(\d{4})"/.exec(s);
    if (!date) return null;
    const list = s.split(/<Valute\b/).slice(1).map((block) => {
      const tag = (name) => text(new RegExp(`<${name}>([^<]*)</${name}>`).exec(block)?.[1] ?? '');
      return { code: tag('CharCode'), name: tag('Name'), nominal: tag('Nominal'), value: tag('Value') };
    });
    return clean({ date: `${date[3]}-${date[2]}-${date[1]}`, list });
  }

  // ---- Пересчёт и поиск ----
  const entry = (data, code) => data?.list.find((e) => e.code === code);
  function rateOf(data, code) {
    if (code === HOME) return fraction(1n);
    const e = entry(data, code);
    return e && div(number(e.value), number(e.nominal));
  }
  const convert = (data, from, to, v) => div(mul(v, rateOf(data, from)), rateOf(data, to));
  const nameOf = (data, code) => i18n.find('currencies')[code]?.[0] || entry(data, code)?.name || code;
  function codes(data) {
    const rank = (c) => (FIRST.includes(c) ? FIRST.indexOf(c) : FIRST.length);
    return [HOME, ...(data?.list.map((e) => e.code) ?? [])].sort((a, b) => rank(a) - rank(b) || nameOf(data, a).localeCompare(nameOf(data, b), i18n.lang));
  }
  const plain = (s) => s.toLowerCase().replaceAll('\u0451', '\u0435'); // ё как е
  const aliases = (code) => i18n.langs.flatMap((lang) => i18n.words[lang].currencies[code] ?? []).join(' ');
  // Каждое слово запроса есть в коде, названии ЦБ, названии или стране на любом из языков; совпал код — такая валюта первая
  function find(list, data, query) {
    const words = plain(query).split(/\s+/).filter(Boolean);
    if (!words.length) return list;
    const found = list.filter((code) => { const all = plain(`${code} ${aliases(code)} ${entry(data, code)?.name ?? ''}`); return words.every((w) => all.includes(w)); });
    const first = (code) => (plain(code).startsWith(words[0]) ? 0 : 1);
    return found.sort((a, b) => first(a) - first(b));
  }

  // ---- Загрузка ----
  function rates({ fetch, now, store, changed = () => {}, timeout = TIMEOUT }) {
    const state = { data: null, loaded: 0, busy: false, failed: false };
    let work = null;
    function restore() {
      const saved = store.get(KEY), data = clean(saved);
      if (!data || !Number.isFinite(saved.loaded) || (state.data && saved.loaded <= state.loaded)) return false;
      Object.assign(state, { data, loaded: saved.loaded, failed: false });
      return true;
    }
    const fresh = () => { const age = now() - state.loaded; return !!state.data && age >= 0 && age < TTL; }; // часы перевели назад — тоже устарело
    async function take(url) {
      const stop = new AbortController();
      let timer;
      const late = new Promise((_, reject) => { timer = setTimeout(() => { reject(new Error('timeout')); stop.abort(); }, timeout); });
      const load = async () => {
        const answer = await fetch(url, { signal: stop.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
        const data = parse(await answer.text());
        if (!data) throw new Error('not rates');
        return data;
      };
      try { return await Promise.race([load(), late]); } finally { clearTimeout(timer); }
    }
    async function load() {
      let data = null;
      for (const url of URLS) {
        try { data = await take(url); break; } catch { /* следующий адрес */ }
      }
      state.busy = false;
      work = null;
      state.failed = !data;
      if (data) {
        Object.assign(state, { data, loaded: now() });
        store.set(KEY, { ...data, loaded: state.loaded });
      }
      changed();
    }
    function refresh() { // повторное нажатие и возврат в раздел ждут тот же запрос
      if (work) return work;
      state.busy = true;
      work = load();
      changed();
      return work;
    }
    return {
      state,
      refresh,
      open() { restore(); if (!fresh()) return refresh(); changed(); return work ?? Promise.resolve(); },
      reread() { store.fresh(KEY); if (restore()) changed(); },
    };
  }

  Calc.tools.currency = { parse, clean, rateOf, convert, nameOf, codes, find, rates, entry, URLS, TTL, KEY, HOME };
})();
