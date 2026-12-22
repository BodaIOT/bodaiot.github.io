"use strict";

/* =========================================================
   УТИЛИТЫ
========================================================= */

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const uid = () => Math.random().toString(36).slice(2, 10);
const clone = o => JSON.parse(JSON.stringify(o));

function hexToRgba(hex, a = 1) {
  let h = (hex || "#000").replace("#", "");
  if (h.length === 3) h = h.split("").map(c => c + c).join("");
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function isLight(hex) {
  let h = (hex || "#fff").replace("#", "");
  if (h.length === 3) h = h.split("").map(c => c + c).join("");
  const n = parseInt(h, 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 160;
}
function normUrl(u) {
  u = (u || "").trim();
  if (!u) return "";
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = "https://" + u;
  return u;
}
function hostOf(u) {
  try { return new URL(normUrl(u)).hostname.replace(/^www\./, ""); } catch { return ""; }
}
function getPath(o, p) { return p.split(".").reduce((a, k) => (a == null ? a : a[k]), o); }
function setPath(o, p, v) {
  const ks = p.split("."); const last = ks.pop();
  ks.reduce((a, k) => a[k], o)[last] = v;
}
function deepMerge(base, over) {
  if (Array.isArray(base) || typeof base !== "object" || base === null) return over === undefined ? base : over;
  const out = { ...base };
  if (over && typeof over === "object") {
    for (const k of Object.keys(over)) {
      out[k] = k in base ? deepMerge(base[k], over[k]) : over[k];
    }
  }
  return out;
}

/* =========================================================
   ХРАНИЛИЩЕ ФАЙЛОВ (IndexedDB) — для обоев
========================================================= */

const idb = {
  _db: null,
  open() {
    if (this._db) return Promise.resolve(this._db);
    return new Promise((res, rej) => {
      const r = indexedDB.open("tablo", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("files");
      r.onsuccess = () => { this._db = r.result; res(r.result); };
      r.onerror = () => rej(r.error);
    });
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction("files", mode);
      const req = fn(t.objectStore("files"));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  },
  get(k) { return this.tx("readonly", s => s.get(k)); },
  set(k, v) { return this.tx("readwrite", s => s.put(v, k)); },
  del(k) { return this.tx("readwrite", s => s.delete(k)); },
};

/* =========================================================
   БРЕНДЫ: цвет плитки и логотип подставляются по адресу
========================================================= */

// re — проверяется по домену, rp — по «домен/путь» (для сервисов Яндекса на одном домене).
// bg может быть градиентом, тогда bgc — его основной цвет для редактора.
const YA = "(?:yandex\\.(?:ru|com|by|kz)|ya\\.ru)";
const BRANDS = [
  { re: /(^|\.)(vk\.com|vk\.ru|vkontakte\.ru)$/, bg: "#1263BF", fg: "#ffffff", logo: "logo-vk.png", logoH: 38 },
  { re: /(^|\.)(youtube\.com|youtu\.be)$/, bg: "#C91313", fg: "#ffffff", logo: "logo-youtube.png", logoH: 36 },
  { re: /(^|\.)mvideo\.ru$/, bg: "#E31235", fg: "#ffffff", label: false,
    word: [["М.ВИДЕО"]], wf: "'Arial Black',Arial,sans-serif", ww: 900, ws: 21, wi: true },
  { re: /(^|\.)ozon\.(ru|com)$/, bg: "#005BFF", fg: "#ffffff",
    word: [["OZON"]], wf: "Arial,sans-serif", ww: 800, ws: 24, ls: "0.06em" },
  { re: /(^|\.)(wildberries\.ru|wb\.ru)$/, bg: "linear-gradient(135deg,#CB11AB,#7A1DB8)", bgc: "#CB11AB", fg: "#ffffff",
    logo: "icons/wb.png", logoH: 34 },
  { re: /(^|\.)megamarket\.ru$/, bg: "#8654CC", fg: "#ffffff", label: false,
    word: [["Megamarket"]], wf: "'Segoe UI',Arial,sans-serif", ww: 700, ws: 15 },
  { re: /(^|\.)aliexpress\.(ru|com|us)$/, bg: "#E43225", fg: "#ffffff", label: false,
    word: [["AliExpress"]], wf: "'Segoe UI',Arial,sans-serif", ww: 400, ws: 25 },
  { re: /(^|\.)lamoda\.ru$/, bg: "#111111", fg: "#ffffff", label: false,
    word: [["lamoda"]], wf: "'Segoe UI',Arial,sans-serif", ww: 500, ws: 25 },
  { re: /(^|\.)dns-shop\.ru$/, bg: "#FC8507", fg: "#ffffff", label: false,
    word: [["DNS"]], wf: "'Arial Black',Arial,sans-serif", ww: 900, ws: 26, ls: "0.12em" },
  // сервисы Яндекса
  { rp: new RegExp(`^(market\\.${YA}|${YA}/market)`), bg: "#FF5226", fg: "#ffffff", logo: "icons/market.png", logoH: 42 },
  { rp: new RegExp(`^(images\\.${YA}|${YA}/images)`), bg: "linear-gradient(160deg,#FF8A73,#FFD3C9)", bgc: "#FFB3A3", fg: "#3A1A14",
    logo: "icons/images.png", logoH: 46 },
  { rp: new RegExp(`^(maps\\.${YA}|${YA}/maps)`), bg: "#FC3F1D", fg: "#ffffff", logo: "icons/maps.png", logoH: 44 },
  { rp: new RegExp(`^(pogoda\\.${YA}|${YA}/pogoda)`), bg: "linear-gradient(160deg,#C9E5FF,#A9CCFF)", bgc: "#BAD7FF", fg: "#1D2B44",
    logo: "icons/pogoda.png", logoH: 46 },
  { rp: new RegExp(`^(translate\\.${YA}|${YA}/translate)`), bg: "linear-gradient(115deg,#FF3B30 50%,#232323 50%)", bgc: "#FF3B30",
    fg: "#ffffff", logo: "icons/translate.png", logoH: 42 },
  { rp: new RegExp(`^mail\\.${YA}`), bg: "linear-gradient(160deg,#FFE9A8,#FFD36B)", bgc: "#FFE08A", fg: "#3D2A00",
    logo: "icons/mail.png", logoH: 38 },
  { rp: new RegExp(`^(disk\\.${YA}|disk\\.360\\.yandex)`), bg: "#89A7FF", fg: "#ffffff", logo: "icons/disk.png", logoH: 36 },
  { rp: new RegExp(`^(taxi\\.${YA}|go\\.${YA})`), bg: "#000000", fg: "#ffffff", logo: "icons/taxi.png", logoH: 38 },
  { re: /(^|\.)auto\.ru$/, bg: "#FF1700", fg: "#ffffff", logo: "icons/autoru.png", logoH: 30 },
  { rp: new RegExp(`^music\\.${YA}`), bg: "#000000", fg: "#ffffff", logo: "icons/music.png", logoH: 44 },
  { rp: new RegExp(`^eda\\.${YA}`), bg: "#FFE100", fg: "#000000", logo: "icons/eda.png", logoH: 42 },
  { rp: new RegExp(`^${YA}/?$`), bg: "#F8604A", fg: "#ffffff", logo: "icons/ya.png", logoH: 40 },
];
function brandFor(url) {
  let host = "", path = "";
  try { const u = new URL(normUrl(url)); host = u.hostname.replace(/^www\./, ""); path = u.pathname; } catch { return null; }
  const hp = host + path;
  return BRANDS.find(b => b.re ? b.re.test(host) : b.rp.test(hp)) || null;
}

/* =========================================================
   НАСТРОЙКИ ПО УМОЛЧАНИЮ
========================================================= */

const L = (title, url, extra = {}) => ({ type: "link", id: uid(), title, url, ...extra });

function defaultItems() {
  return [
    L("ВКонтакте", "https://vk.com/", { label: "hide", bg: "#2562a7", logoScale: 95 }),
    L("YouTube", "https://www.youtube.com/", { label: "hide", bg: "#c52020", logoScale: 110 }),
    { type: "folder", id: uid(), title: "Магазины", items: [
      L("М.Видео", "https://www.mvideo.ru/", { logoMode: "custom", logoData: "icons/logo-mvideo.png", logoScale: 115 }),
      L("Избранное — OZON", "https://www.ozon.ru/my/favorites", { label: "hide" }),
      L("Wildberries", "https://www.wildberries.ru/", { logoMode: "custom", logoData: "icons/logo-wildberries.png", label: "hide", logoScale: 120 }),
      L("Я. Маркет", "https://market.yandex.ru/", { logoMode: "custom", logoData: "icons/logo-ymarket.png", label: "hide", bg: "#ff4112", logoScale: 135 }),
      L("Megamarket", "https://megamarket.ru/", { logoMode: "custom", logoData: "icons/logo-megamarket.png", bg: "#f5f5f5" }),
      L("AliExpress", "https://aliexpress.ru/", { logoMode: "custom", logoData: "icons/logo-aliexpress.png", logoScale: 120 }),
      L("lamoda", "https://www.lamoda.ru/", { logoMode: "custom", logoData: "icons/logo-lamoda.png", logoScale: 115 }),
      L("DNS", "https://www.dns-shop.ru/", { logoMode: "custom", logoData: "icons/logo-dns.png", bg: "#ea7e23", logoScale: 105 }),
    ]},
    { type: "folder", id: uid(), title: "Яндекс", items: [
      L("Картинки", "https://yandex.ru/images/"),
      L("Карты", "https://yandex.ru/maps/"),
      L("Погода", "https://yandex.ru/pogoda/"),
      L("Переводчик", "https://translate.yandex.ru/"),
      L("Почта", "https://mail.yandex.ru/"),
      L("Диск", "https://disk.yandex.ru/"),
      L("Такси", "https://taxi.yandex.ru/"),
      L("Авто.ру", "https://auto.ru/"),
      L("Яндекс", "https://ya.ru/"),
      L("Музыка", "https://music.yandex.ru/"),
      L("Еда", "https://eda.yandex.ru/"),
      L("Маркет", "https://market.yandex.ru/"),
    ]},
  ];
}

const DEFAULTS = {
  clock: { show: true, font: "Roboto", weight: 200, size: 88, height: 100, color: "#ffffff", spacing: -2,
           seconds: false, shadowColor: "#000000", shadowOpacity: 0.5, shadowX: 4, shadowY: 5, shadowBlur: 4 },
  date:  { show: true, font: "Roboto", weight: 300, size: 20, color: "#ffffff", opacity: 0.85,
           shadowColor: "#000000", shadowOpacity: 0.6, shadowX: 3, shadowY: 2, shadowBlur: 2,
           position: "below", gap: -9, format: "long" },
  layout: { anchor: "flow", align: "center", top: 200, offsetX: 0, offsetY: -79 },
  backing: { enabled: false, color: "#000000", opacity: 0.2, blur: 0, radius: 24, padX: 40, padY: 14 },
  search: { show: true, width: 1060, height: 48, radius: 30, marginTop: 40, fontSize: 18, font: "Segoe UI", weight: 400,
            bg: "#f5f5f5", bgOpacity: 1, color: "#000000", blur: 0, shadow: true, engine: "google",
            buttons: null },
  tiles:  { width: 230, height: 145, gap: 10, radius: 14, marginTop: 50, align: "center",
            labelSize: 14, perRow: 4, folderOpacity: 0.15, folderCols: 4 },
  wallpaper: { custom: false, dim: 7, blur: 0 },
  anim: { type: "zoom", duration: 420, stagger: true, suggest: 160 },
  items: null,
};

const LS_KEY = "tablo.settings.v2";
let S;
// кнопки справа в строке поиска; {q} в адресе заменяется на запрос
function defaultButtons() {
  return [
    { id: "search", builtin: true, on: true, name: "Поиск", hint: "Найти", icon: "search" },
    { id: "claude", on: true, name: "Claude", hint: "Спросить у Claude", url: "https://claude.ai/new?q={q}", icon: "icons/btn-claude.png" },
    { id: "chatgpt", on: true, name: "ChatGPT", hint: "Спросить ChatGPT", url: "https://chatgpt.com/?prompt={q}", icon: "icons/btn-chatgpt.png" },
    { id: "youtube", on: true, name: "YouTube", hint: "Поиск на YouTube", url: "https://www.youtube.com/results?search_query={q}", icon: "icons/btn-ytsearch.png" },
  ];
}

function loadSettings() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(LS_KEY) || "null"); } catch {}
  S = deepMerge(clone(DEFAULTS), saved || {});
  if (!Array.isArray(S.items)) S.items = defaultItems();
  if (!Array.isArray(S.search.buttons)) S.search.buttons = defaultButtons();
  // старые сохранённые названия шрифтов переводим на встроенные Tablo Sans
  for (const key of ["clock.font", "date.font", "search.font"]) {
    const v = getPath(S, key);
    if (typeof v === "string" && v.startsWith("Yandex Sans ")) setPath(S, key, v.replace(/^Yandex Sans /, "Tablo Sans "));
  }
}
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(S)); }
    catch (e) { alert("Не удалось сохранить настройки: " + e.message); }
  }, 150);
}

/* =========================================================
   ШРИФТЫ
========================================================= */

const FONTS = [
  { name: "Segoe UI" }, { name: "Arial" }, { name: "Verdana" }, { name: "Tahoma" },
  { name: "Trebuchet MS" }, { name: "Georgia" }, { name: "Times New Roman" },
  { name: "Consolas" }, { name: "Courier New" }, { name: "Bahnschrift" }, { name: "Impact" },
  { name: "Inter", g: "wght@100..900" }, { name: "Roboto", g: "wght@100..900" },
  { name: "Roboto Thin", family: "Roboto", w: 100, g: "wght@100..900" },
  { name: "Roboto Light", family: "Roboto", w: 300, g: "wght@100..900" },
  { name: "Roboto Bold", family: "Roboto", w: 700, g: "wght@100..900" },
  { name: "Montserrat", g: "wght@100..900" }, { name: "Rubik", g: "wght@300..900" },
  { name: "Oswald", g: "wght@200..700" }, { name: "Comfortaa", g: "wght@300..700" },
  { name: "Unbounded", g: "wght@200..900" }, { name: "Playfair Display", g: "wght@400..900" },
  { name: "JetBrains Mono", g: "wght@100..800" }, { name: "Orbitron", g: "wght@400..900" },
  { name: "Lobster", g: "" }, { name: "Russo One", g: "" }, { name: "Press Start 2P", g: "" },
  // Tablo Sans — встроенные шрифты из папки fonts, все начертания Text и Display
  ...[["Text", "Thin", 100], ["Text", "Light", 300], ["Text", "Regular", 400], ["Text", "Regular Italic", 400],
    ["Text", "Medium", 500], ["Text", "Bold", 700], ["Display", "Thin", 100], ["Display", "Light", 300],
    ["Display", "Regular", 400], ["Display", "Regular Italic", 400], ["Display", "Bold", 700],
  ].map(([kind, style, w]) => ({
    name: `Tablo Sans ${kind} ${style}`, w, bundled: true,
  })),
  // вариативный (толщина 100–900): берётся из системы, а если не установлен — из локальной папки fonts
  { name: "Special Sans", local: "SpecialSansVariable", file: "fonts/SpecialSansVariable.ttf" },
];
const loadedFonts = new Set();
const missingFonts = new Set(); // выбраны, но в системе не установлены
function updateFontHints() {
  document.querySelectorAll(".font-hint").forEach(h => {
    h.style.display = missingFonts.has(getPath(S, h.dataset.path)) ? "" : "none";
  });
}
function ensureFont(name) {
  const f = FONTS.find(x => x.name === name);
  if (f && f.bundled && !loadedFonts.has(name)) {
    loadedFonts.add(name);
    // @font-face объявлен в fonts/fonts.css — просим браузер загрузить начертание
    document.fonts.load(`20px "${f.family || f.name}"`, "0").catch(() => {});
  }
  if (f && f.local && !loadedFonts.has(name)) {
    loadedFonts.add(name);
    // отдельное семейство на каждое начертание: так работает и курсив
    const face = new FontFace(name, `local("${name}"), local("${f.local}")` + (f.file ? `, url("${f.file}")` : ""), { weight: "100 900" });
    document.fonts.add(face);
    face.load().catch(() => { missingFonts.add(name); updateFontHints(); });
  }
  if (!f || f.g === undefined) return;
  name = f.family || f.name;
  if (loadedFonts.has(name)) return;
  loadedFonts.add(name);
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(name).replace(/%20/g, "+") +
           (f.g ? ":" + f.g : "") + "&display=swap";
  document.head.appendChild(l);
}
const fontInfo = n => FONTS.find(f => f.name === n) || { name: n };
const fontStack = n => `"${fontInfo(n).family || n}","Segoe UI",Arial,sans-serif`;
// у начертаний вроде «Roboto Thin» толщина задана самим шрифтом
const fontWeight = (n, w) => fontInfo(n).w || w;

/* =========================================================
   ПРИМЕНЕНИЕ НАСТРОЕК
========================================================= */

const shadowCss = o => o.shadowOpacity > 0
  ? `${o.shadowX}px ${o.shadowY}px ${o.shadowBlur}px ${hexToRgba(o.shadowColor, o.shadowOpacity)}`
  : "none";

// Пропорции цифр шрифта в долях кегля: высота, толщина горизонтального штриха, базовая линия
const digitCache = new Map();
function digitMetrics(font, weight) {
  const key = weight + "|" + font;
  if (digitCache.has(key)) return digitCache.get(key);
  const px = 200, W = 400, H = 400, base = 300;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d", { willReadFrequently: true });
  g.font = `${weight} ${px}px ${font}`;
  const m = g.measureText("0");
  // середина нуля по горизонтали попадает ровно на просматриваемый столбец
  g.fillText("0", W / 2 - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, base);
  const col = g.getImageData(W / 2, 0, 1, H).data;
  let y = 0, stroke = 0;
  while (y < H && !col[y * 4 + 3]) y++;
  for (; y < H && col[y * 4 + 3]; y++) stroke += col[y * 4 + 3] / 255;
  const res = {
    height: (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / px,
    stroke: stroke / px,
    shift: (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 / px,
  };
  digitCache.set(key, res);
  return res;
}

// Сжатие часов по вертикали. Простой scaleY утоньшает горизонтальные штрихи,
// поэтому их толщина возвращается копиями текста, сдвинутыми вверх и вниз.
function applyClockHeight() {
  const c = S.clock, time = $("#time"), text = $("#timeText");
  const h = Math.min(1, Math.max(0.5, c.height / 100));
  if (h === 1) {
    Object.assign(text.style, { transform: "", transformOrigin: "", margin: "", textShadow: "" });
    time.style.filter = "";
    return;
  }
  const m = digitMetrics(fontStack(c.font), fontWeight(c.font, c.weight));
  // у жирных начертаний штрих ограничен долей высоты, иначе просветы в 8 и 5 слипнутся
  const stroke = Math.min(m.stroke, Math.max(m.stroke * h, h * m.height * 0.22));
  // масштаб с поправкой на добавленную толщину, чтобы итоговая высота была ровно h
  const k = (h * m.height - stroke) / (m.height - m.stroke);
  const d = Math.max(0, (stroke - m.stroke * k) * c.size / 2 / k);
  const base = 0.55 * c.size + m.shift * c.size;
  // копии идут с шагом не больше полпикселя, чтобы края штрихов не были ступенчатыми
  const n = Math.max(1, Math.ceil(d * k * 2)), copies = [];
  for (let i = 1; i <= n; i++) copies.push(`0 ${d * i / n}px 0 ${c.color}`, `0 ${-d * i / n}px 0 ${c.color}`);
  Object.assign(text.style, {
    transformOrigin: `0 ${base}px`,
    transform: `translateY(${-d * k}px) scaleY(${k})`,
    // убирается только высота самих цифр, отступы над и под ними не меняются
    margin: `${-m.height * c.size * (1 - h)}px 0 0`,
    textShadow: copies.join(","),
  });
  // настоящая тень — фильтром снаружи, чтобы она не сжималась вместе с текстом
  time.style.textShadow = "none";
  time.style.filter = c.shadowOpacity > 0
    ? `drop-shadow(${c.shadowX}px ${c.shadowY}px ${c.shadowBlur / 2}px ${hexToRgba(c.shadowColor, c.shadowOpacity)})`
    : "";
}
// веб-шрифт догрузился — пропорции нужно измерить заново
document.fonts.addEventListener("loadingdone", () => { digitCache.clear(); applyClockHeight(); });

function applySettings() {
  const root = document.documentElement.style;
  const { clock: c, date: d, layout: lay, backing: bk, search: s, tiles: t, wallpaper: w } = S;

  // обои
  const dim = w.dim;
  $("#dim").style.background = dim >= 0 ? `rgba(0,0,0,${dim / 100})` : `rgba(255,255,255,${-dim / 100})`;
  const bg = $("#bg");
  bg.style.filter = w.blur ? `blur(${w.blur}px)` : "none";
  bg.style.inset = w.blur ? `-${w.blur * 2}px` : "0";

  // часы
  ensureFont(c.font); ensureFont(d.font); ensureFont(s.font);
  const time = $("#time"), date = $("#date"), cw = $("#clockwrap");
  Object.assign(time.style, {
    display: c.show ? "" : "none",
    fontFamily: fontStack(c.font), fontWeight: fontWeight(c.font, c.weight), fontSize: c.size + "px",
    color: c.color, letterSpacing: c.spacing + "px", textShadow: shadowCss(c),
  });
  applyClockHeight();
  Object.assign(date.style, {
    display: d.show ? "" : "none",
    fontFamily: fontStack(d.font), fontWeight: fontWeight(d.font, d.weight), fontSize: d.size + "px",
    color: d.color, opacity: d.opacity, textShadow: shadowCss(d),
    margin: "0",
  });
  cw.classList.toggle("date-above", d.position === "above");
  cw.classList.toggle("date-right", d.position === "right");
  if (d.position === "below") date.style.marginTop = d.gap + "px";
  if (d.position === "above") date.style.marginBottom = d.gap + "px";
  if (d.position === "right") date.style.marginLeft = (d.gap + 10) + "px";
  cw.style.display = (c.show || d.show) ? "" : "none";

  // подложка
  Object.assign(cw.style, bk.enabled ? {
    background: hexToRgba(bk.color, bk.opacity),
    backdropFilter: bk.blur ? `blur(${bk.blur}px)` : "none",
    webkitBackdropFilter: bk.blur ? `blur(${bk.blur}px)` : "none",
    borderRadius: bk.radius + "px",
    padding: `${bk.padY}px ${bk.padX}px`,
  } : { background: "none", backdropFilter: "none", webkitBackdropFilter: "none", padding: "0", borderRadius: "0" });

  const alignMap = { left: "flex-start", center: "center", right: "flex-end" };
  cw.style.alignItems = d.position === "right" ? "baseline" : alignMap[lay.align];
  cw.classList.toggle("fixed", lay.anchor !== "flow");
  cw.style.top = cw.style.bottom = cw.style.left = cw.style.right = "";
  cw.style.transform = "";
  if (lay.anchor === "flow") {
    cw.style.alignSelf = alignMap[lay.align];
    cw.style.marginTop = lay.top + "px";
    cw.style.position = "relative";
    cw.style.left = lay.offsetX + "px";
    cw.style.top = lay.offsetY + "px";
  } else {
    cw.style.position = "fixed";
    cw.style.marginTop = "0";
    cw.style.alignSelf = "";
    const m = 40;
    const tr = [];
    if (lay.anchor.includes("top")) cw.style.top = m + "px";
    if (lay.anchor.includes("bottom")) cw.style.bottom = m + "px";
    if (lay.anchor.includes("left")) cw.style.left = m + "px";
    if (lay.anchor.includes("right")) cw.style.right = m + "px";
    if (lay.anchor === "center") { cw.style.top = "50%"; cw.style.left = "50%"; tr.push("translate(-50%,-50%)"); }
    tr.push(`translate(${lay.offsetX}px,${lay.offsetY}px)`);
    cw.style.transform = tr.join(" ");
  }

  // поиск
  const sc = $("#searchContainer"), sb = $("#search");
  sc.style.display = s.show ? "" : "none";
  sc.style.width = s.width + "px";
  sc.style.marginTop = (lay.anchor === "flow" ? s.marginTop : lay.top) + "px";
  Object.assign(sb.style, {
    height: s.height + "px", borderRadius: s.radius + "px", fontSize: s.fontSize + "px",
    fontFamily: fontStack(s.font), fontWeight: fontWeight(s.font, s.weight),
    background: hexToRgba(s.bg, s.bgOpacity), color: s.color,
    backdropFilter: s.blur ? `blur(${s.blur}px)` : "none",
    webkitBackdropFilter: s.blur ? `blur(${s.blur}px)` : "none",
  });
  sb.classList.toggle("shadow", !!s.shadow);
  sb.style.boxShadow = s.shadow ? "0 4px 18px rgba(0,0,0,.18)" : "none";
  placeholderStyle.textContent = `.search-box::placeholder{color:${hexToRgba(s.color, .5)}}`;
  renderSearchButtons();

  // плитки
  root.setProperty("--tile-w", t.width + "px");
  root.setProperty("--tile-h", t.height + "px");
  root.setProperty("--tile-gap", t.gap + "px");
  root.setProperty("--tile-r", t.radius + "px");
  root.setProperty("--label-size", t.labelSize + "px");
  root.setProperty("--fo-cols", t.folderCols);
  const links = $("#links");
  links.style.marginTop = t.marginTop + "px";
  // ширина ряда считается только из плиток, поиск на неё не влияет
  links.style.width = `min(${t.perRow * t.width + (t.perRow - 1) * t.gap}px, calc(100vw - 32px))`;
  links.style.alignSelf = alignMap[t.align];
  links.style.justifyContent = alignMap[t.align];
}
const placeholderStyle = document.head.appendChild(document.createElement("style"));

/* =========================================================
   ОБОИ
========================================================= */

let wallpaperUrl = null;
async function loadWallpaper() {
  let url = "back1.jpg";
  if (S.wallpaper.custom) {
    try {
      const blob = await idb.get("wallpaper");
      if (blob) {
        if (wallpaperUrl) URL.revokeObjectURL(wallpaperUrl);
        wallpaperUrl = URL.createObjectURL(blob);
        url = wallpaperUrl;
      }
    } catch (e) { console.warn(e); }
  }
  $("#bg").style.backgroundImage = `url("${url}")`;
  const pv = $(".wp-preview");
  if (pv) pv.style.backgroundImage = `url("${url}")`;
}

/* =========================================================
   ЧАСЫ
========================================================= */

function updateClock() {
  const now = new Date();
  $("#timeText").textContent = now.toLocaleTimeString("ru-RU", {
    hour: "2-digit", minute: "2-digit", second: S.clock.seconds ? "2-digit" : undefined, hour12: false,
  });
  const fmt = {
    long:  { weekday: "long", day: "numeric", month: "long" },
    full:  { weekday: "long", day: "numeric", month: "long", year: "numeric" },
    short: { day: "numeric", month: "long" },
    num:   { day: "2-digit", month: "2-digit", year: "numeric" },
  }[S.date.format] || {};
  $("#date").textContent = now.toLocaleDateString("ru-RU", fmt);
}

/* =========================================================
   ПЛИТКИ
========================================================= */

function linkView(item) {
  const b = brandFor(item.url) || {};
  const bg = item.bg || b.bg || "#ffffff";
  const bgc = item.bg || b.bgc || (bg.startsWith("#") ? bg : "#ffffff");
  const fg = item.fg || b.fg || (isLight(bgc) ? "#222222" : "#ffffff");
  const label = item.label === "show" ? true : item.label === "hide" ? false : b.label !== false;
  return { b, bg, bgc, fg, label };
}

// масштаб логотипа в %, 100 — стандартный; старое logoH своей картинки (база 50) пересчитывается
function logoScale(item) {
  if (item.logoScale) return item.logoScale;
  if (item.logoMode === "custom" && item.logoH) return Math.round(item.logoH * 2);
  return 100;
}

function faceEl(item, mini = false) {
  const { b, bg, fg, label } = linkView(item);
  const face = el("div", "face");
  face.style.background = bg;
  face.style.color = fg;
  const main = el("div", "face-main");
  face.appendChild(main);
  const showLabel = !mini && label;
  face.classList.toggle("has-label", showLabel);

  const mode = item.logoMode || "auto";
  const k = logoScale(item) / 100;
  const logoImg = (src, h) => {
    const img = el("img", "logo");
    img.src = src;
    img.style.height = h * k + "cqh";
    img.style.maxWidth = 80 * k + "%";
    main.appendChild(img);
  };
  if (mode === "custom" && item.logoData) {
    logoImg(item.logoData, 50);
  } else if (mode === "auto" && b.logo) {
    logoImg(b.logo, b.logoH);
  } else if (mode === "auto" && b.word) {
    const w = el("span", "word");
    w.style.fontFamily = b.wf;
    w.style.fontWeight = b.ww;
    w.style.fontSize = b.ws * k + "cqh";
    if (b.ls) w.style.letterSpacing = b.ls;
    if (b.wi) w.style.fontStyle = "italic";
    for (const [txt, col] of b.word) {
      const p = el("span", null, txt);
      if (col) p.style.color = col;
      w.appendChild(p);
    }
    main.appendChild(w);
  } else {
    const ic = mode === "letter" ? letterEl(item) : favEl(item);
    ic.style.width = ic.style.height = 42 * k + "cqh";
    ic.style.fontSize = 22 * k + "cqh";
    main.appendChild(ic);
  }

  if (showLabel) {
    const lb = el("div", "face-label");
    lb.appendChild(el("span", null, item.title || hostOf(item.url)));
    face.appendChild(lb);
  }
  return face;
}

function letterEl(item) {
  const d = el("div", "letter", ((item.title || hostOf(item.url) || "?").trim()[0] || "?").toUpperCase());
  let hsh = 0;
  for (const ch of hostOf(item.url) || item.title || "") hsh = (hsh * 31 + ch.charCodeAt(0)) | 0;
  d.style.background = `hsl(${Math.abs(hsh) % 360},55%,50%)`;
  return d;
}

function favEl(item) {
  const host = hostOf(item.url);
  const url = normUrl(item.url);
  const srcs = [
    item.iconUrl,
    `https://favicon.yandex.net/favicon/v2/${encodeURIComponent(url)}?size=120&stub=1`,
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`,
  ].filter(Boolean);
  const img = el("img", "fav");
  img.alt = "";
  let i = 0;
  const next = () => {
    if (i >= srcs.length) {
      const l = letterEl(item);
      l.style.cssText += ";" + img.style.cssText;
      img.replaceWith(l);
      return;
    }
    img.src = srcs[i++];
  };
  img.onerror = next;
  img.onload = () => { if (img.naturalWidth <= 2) next(); };
  next();
  return img;
}

function linkTile(item) {
  const a = el("a", "tile link");
  a.href = normUrl(item.url);
  a.dataset.id = item.id;
  a.title = item.title + "\n" + item.url;
  a.appendChild(faceEl(item));
  a.addEventListener("contextmenu", e => {
    e.preventDefault();
    showPopover(e, [
      ["Открыть в новой вкладке", () => window.open(a.href, "_blank", "noopener")],
      ["Изменить", () => openLinkDialog(item.id)],
    ]);
  });
  bindDrag(a, item.id);
  return a;
}

function folderTile(f) {
  const d = el("div", "tile folder");
  d.dataset.id = f.id;
  d.title = f.title || "Папка";
  d.tabIndex = 0;
  d.style.background = `rgba(255,255,255,${S.tiles.folderOpacity})`;
  const g = el("div", "folder-grid");
  f.items.slice(0, 4).forEach(it => {
    const m = el("div", "mini");
    m.appendChild(faceEl(it, true));
    g.appendChild(m);
  });
  d.appendChild(g);
  d.addEventListener("click", () => openFolder(f.id));
  d.addEventListener("keydown", e => { if (e.key === "Enter") openFolder(f.id); });
  d.addEventListener("contextmenu", e => { e.preventDefault(); showFolderMenu(f.id, e); });
  bindDrag(d, f.id);
  return d;
}

function renderMain() {
  const box = $("#links");
  box.innerHTML = "";
  for (const it of S.items) box.appendChild(it.type === "folder" ? folderTile(it) : linkTile(it));
  if (openFolderId) {
    const t = box.querySelector(`[data-id="${openFolderId}"]`);
    if (t) t.style.opacity = "0";
  }
  renderBookmarkList();
}

function rerender() { renderMain(); if (openFolderId) renderFolderGrid(); save(); }

/* =========================================================
   МОДЕЛЬ ЗАКЛАДОК
========================================================= */

function locate(id) {
  for (let i = 0; i < S.items.length; i++) {
    const it = S.items[i];
    if (it.id === id) return { item: it, list: S.items, index: i, folder: null };
    if (it.type === "folder") {
      const j = it.items.findIndex(x => x.id === id);
      if (j >= 0) return { item: it.items[j], list: it.items, index: j, folder: it };
    }
  }
  return null;
}
const folders = () => S.items.filter(x => x.type === "folder");

/* =========================================================
   DRAG & DROP
========================================================= */

let drag = null;

function bindDrag(node, id) {
  node.draggable = true;
  node.addEventListener("dragstart", e => {
    drag = { id };
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/x-tablo", id);
    requestAnimationFrame(() => node.classList.add("dragging"));
  });
  node.addEventListener("dragend", () => {
    drag = null;
    node.classList.remove("dragging");
    clearMarks();
  });
}

function clearMarks() {
  document.querySelectorAll(".drop-before,.drop-after,.drop-into")
    .forEach(n => n.classList.remove("drop-before", "drop-after", "drop-into"));
}

function dropTarget(e, container) {
  const tiles = [...container.querySelectorAll(":scope > .tile[data-id]")];
  if (!tiles.length) return null;
  let t = e.target.closest && e.target.closest(".tile[data-id]");
  if (!t || t.parentElement !== container) {
    let best = null, bd = Infinity;
    for (const n of tiles) {
      const r = n.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      const dd = dx * dx + dy * dy * 4;
      if (dd < bd) { bd = dd; best = n; }
    }
    t = best;
  }
  if (!t || t.dataset.id === drag.id) return null;
  const r = t.getBoundingClientRect();
  const rx = (e.clientX - r.left) / r.width;
  const draggedIsLink = locate(drag.id)?.item.type === "link";
  if (t.classList.contains("folder") && draggedIsLink && rx > 0.25 && rx < 0.75) return { node: t, into: t.dataset.id };
  return { node: t, id: t.dataset.id, after: rx >= 0.5 };
}

function bindDropZone(container, getList) {
  container.addEventListener("dragover", e => {
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    clearMarks();
    const t = dropTarget(e, container);
    if (!t) return;
    t.node.classList.add(t.into ? "drop-into" : t.after ? "drop-after" : "drop-before");
  });
  container.addEventListener("drop", e => {
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    const t = dropTarget(e, container);
    clearMarks();
    if (t) moveItem(drag.id, getList(), t);
    else if (getList() !== locate(drag.id)?.list) moveItem(drag.id, getList(), null);
  });
}

function moveItem(id, destList, target) {
  const src = locate(id);
  if (!src) return;
  if (target && target.into) {
    const f = locate(target.into).item;
    if (src.item.type !== "link" || f === src.folder) return;
    src.list.splice(src.index, 1);
    f.items.push(src.item);
  } else {
    if (src.item.type === "folder" && destList !== S.items) return;
    src.list.splice(src.index, 1);
    let idx = destList.length;
    if (target) {
      idx = destList.findIndex(x => x.id === target.id);
      if (idx < 0) idx = destList.length; else if (target.after) idx++;
    }
    destList.splice(idx, 0, src.item);
  }
  rerender();
}

/* =========================================================
   ПАПКА (оверлей с анимацией)
========================================================= */

const fo = $("#folderOverlay");
const foPanel = $(".fo-panel", fo);
const foGrid = $(".fo-grid", fo);
const foTitle = $(".fo-title", fo);
let openFolderId = null;
let foAnimating = false;

// onfinish не приходит в фоновой вкладке — подстраховываемся таймером
function onDone(anim, ms, fn) {
  let done = false;
  const run = () => { if (!done) { done = true; fn(); } };
  anim.onfinish = anim.oncancel = run;
  setTimeout(run, ms);
}

function renderFolderGrid() {
  const f = locate(openFolderId)?.item;
  if (!f) { closeFolder(true); return; }
  foGrid.innerHTML = "";
  f.items.forEach(it => foGrid.appendChild(linkTile(it)));
  const cols = Math.max(1, Math.min(S.tiles.folderCols, f.items.length));
  foGrid.style.setProperty("--fo-cols", cols);
}

/* ---------- анимация папки ---------- */

const FOLDER_ANIMS = [
  ["zoom", "Из плитки (как в Яндексе)"],
  ["pop", "Пружина из центра"],
  ["fade", "Растворение"],
  ["slide", "Выезд снизу"],
  ["drop", "Падение сверху"],
  ["flip", "3D-поворот"],
  ["blur", "Из размытия"],
  ["none", "Без анимации"],
];

function tileTransform(tr, pr) {
  return `translate(${tr.left - pr.left}px,${tr.top - pr.top}px) scale(${tr.width / pr.width},${tr.height / pr.height})`;
}

// кадры «спрятано → видно»; при закрытии проигрываются в обратную сторону
function panelFrames(type, tr, pr) {
  const r0 = S.tiles.radius + "px";
  switch (type) {
    case "zoom":
      if (!tr) return panelFrames("pop");
      return [
        { transformOrigin: "0 0", borderRadius: r0, transform: tileTransform(tr, pr), opacity: 0 },
        { transformOrigin: "0 0", opacity: 1, offset: 0.25 },
        { transformOrigin: "0 0", borderRadius: "26px", transform: "none", opacity: 1 },
      ];
    case "pop":
      return [
        { transform: "scale(.4)", opacity: 0 },
        { transform: "scale(1.04)", opacity: 1, offset: 0.65 },
        { transform: "scale(.99)", offset: 0.85 },
        { transform: "none", opacity: 1 },
      ];
    case "fade":
      return [{ transform: "scale(.97)", opacity: 0 }, { transform: "none", opacity: 1 }];
    case "slide":
      return [{ transform: "translateY(90px)", opacity: 0 }, { transform: "none", opacity: 1 }];
    case "drop":
      return [
        { transform: "translateY(-120px)", opacity: 0 },
        { transform: "translateY(8px)", opacity: 1, offset: 0.7 },
        { transform: "none", opacity: 1 },
      ];
    case "flip":
      return [
        { transformOrigin: "50% 0", transform: "perspective(1400px) rotateX(-75deg)", opacity: 0 },
        { transformOrigin: "50% 0", transform: "perspective(1400px) rotateX(0deg)", opacity: 1 },
      ];
    case "blur":
      return [
        { transform: "scale(1.08)", filter: "blur(24px)", opacity: 0 },
        { transform: "none", filter: "blur(0)", opacity: 1 },
      ];
  }
  return null;
}

const OPEN_EASE = { zoom: "cubic-bezier(.2,.9,.25,1.03)", pop: "cubic-bezier(.3,.7,.4,1)", drop: "cubic-bezier(.3,.7,.4,1)" };

function openFolder(id) {
  if (foAnimating || openFolderId) return;
  const f = locate(id)?.item;
  if (!f) return;
  openFolderId = id;
  foTitle.value = f.title || "";
  renderFolderGrid();
  fo.classList.add("open");

  const A = S.anim;
  const dur = A.duration;
  const tile = $(`#links [data-id="${id}"]`);
  if (tile) tile.style.opacity = "0";
  if (A.type === "none" || dur <= 0) return;

  const pr = foPanel.getBoundingClientRect();
  const tr = tile ? tile.getBoundingClientRect() : null;
  $(".fo-backdrop", fo).animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur * 0.8, easing: "ease-out" });
  const frames = panelFrames(A.type, tr, pr);
  foAnimating = true;
  const a = foPanel.animate(frames, { duration: dur, easing: OPEN_EASE[A.type] || "cubic-bezier(.2,.8,.3,1)" });
  onDone(a, dur + 80, () => { foAnimating = false; });

  if (A.stagger) {
    $(".fo-head", fo).animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur * 0.7, delay: dur * 0.3, fill: "backwards" });
    [...foGrid.children].forEach((c, i) => {
      c.animate([
        { opacity: 0, transform: "translateY(14px) scale(.9)" },
        { opacity: 1, transform: "none" },
      ], { duration: dur * 0.8, delay: dur * 0.3 + i * dur * 0.06, easing: "cubic-bezier(.2,.9,.3,1.2)", fill: "backwards" });
    });
  }
}

function closeFolder(instant = false) {
  if (!openFolderId || foAnimating) return;
  const id = openFolderId;
  const tile = $(`#links [data-id="${id}"]`);
  const A = S.anim;
  const dur = Math.round(A.duration * 0.85);
  const finish = () => {
    fo.getAnimations({ subtree: true }).forEach(x => x.cancel());
    fo.classList.remove("open");
    openFolderId = null;
    foAnimating = false;
    if (tile) tile.style.opacity = "";
  };
  if (instant || A.type === "none" || dur <= 0) { finish(); return; }

  foAnimating = true;
  const pr = foPanel.getBoundingClientRect();
  const tr = tile ? tile.getBoundingClientRect() : null;
  const frames = panelFrames(A.type, tr, pr).slice().reverse()
    .map(k => ("offset" in k ? { ...k, offset: 1 - k.offset } : k));
  // содержимое остаётся видимым и уменьшается вместе с папкой
  $(".fo-backdrop", fo).animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur, easing: "ease-in", fill: "forwards" });
  const a = foPanel.animate(frames, { duration: dur, easing: "cubic-bezier(.4,0,.25,1)", fill: "forwards" });
  // плитка папки проявляется, пока панель в неё «садится»
  if (tile) {
    tile.style.opacity = "";
    tile.animate([{ opacity: 0 }, { opacity: 0, offset: A.type === "zoom" ? 0.55 : 0.3 }, { opacity: 1 }],
      { duration: dur, easing: "ease-out" });
  }
  onDone(a, dur + 80, finish);
}

$(".fo-backdrop", fo).addEventListener("click", () => closeFolder());
$(".fo-close", fo).addEventListener("click", () => closeFolder());
$(".fo-menu-btn", fo).addEventListener("click", e => showFolderMenu(openFolderId, e.currentTarget));
foTitle.addEventListener("input", () => {
  const f = locate(openFolderId)?.item;
  if (f) { f.title = foTitle.value; save(); renderBookmarkList(); }
});
foTitle.addEventListener("keydown", e => { if (e.key === "Enter") foTitle.blur(); });

// перетаскивание внутри папки и наружу
bindDropZone(foGrid, () => locate(openFolderId).item.items);
fo.addEventListener("dragover", e => {
  if (!drag || foPanel.contains(e.target)) return;
  e.preventDefault();
  clearMarks();
});
fo.addEventListener("drop", e => {
  if (!drag || foPanel.contains(e.target)) return;
  e.preventDefault();
  moveItem(drag.id, S.items, null);
});
bindDropZone($("#links"), () => S.items);

function showFolderMenu(id, anchor) {
  const f = locate(id)?.item;
  if (!f) return;
  showPopover(anchor, [
    ["Открыть", () => openFolder(id), !!openFolderId],
    ["Переименовать / настроить", () => openFolderDialog(id)],
    ["Расформировать папку", () => ungroupFolder(id)],
    ["Удалить папку", () => deleteFolder(id), false, "danger"],
  ].filter(x => !x[2]));
}

function ungroupFolder(id) {
  const loc = locate(id);
  if (!loc) return;
  S.items.splice(loc.index, 1, ...loc.item.items);
  if (openFolderId === id) closeFolder(true);
  rerender();
}
function deleteFolder(id) {
  const loc = locate(id);
  if (!loc) return;
  if (loc.item.items.length && !confirm(`Удалить папку «${loc.item.title || "Без названия"}» вместе со всеми закладками (${loc.item.items.length})?`)) return;
  S.items.splice(loc.index, 1);
  if (openFolderId === id) closeFolder(true);
  rerender();
}

/* =========================================================
   ПОПОВЕР
========================================================= */

const pop = $("#popover");
function showPopover(anchor, items) {
  pop.innerHTML = "";
  for (const [label, fn, , cls] of items) {
    const b = el("button", cls || "", label);
    b.addEventListener("click", e => { e.stopPropagation(); hidePopover(); fn(); });
    pop.appendChild(b);
  }
  pop.classList.add("open");
  let x, y;
  if (anchor instanceof Event) { x = anchor.clientX; y = anchor.clientY; }
  else { const r = anchor.getBoundingClientRect(); x = r.left; y = r.bottom + 6; }
  const pr = pop.getBoundingClientRect();
  x = Math.min(x, innerWidth - pr.width - 8);
  if (y + pr.height > innerHeight - 8) y = Math.max(8, y - pr.height - 40);
  pop.style.left = x + "px";
  pop.style.top = y + "px";
}
function hidePopover() { pop.classList.remove("open"); }
document.addEventListener("mousedown", e => { if (!pop.contains(e.target)) hidePopover(); });

/* =========================================================
   ДИАЛОГИ: сайт / папка
========================================================= */

const dlg = $("#dialog");
const dlgBox = $(".dlg-box", dlg);
function openDialog(build) {
  dlgBox.innerHTML = "";
  build(dlgBox);
  dlg.classList.add("open");
  const first = dlgBox.querySelector("input[type=text]");
  if (first) setTimeout(() => first.focus(), 50);
}
function closeDialog() { dlg.classList.remove("open"); dlgBox.innerHTML = ""; }
$(".dlg-backdrop", dlg).addEventListener("click", closeDialog);

function row(label, ...ctls) {
  const r = el("div", "st-row");
  r.appendChild(el("label", null, label));
  const c = el("div", "ctl");
  ctls.forEach(x => c.appendChild(x));
  r.appendChild(c);
  return r;
}
function textInput(v, ph) {
  const i = el("input"); i.type = "text"; i.value = v || ""; i.placeholder = ph || ""; return i;
}
function selectInput(opts, v) {
  const s = el("select");
  for (const [val, lab] of opts) {
    const o = el("option", null, lab); o.value = val; if (val === v) o.selected = true; s.appendChild(o);
  }
  return s;
}
function colorInput(v) { const i = el("input"); i.type = "color"; i.value = v || "#ffffff"; return i; }
function switchInput(v) {
  const l = el("label", "switch");
  const i = el("input"); i.type = "checkbox"; i.checked = !!v;
  l.appendChild(i); l.appendChild(el("span"));
  l.input = i;
  return l;
}
function rangeInput(v, min, max, step = 1, unit = "") {
  const wrap = el("div", "ctl");
  const i = el("input"); i.type = "range"; i.min = min; i.max = max; i.step = step; i.value = v;
  const val = el("span", "val", v + unit);
  i.addEventListener("input", () => { val.textContent = i.value + unit; });
  wrap.append(i, val);
  wrap.input = i;
  return wrap;
}

function readImageFile(maxSize) {
  return new Promise(res => {
    const fi = $("#fileInput");
    fi.value = "";
    fi.onchange = () => {
      const f = fi.files[0];
      if (!f) return res(null);
      if (!maxSize) return res(f);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxSize / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        res(c.toDataURL("image/png"));
      };
      img.onerror = () => res(null);
      img.src = URL.createObjectURL(f);
    };
    fi.click();
  });
}

function openLinkDialog(id, folderId) {
  const loc = id ? locate(id) : null;
  const orig = loc ? loc.item : null;
  const it = orig ? clone(orig) : { type: "link", id: uid(), title: "", url: "" };
  const curFolder = loc ? (loc.folder ? loc.folder.id : "") : (folderId || "");

  openDialog(box => {
    box.appendChild(el("h3", null, orig ? "Изменить закладку" : "Новая закладка"));
    const pv = el("div", "dlg-preview");
    box.appendChild(pv);

    const fTitle = textInput(it.title, "Название");
    const fUrl = textInput(it.url, "https://example.com");
    const fFolder = selectInput([["", "— без папки —"], ...folders().map(f => [f.id, f.title || "Без названия"])], curFolder);
    const fLogo = selectInput([["auto", "Авто (бренд / иконка сайта)"], ["favicon", "Иконка сайта"],
      ["letter", "Буква"], ["custom", "Своя картинка"]], it.logoMode || "auto");
    const upBtn = el("button", "btn", "Загрузить…");
    const fIcon = textInput(it.iconUrl, "URL иконки (необязательно)");
    const fLogoH = rangeInput(logoScale(it), 20, 300, 5, "%");
    const autoBg = switchInput(!it.bg), fBg = colorInput(it.bg || linkView(it).bgc);
    const autoFg = switchInput(!it.fg), fFg = colorInput(it.fg || linkView(it).fg);
    const fLabel = selectInput([["auto", "Авто"], ["show", "Показывать"], ["hide", "Скрыть"]], it.label || "auto");

    box.append(
      row("Название", fTitle), row("Адрес", fUrl), row("Папка", fFolder),
      row("Логотип", fLogo, upBtn), row("Размер логотипа", fLogoH), row("Иконка", fIcon),
      row("Фон авто", autoBg, fBg), row("Текст авто", autoFg, fFg), row("Подпись", fLabel),
    );

    const sync = () => {
      it.title = fTitle.value.trim();
      it.url = fUrl.value.trim();
      it.logoMode = fLogo.value;
      it.iconUrl = fIcon.value.trim() || undefined;
      it.logoScale = +fLogoH.input.value === 100 ? undefined : +fLogoH.input.value;
      delete it.logoH;
      it.bg = autoBg.input.checked ? undefined : fBg.value;
      it.fg = autoFg.input.checked ? undefined : fFg.value;
      it.label = fLabel.value === "auto" ? undefined : fLabel.value;
      fBg.disabled = autoBg.input.checked;
      fFg.disabled = autoFg.input.checked;
      if (autoBg.input.checked) fBg.value = linkView(it).bgc;
      if (autoFg.input.checked) fFg.value = linkView(it).fg;
      upBtn.style.display = it.logoMode === "custom" ? "" : "none";
      fIcon.closest(".st-row").style.display = it.logoMode === "favicon" || it.logoMode === "auto" ? "" : "none";
      pv.innerHTML = "";
      const t = el("div", "tile");
      t.appendChild(faceEl(it));
      pv.appendChild(t);
    };
    let urlTimer;
    fUrl.addEventListener("input", () => { clearTimeout(urlTimer); urlTimer = setTimeout(sync, 400); });
    [fTitle, fIcon].forEach(x => x.addEventListener("input", sync));
    [fLogo, fBg, fFg, fLabel, autoBg.input, autoFg.input, fLogoH.input].forEach(x => x.addEventListener("input", sync));
    [fLogo, fLabel].forEach(x => x.addEventListener("change", sync));
    upBtn.addEventListener("click", async () => {
      const data = await readImageFile(512);
      if (data) { it.logoData = data; fLogo.value = "custom"; sync(); }
    });
    sync();

    const foot = el("div", "dlg-footer");
    if (orig) {
      const del = el("button", "btn danger", "Удалить");
      del.onclick = () => {
        const l = locate(orig.id);
        l.list.splice(l.index, 1);
        closeDialog(); rerender();
      };
      foot.appendChild(del);
    }
    foot.appendChild(el("div", "sp"));
    const cancel = el("button", "btn", "Отмена");
    cancel.onclick = closeDialog;
    const ok = el("button", "btn primary", "Сохранить");
    ok.onclick = () => {
      sync();
      if (!it.url) { fUrl.focus(); fUrl.style.borderColor = "#ff6b6b"; return; }
      it.url = normUrl(it.url);
      if (!it.title) it.title = hostOf(it.url);
      if (it.logoMode !== "custom") delete it.logoData;
      const destList = fFolder.value ? locate(fFolder.value).item.items : S.items;
      if (orig) {
        const l = locate(orig.id);
        if (l.list === destList) { l.list[l.index] = it; }
        else { l.list.splice(l.index, 1); destList.push(it); }
      } else {
        destList.push(it);
      }
      closeDialog(); rerender();
    };
    foot.append(cancel, ok);
    box.appendChild(foot);
    box.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.tagName === "INPUT") ok.click(); });
  });
}

function openFolderDialog(id) {
  const f = id ? locate(id).item : null;
  openDialog(box => {
    box.appendChild(el("h3", null, f ? "Папка" : "Новая папка"));
    const fTitle = textInput(f ? f.title : "", "Название папки");
    box.appendChild(row("Название", fTitle));
    const foot = el("div", "dlg-footer");
    if (f) {
      const un = el("button", "btn", "Расформировать");
      un.onclick = () => { closeDialog(); ungroupFolder(f.id); };
      const del = el("button", "btn danger", "Удалить");
      del.onclick = () => { closeDialog(); deleteFolder(f.id); };
      foot.append(del, un);
    }
    foot.appendChild(el("div", "sp"));
    const cancel = el("button", "btn", "Отмена");
    cancel.onclick = closeDialog;
    const ok = el("button", "btn primary", f ? "Сохранить" : "Создать");
    ok.onclick = () => {
      const title = fTitle.value.trim();
      if (f) f.title = title;
      else S.items.push({ type: "folder", id: uid(), title: title || "Папка", items: [] });
      if (f && openFolderId === f.id) foTitle.value = title;
      closeDialog(); rerender();
    };
    foot.append(cancel, ok);
    box.appendChild(foot);
    fTitle.addEventListener("keydown", e => { if (e.key === "Enter") ok.click(); });
  });
}

/* =========================================================
   ПАНЕЛЬ НАСТРОЕК
========================================================= */

const settingsEl = $("#settings");
const gear = $("#gear");
function openSettings() { settingsEl.classList.add("open"); gear.classList.add("active"); }
function closeSettings() { settingsEl.classList.remove("open"); gear.classList.remove("active"); }
gear.addEventListener("click", () => settingsEl.classList.contains("open") ? closeSettings() : openSettings());
$(".st-close", settingsEl).addEventListener("click", closeSettings);
document.addEventListener("mousedown", e => {
  if (!settingsEl.classList.contains("open")) return;
  if (settingsEl.contains(e.target) || gear.contains(e.target) || dlg.contains(e.target) || pop.contains(e.target)) return;
  closeSettings();
});

// привязанные к настройкам контролы
function bind(input, path, parse = v => v) {
  input.addEventListener("input", () => {
    setPath(S, path, parse(input.type === "checkbox" ? input.checked : input.value));
    applySettings(); updateClock(); save();
    if (path.startsWith("tiles.")) renderMain();
  });
}
function cRange(label, path, min, max, step = 1, unit = "") {
  const r = rangeInput(getPath(S, path), min, max, step, unit);
  bind(r.input, path, Number);
  return row(label, ...r.children);
}
function cColor(label, path) {
  const c = colorInput(getPath(S, path)); bind(c, path); return row(label, c);
}
function cSelect(label, path, opts, num = false) {
  const s = selectInput(opts.map(o => Array.isArray(o) ? o : [o, o]), String(getPath(S, path)));
  bind(s, path, num ? Number : v => v);
  return row(label, s);
}
function cSwitch(label, path) {
  const s = switchInput(getPath(S, path)); bind(s.input, path, Boolean); return row(label, s);
}
function cFont(label, path) {
  const hint = el("div", "font-hint", "Шрифт не установлен на этом компьютере. Установите его файлы .ttf и обновите страницу.");
  hint.dataset.path = path;
  hint.style.display = missingFonts.has(getPath(S, path)) ? "" : "none";
  const r = cSelect(label, path, FONTS.map(f => [f.name, f.name + (f.g !== undefined ? "  (Google)" : "")]));
  r.addEventListener("input", updateFontHints);
  const wrap = el("div");
  wrap.append(r, hint);
  return wrap;
}
const section = t => el("div", "st-section", t);
const WEIGHTS = [[100, "100 — тонкий"], [200, "200"], [300, "300 — светлый"], [400, "400 — обычный"],
  [500, "500"], [600, "600"], [700, "700 — жирный"], [800, "800"], [900, "900"]].map(([v, l]) => [String(v), l]);

function textBlockControls(p) {
  return [
    cFont("Шрифт", p + ".font"),
    cSelect("Толщина", p + ".weight", WEIGHTS, true),
    cColor("Цвет", p + ".color"),
    section("Тень"),
    cColor("Цвет тени", p + ".shadowColor"),
    cRange("Прозрачность", p + ".shadowOpacity", 0, 1, 0.05),
    cRange("Смещение X", p + ".shadowX", -20, 20, 1, "px"),
    cRange("Смещение Y", p + ".shadowY", -20, 20, 1, "px"),
    cRange("Размытие", p + ".shadowBlur", 0, 40, 1, "px"),
  ];
}

const TABS = {
  "Часы": () => [
    cSwitch("Показывать", "clock.show"),
    cSwitch("Секунды", "clock.seconds"),
    cRange("Размер", "clock.size", 20, 300, 1, "px"),
    cRange("Высота шрифта", "clock.height", 50, 100, 1, "%"),
    cRange("Межбуквенный", "clock.spacing", -10, 30, 1, "px"),
    ...textBlockControls("clock"),
    section("Положение"),
    cSelect("Где", "layout.anchor", [["flow", "Над поиском"], ["center", "По центру экрана"],
      ["top-left", "Слева сверху"], ["top-right", "Справа сверху"],
      ["bottom-left", "Слева снизу"], ["bottom-right", "Справа снизу"]]),
    cSelect("Выравнивание", "layout.align", [["left", "Слева"], ["center", "По центру"], ["right", "Справа"]]),
    cRange("Отступ сверху", "layout.top", 0, 600, 1, "px"),
    cRange("Сдвиг X", "layout.offsetX", -800, 800, 1, "px"),
    cRange("Сдвиг Y", "layout.offsetY", -400, 400, 1, "px"),
    section("Подложка под часами и датой"),
    cSwitch("Включить", "backing.enabled"),
    cColor("Цвет", "backing.color"),
    cRange("Прозрачность", "backing.opacity", 0, 1, 0.05),
    cRange("Размытие фона", "backing.blur", 0, 40, 1, "px"),
    cRange("Скругление", "backing.radius", 0, 100, 1, "px"),
    cRange("Отступ гориз.", "backing.padX", 0, 120, 1, "px"),
    cRange("Отступ верт.", "backing.padY", 0, 80, 1, "px"),
  ],
  "Дата": () => [
    cSwitch("Показывать", "date.show"),
    cSelect("Формат", "date.format", [["long", "четверг, 10 декабря"], ["full", "четверг, 10 декабря 2026 г."],
      ["short", "10 декабря"], ["num", "10.12.2026"]]),
    cSelect("Положение", "date.position", [["below", "Под часами"], ["above", "Над часами"], ["right", "Справа от часов"]]),
    cRange("Отступ от часов", "date.gap", -40, 80, 1, "px"),
    cRange("Размер", "date.size", 8, 120, 1, "px"),
    cRange("Непрозрачность", "date.opacity", 0.1, 1, 0.05),
    ...textBlockControls("date"),
  ],
  "Поиск": () => [
    cSwitch("Показывать", "search.show"),
    cSelect("Поисковик", "search.engine", [["yandex", "Яндекс"], ["google", "Google"], ["duck", "DuckDuckGo"], ["bing", "Bing"]]),
    section("Плашка"),
    cRange("Ширина", "search.width", 300, 1600, 10, "px"),
    cRange("Высота", "search.height", 30, 100, 1, "px"),
    cRange("Скругление", "search.radius", 0, 50, 1, "px"),
    cRange("Отступ сверху", "search.marginTop", 0, 300, 1, "px"),
    cFont("Шрифт", "search.font"),
    cSelect("Толщина", "search.weight", WEIGHTS, true),
    cRange("Размер текста", "search.fontSize", 10, 32, 1, "px"),
    cColor("Цвет фона", "search.bg"),
    cRange("Непрозрачность", "search.bgOpacity", 0, 1, 0.05),
    cRange("Размытие фона", "search.blur", 0, 40, 1, "px"),
    cColor("Цвет текста", "search.color"),
    cSwitch("Тень", "search.shadow"),
    section("Кнопки справа в строке поиска"),
    el("div", "sb-list"),
    (() => {
      const r = el("div", "btn-row");
      const b = el("button", "btn primary", "+ Своя кнопка");
      b.onclick = () => openButtonDialog(null);
      const rs = el("button", "btn", "Стандартные кнопки");
      rs.onclick = () => { S.search.buttons = defaultButtons(); save(); applySettings(); renderButtonList(); };
      r.append(b, rs);
      return r;
    })(),
    (() => {
      const d = el("div");
      d.style.cssText = "color:#999;font-size:12px;line-height:1.5;margin-top:4px";
      d.textContent = "В адресе своей кнопки {q} заменяется на запрос, например https://www.google.com/search?q={q}. Ctrl+клик по кнопке открывает в новой вкладке.";
      return d;
    })(),
  ],
  "Закладки": () => {
    const out = [
      el("div", "btn-row"),
      section("Плитки"),
      cRange("Ширина", "tiles.width", 80, 400, 1, "px"),
      cRange("Высота", "tiles.height", 60, 300, 1, "px"),
      cRange("Промежуток", "tiles.gap", 0, 40, 1, "px"),
      cRange("Скругление", "tiles.radius", 0, 40, 1, "px"),
      cRange("Отступ сверху", "tiles.marginTop", 0, 300, 1, "px"),
      cRange("Размер подписи", "tiles.labelSize", 9, 24, 1, "px"),
      cSelect("Выравнивание", "tiles.align", [["left", "Слева"], ["center", "По центру"], ["right", "Справа"]]),
      cRange("Фон папок", "tiles.folderOpacity", 0, 1, 0.05),
      cRange("Колонок в папке", "tiles.folderCols", 1, 8, 1),
      cRange("Плиток в ряду", "tiles.perRow", 1, 10, 1),
      section("Список (порядок, папки)"),
      el("div", "bm-list"),
      el("div", "btn-row"),
    ];
    const mk = () => {
      const b1 = el("button", "btn primary", "+ Сайт"); b1.onclick = () => openLinkDialog(null, null);
      const b2 = el("button", "btn", "+ Папка"); b2.onclick = () => openFolderDialog(null);
      return [b1, b2];
    };
    out[0].append(...mk());
    const rst = el("button", "btn danger", "Сбросить закладки к стандартным");
    rst.onclick = () => {
      if (!confirm("Вернуть стандартные закладки? Текущие будут удалены.")) return;
      if (openFolderId) closeFolder(true);
      S.items = defaultItems(); rerender();
    };
    out[out.length - 1].appendChild(rst);
    out.push(el("div", "st-hint"));
    out[out.length - 1].style.cssText = "color:#999;font-size:12px;margin-top:6px;line-height:1.5";
    out[out.length - 1].textContent = "Плитки можно перетаскивать мышью прямо на странице. Перетащите сайт на середину папки — он попадёт внутрь; из открытой папки — за её пределы, чтобы вынуть. Правый клик по плитке — редактирование.";
    return out;
  },
  "Анимация": () => {
    const test = el("button", "btn primary", "Посмотреть на первой папке");
    test.onclick = () => {
      const f = folders()[0];
      if (!f) return alert("Нет ни одной папки");
      closeSettings();
      setTimeout(() => openFolder(f.id), 380);
    };
    const r = el("div", "btn-row"); r.appendChild(test);
    return [
      section("Открытие и закрытие папки"),
      cSelect("Тип", "anim.type", FOLDER_ANIMS),
      cRange("Длительность", "anim.duration", 0, 1500, 10, "мс"),
      (() => { const d = el("div"); d.style.cssText = "color:#999;font-size:12px;margin:-2px 0 6px 130px"; d.textContent = "меньше — быстрее; закрытие чуть быстрее открытия"; return d; })(),
      cSwitch("Плитки по очереди", "anim.stagger"),
      r,
      section("Подсказки поиска"),
      cRange("Длительность", "anim.suggest", 0, 600, 10, "мс"),
      (() => { const d = el("div"); d.style.cssText = "color:#999;font-size:12px;margin:-2px 0 6px 130px"; d.textContent = "выезд окна с подсказками из строки поиска; 0 — без анимации"; return d; })(),
    ];
  },
  "Обои": () => {
    const pv = el("div", "wp-preview");
    const up = el("button", "btn primary", "Загрузить свои обои…");
    up.onclick = async () => {
      const f = await readImageFile(0);
      if (!f) return;
      try {
        await idb.set("wallpaper", f);
        S.wallpaper.custom = true; save(); loadWallpaper();
      } catch (e) { alert("Не удалось сохранить обои: " + e.message); }
    };
    const rs = el("button", "btn", "Стандартные");
    rs.onclick = async () => {
      S.wallpaper.custom = false; save();
      try { await idb.del("wallpaper"); } catch {}
      loadWallpaper();
    };
    const br = el("div", "btn-row"); br.append(up, rs);
    setTimeout(loadWallpaper);
    return [
      pv, br,
      section("Затемнение / осветление"),
      cRange("Затемнение", "wallpaper.dim", -100, 100, 1, "%"),
      (() => { const d = el("div"); d.style.cssText = "color:#999;font-size:12px;margin:-2px 0 6px 130px"; d.textContent = "< 0 — светлее, > 0 — темнее"; return d; })(),
      cRange("Размытие", "wallpaper.blur", 0, 30, 1, "px"),
    ];
  },
  "Ещё": () => {
    const ex = el("button", "btn", "Экспорт всех настроек");
    ex.onclick = async () => {
      const out = clone(S);
      if (S.wallpaper.custom) {
        try {
          const blob = await idb.get("wallpaper");
          if (blob) out.wallpaperData = await new Promise((res, rej) => {
            const fr = new FileReader();
            fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error);
            fr.readAsDataURL(blob);
          });
        } catch (e) { console.warn(e); }
      }
      const a = el("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }));
      a.download = "tablo-settings.json"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    const im = el("button", "btn", "Импорт всех настроек");
    im.onclick = () => {
      const fi = el("input"); fi.type = "file"; fi.accept = "application/json,.json";
      fi.onchange = async () => {
        try {
          const data = JSON.parse(await fi.files[0].text());
          if (openFolderId) closeFolder(true);
          const wp = data.wallpaperData;
          delete data.wallpaperData;
          S = deepMerge(clone(DEFAULTS), data);
          if (!Array.isArray(S.items)) S.items = defaultItems();
          if (!Array.isArray(S.search.buttons)) S.search.buttons = defaultButtons();
          if (wp) {
            await idb.set("wallpaper", await (await fetch(wp)).blob());
            S.wallpaper.custom = true;
          } else if (S.wallpaper.custom) {
            S.wallpaper.custom = !!(await idb.get("wallpaper"));
          }
          if (!Array.isArray(S.items)) S.items = defaultItems();
          save(); applySettings(); updateClock(); renderMain(); loadWallpaper(); renderTab();
        } catch (e) { alert("Неверный файл: " + e.message); }
      };
      fi.click();
    };
    const rs = el("button", "btn danger", "Сбросить всё");
    rs.onclick = async () => {
      if (!confirm("Сбросить все настройки, закладки и обои к стандартным?")) return;
      if (openFolderId) closeFolder(true);
      localStorage.removeItem(LS_KEY);
      try { await idb.del("wallpaper"); } catch {}
      loadSettings(); save(); applySettings(); updateClock(); renderMain(); loadWallpaper(); renderTab();
    };
    const r = el("div", "btn-row"); r.append(ex, im);
    const r2 = el("div", "btn-row"); r2.append(rs);
    const note = el("div");
    note.style.cssText = "color:#999;font-size:12px;margin-top:10px;line-height:1.5";
    note.textContent = "Все настройки хранятся локально в этом браузере (localStorage, обои — в IndexedDB). Экспорт сохраняет всё: оформление, закладки, папки и свои обои.";
    return [section("Резервная копия"), r, section("Сброс"), r2, note];
  },
};

let curTab = "Часы";
function renderTabs() {
  const box = $("#stTabs");
  box.innerHTML = "";
  for (const name of Object.keys(TABS)) {
    const b = el("button", "st-tab" + (name === curTab ? " active" : ""), name);
    b.onclick = () => { curTab = name; renderTabs(); renderTab(); };
    box.appendChild(b);
  }
}
function renderTab() {
  const body = $("#stBody");
  body.innerHTML = "";
  TABS[curTab]().forEach(n => body.appendChild(n));
  renderBookmarkList();
  renderButtonList();
  body.scrollTop = 0;
}

function renderBookmarkList() {
  const box = $(".bm-list", settingsEl);
  if (!box) return;
  box.innerHTML = "";
  const line = (it, list, idx, child) => {
    const r = el("div", "bm-item" + (child ? " child" : "") + (it.type === "folder" ? " folder" : ""));
    const sw = el("div", "sw");
    if (it.type === "folder") { sw.textContent = "📁"; sw.style.cssText += ";display:flex;align-items:center;justify-content:center"; }
    else sw.appendChild(faceEl(it, true));
    r.appendChild(sw);
    r.appendChild(el("div", "nm", (it.title || (it.type === "folder" ? "Без названия" : hostOf(it.url))) +
      (it.type === "folder" ? `  (${it.items.length})` : "")));
    const btn = (txt, title, fn, dis) => {
      const b = el("button", null, txt); b.title = title; b.disabled = !!dis;
      b.onclick = fn; r.appendChild(b);
    };
    btn("↑", "Выше", () => { [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]]; rerender(); }, idx === 0);
    btn("↓", "Ниже", () => { [list[idx + 1], list[idx]] = [list[idx], list[idx + 1]]; rerender(); }, idx === list.length - 1);
    if (it.type === "folder") {
      btn("+", "Добавить сайт в папку", () => openLinkDialog(null, it.id));
      btn("✎", "Переименовать", () => openFolderDialog(it.id));
      btn("✕", "Удалить папку", () => deleteFolder(it.id));
    } else {
      btn("✎", "Изменить", () => openLinkDialog(it.id));
      btn("✕", "Удалить", () => { list.splice(idx, 1); rerender(); });
    }
    box.appendChild(r);
    if (it.type === "folder") it.items.forEach((c, j) => line(c, it.items, j, true));
  };
  S.items.forEach((it, i) => line(it, S.items, i, false));
}

/* =========================================================
   ПОИСК
========================================================= */

const ENGINES = {
  yandex: "https://yandex.ru/search/?text=",
  google: "https://www.google.com/search?q=",
  duck: "https://duckduckgo.com/?q=",
  bing: "https://www.bing.com/search?q=",
};
const input = $("#search");
const suggestions = $("#suggestions");
let sugActive = -1;
let sugOpen = false, sugAnim = null;

// показ/скрытие подсказок: окно выезжает по высоте из строки поиска
function setSuggestions(show, instant = false, fromH = null) {
  const shown = suggestions.style.display === "block";
  if (!show && !shown) { sugOpen = false; return; }
  const from = fromH ?? (shown ? suggestions.getBoundingClientRect().height : 0);
  if (sugAnim) { sugAnim.onfinish = null; sugAnim.cancel(); sugAnim = null; }
  sugOpen = show;
  const dur = instant ? 0 : S.anim.suggest;
  if (!show) {
    if (!dur) { suggestions.style.display = "none"; return; }
    sugAnim = suggestions.animate([{ height: from + "px" }, { height: "0px" }],
      { duration: dur * 0.8, easing: "ease-in", fill: "forwards" });
    sugAnim.onfinish = () => { suggestions.style.display = "none"; sugAnim.cancel(); sugAnim = null; };
    return;
  }
  suggestions.style.display = "block";
  const to = suggestions.getBoundingClientRect().height;
  if (!dur || from === to) return;
  sugAnim = suggestions.animate([{ height: from + "px" }, { height: to + "px" }],
    { duration: dur, easing: "cubic-bezier(.2,.8,.3,1)" });
  sugAnim.onfinish = () => { sugAnim = null; };
}

// после перехода строка поиска должна быть пустой
function clearSearch() {
  input.value = "";
  sugActive = -1;
  setSuggestions(false, true);
  suggestions.innerHTML = "";
}
// при возврате кнопкой «Назад» браузер может восстановить старый текст
window.addEventListener("pageshow", clearSearch);

function go(q) {
  q = q.trim();
  if (!q) return;
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(q) || /^(localhost(:\d+)?|[\w-]+(\.[\w-]+)*\.[a-zа-яё]{2,}(:\d+)?)(\/\S*)?$/i.test(q)
    ? normUrl(q)
    : (ENGINES[S.search.engine] || ENGINES.yandex) + encodeURIComponent(q);
  clearSearch();
  location.href = url;
}

/* ---------- кнопки в строке поиска ---------- */

const SEARCH_SVG = '<svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M10 2a8 8 0 0 1 6.32 12.9l5.39 5.4-1.41 1.41-5.4-5.39A8 8 0 1 1 10 2zm0 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12z"/></svg>';

function buttonIcon(b) {
  if (b.icon === "search") {
    const sp = el("span", "sbtn-svg");
    sp.innerHTML = SEARCH_SVG;
    return sp;
  }
  if (b.icon) {
    const img = el("img"); img.src = b.icon; img.alt = ""; return img;
  }
  // своя кнопка без картинки — иконка сайта
  return favEl({ url: (b.url || "").replace("{q}", ""), title: b.name || "?" });
}

function buttonUrl(b, q) {
  const enc = encodeURIComponent(q);
  return b.url.includes("{q}") ? b.url.split("{q}").join(enc) : b.url + enc;
}

function runButton(b, newTab) {
  const q = input.value.trim();
  if (b.builtin) {
    if (!q) { input.focus(); return; }
    if (newTab) { window.open((ENGINES[S.search.engine] || ENGINES.yandex) + encodeURIComponent(q), "_blank"); clearSearch(); }
    else go(q);
    return;
  }
  const url = buttonUrl(b, q);
  clearSearch();
  if (newTab) window.open(url, "_blank"); else location.href = url;
}

function renderSearchButtons() {
  const box = $("#searchButtons");
  if (!box) return;
  box.innerHTML = "";
  const s = S.search;
  const size = Math.round(s.height * 0.72);
  const list = (s.buttons || []).filter(b => b.on);
  list.forEach(b => {
    const btn = el("button", b.builtin ? "sbtn" : "sbtn ext");
    btn.type = "button";
    btn.dataset.tip = b.hint || b.name || "";
    btn.setAttribute("aria-label", b.hint || b.name || "");
    btn.style.setProperty("--s", size + "px");
    btn.style.color = s.color;
    btn.appendChild(buttonIcon(b));
    btn.addEventListener("mousedown", e => e.preventDefault());
    btn.addEventListener("click", e => runButton(b, e.ctrlKey || e.metaKey));
    btn.addEventListener("auxclick", e => { if (e.button === 1) runButton(b, true); });
    box.appendChild(btn);
  });
  box.style.right = Math.round((s.height - size) / 2 + 4) + "px";
  $("#search").style.paddingRight = (list.length ? list.length * (size + 2) + 24 : 24) + "px";
}

function renderButtonList() {
  const box = $(".sb-list", settingsEl);
  if (!box) return;
  box.innerHTML = "";
  const list = S.search.buttons;
  const commit = () => { save(); applySettings(); renderButtonList(); };
  list.forEach((b, i) => {
    const r = el("div", "bm-item");
    const sw = el("div", "sw sb-sw");
    sw.appendChild(buttonIcon(b));
    r.appendChild(sw);
    r.appendChild(el("div", "nm", (b.hint || b.name) + (b.builtin ? " (поисковик)" : "")));
    const tg = switchInput(b.on);
    tg.title = "Показывать";
    tg.input.onchange = () => { b.on = tg.input.checked; commit(); };
    r.appendChild(tg);
    const btn = (txt, title, fn, dis) => {
      const x = el("button", null, txt); x.title = title; x.disabled = !!dis; x.onclick = fn; r.appendChild(x);
    };
    btn("↑", "Левее", () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; commit(); }, i === 0);
    btn("↓", "Правее", () => { [list[i + 1], list[i]] = [list[i], list[i + 1]]; commit(); }, i === list.length - 1);
    btn("✎", "Изменить", () => openButtonDialog(b.id));
    btn("✕", "Удалить", () => { list.splice(i, 1); commit(); }, b.builtin);
    box.appendChild(r);
  });
}

function openButtonDialog(id) {
  const orig = id ? S.search.buttons.find(b => b.id === id) : null;
  const b = orig ? clone(orig) : { id: uid(), on: true, name: "", hint: "", url: "" };
  openDialog(box => {
    box.appendChild(el("h3", null, orig ? "Кнопка поиска" : "Новая кнопка поиска"));
    const fName = textInput(b.name, "Название");
    const fHint = textInput(b.hint, "Подсказка при наведении");
    const fUrl = textInput(b.url, "https://site.com/search?q={q}");
    const prev = el("div", "sw sb-sw sb-prev");
    const up = el("button", "btn", "Своя картинка…");
    const auto = el("button", "btn", "Иконка сайта");
    const redraw = () => { prev.innerHTML = ""; prev.appendChild(buttonIcon({ ...b, url: fUrl.value })); };
    up.onclick = async () => { const d = await readImageFile(128); if (d) { b.icon = d; redraw(); } };
    auto.onclick = () => { b.icon = undefined; redraw(); };
    fUrl.addEventListener("change", redraw);
    box.append(row("Название", fName), row("Подсказка", fHint));
    if (!b.builtin) box.append(row("Адрес", fUrl), row("Иконка", prev, up, auto));
    redraw();
    const foot = el("div", "dlg-footer");
    foot.appendChild(el("div", "sp"));
    const cancel = el("button", "btn", "Отмена"); cancel.onclick = closeDialog;
    const ok = el("button", "btn primary", "Сохранить");
    ok.onclick = () => {
      b.name = fName.value.trim();
      b.hint = fHint.value.trim();
      if (!b.builtin) {
        if (!fUrl.value.trim()) { fUrl.focus(); fUrl.style.borderColor = "#ff6b6b"; return; }
        b.url = normUrl(fUrl.value);
        if (!b.name) b.name = hostOf(b.url);
      }
      if (!b.hint) b.hint = b.name;
      if (orig) Object.assign(orig, b); else S.search.buttons.push(b);
      closeDialog(); save(); applySettings(); renderButtonList();
    };
    foot.append(cancel, ok);
    box.appendChild(foot);
    box.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.tagName === "INPUT") ok.click(); });
  });
}

input.addEventListener("keydown", e => {
  const items = [...suggestions.children];
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (!items.length || !sugOpen) return;
    e.preventDefault();
    sugActive += e.key === "ArrowDown" ? 1 : -1;
    if (sugActive >= items.length) sugActive = -1;
    if (sugActive < -1) sugActive = items.length - 1;
    items.forEach((n, i) => n.classList.toggle("active", i === sugActive));
    if (sugActive >= 0) input.value = items[sugActive].textContent;
  } else if (e.key === "Enter") {
    go(input.value);
  } else if (e.key === "Escape") {
    setSuggestions(false);
  }
});

let sugScript;
input.addEventListener("input", () => {
  const q = input.value.trim();
  sugActive = -1;
  if (q.length < 2) { setSuggestions(false); return; }
  if (sugScript) sugScript.remove();
  sugScript = document.createElement("script");
  sugScript.src = `https://suggest.yandex.ru/suggest-ya.cgi?part=${encodeURIComponent(q)}&callback=suggest`;
  document.body.appendChild(sugScript);
});

window.suggest = { apply: data => showSuggestions(data) };

function showSuggestions(data) {
  const arr = (data && data[1]) || [];
  // высота до замены списка — чтобы окно плавно меняло размер под новые подсказки
  const prevH = suggestions.style.display === "block" ? suggestions.getBoundingClientRect().height : 0;
  suggestions.innerHTML = "";
  arr.slice(0, 6).forEach(s => {
    const text = Array.isArray(s) ? s[1] || s[0] : s;
    const div = el("div", "suggestion", text);
    div.onclick = () => go(text);
    suggestions.appendChild(div);
  });
  const show = arr.length > 0 && input.value.trim().length >= 2;
  setSuggestions(show, false, prevH);
}

document.addEventListener("click", e => {
  if (!$("#searchContainer").contains(e.target)) setSuggestions(false);
});

/* =========================================================
   ВСТАВКА (CTRL+V): текст — в строку поиска, картинки — игнорируются
========================================================= */

const isEditable = n => n && (n.isContentEditable ||
  n.tagName === "TEXTAREA" || (n.tagName === "INPUT" && !/^(button|checkbox|radio|range|color|file|submit)$/.test(n.type)));

document.addEventListener("paste", e => {
  if (isEditable(e.target)) return;
  e.preventDefault();
  if (dlg.classList.contains("open") || settingsEl.classList.contains("open")) return;
  const text = e.clipboardData.getData("text/plain").replace(/\s*[\r\n]+\s*/g, " ").trim();
  if (!text) return;
  input.focus();
  input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
  input.dispatchEvent(new Event("input", { bubbles: true }));
});

/* =========================================================
   КЛАВИШИ
========================================================= */

document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (pop.classList.contains("open")) hidePopover();
  else if (dlg.classList.contains("open")) closeDialog();
  else if (openFolderId) closeFolder();
  else if (settingsEl.classList.contains("open")) closeSettings();
});

/* =========================================================
   СТАРТ
========================================================= */

loadSettings();
applySettings();
updateClock();
setInterval(updateClock, 1000);
renderMain();
renderTabs();
renderTab();
loadWallpaper();
