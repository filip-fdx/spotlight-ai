'use strict';
/**
 * Quick answers for the instant results, worked out without the model, the disk or the network:
 *
 *   convert        "5 km to miles", "100 f in c"
 *   dateAnswer     "days until 24.12.", "today + 30 days", "in 2 weeks", "week"
 *   settingsPages  "bluetooth", "sound settings" -> a page of Windows Settings
 *
 * The words for units and dates in other languages than English come from the user's languages (src/lang).
 * Nothing here needs Electron, so it can be tested on its own (test/quick.test.js).
 */
const lang = require('./lang');

const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');

// ---------------------------------------------------------------- units

// kind -> symbol -> [size in the kind's base unit, other English spellings]
const UNITS = {
  length: {
    mm: [0.001, 'millimeter millimetre'],
    cm: [0.01, 'centimeter centimetre'],
    m: [1, 'meter metre'],
    km: [1000, 'kilometer kilometre'],
    in: [0.0254, 'inch inches "'],
    ft: [0.3048, "foot feet '"],
    yd: [0.9144, 'yard'],
    mi: [1609.344, 'mile'],
    nmi: [1852, 'nauticalmile'],
  },
  mass: {
    mg: [1e-6, 'milligram'],
    g: [0.001, 'gram'],
    dag: [0.01, 'dkg'],
    kg: [1, 'kilogram kilo'],
    t: [1000, 'tonne ton'],
    oz: [0.028349523125, 'ounce'],
    lb: [0.45359237, 'lbs pound'],
    st: [6.35029318, 'stone'],
  },
  volume: {
    ml: [0.001, 'milliliter millilitre'],
    cl: [0.01, 'centiliter centilitre'],
    dl: [0.1, 'deciliter decilitre'],
    l: [1, 'liter litre'],
    'm³': [1000, 'm3 cubicmeter cubicmetre'],
    tsp: [0.00492892159375, 'teaspoon'],
    tbsp: [0.01478676478125, 'tablespoon'],
    cup: [0.2365882365, ''],
    'fl oz': [0.0295735295625, 'floz fluidounce'],
    pt: [0.473176473, 'pint'],
    qt: [0.946352946, 'quart'],
    gal: [3.785411784, 'gallon'],
  },
  area: {
    'm²': [1, 'm2 sqm squaremeter squaremetre'],
    'km²': [1e6, 'km2 sqkm'],
    ha: [10000, 'hectare'],
    acre: [4046.8564224, ''],
    'ft²': [0.09290304, 'ft2 sqft squarefoot squarefeet'],
  },
  speed: {
    'm/s': [1, 'mps'],
    'km/h': [1 / 3.6, 'kmh kph km/hour'],
    mph: [0.44704, 'mi/h mile/hour miles/hour'],
    kn: [1852 / 3600, 'knot kt'],
  },
  time: {
    ms: [0.001, 'millisecond'],
    s: [1, 'sec second'],
    min: [60, 'minute'],
    h: [3600, 'hr hour'],
    d: [86400, 'day'],
    wk: [604800, 'week'],
    yr: [31557600, 'year'],
  },
  data: {
    B: [1, 'b byte'],
    KB: [1024, 'kb kilobyte'],
    MB: [1024 ** 2, 'mb megabyte mega'],
    GB: [1024 ** 3, 'gb gigabyte giga'],
    TB: [1024 ** 4, 'tb terabyte tera'],
  },
  power: {
    W: [1, 'w watt'],
    kW: [1000, 'kw kilowatt'],
    hp: [745.69987158227, 'horsepower'],
    KS: [735.49875, 'ks ps'],
  },
  energy: {
    J: [1, 'j joule'],
    kJ: [1000, 'kj kilojoule'],
    cal: [4.184, 'calorie'],
    kcal: [4184, 'kilocalorie'],
    Wh: [3600, 'wh'],
    kWh: [3.6e6, 'kwh'],
  },
  temperature: {
    '°C': [0, 'c celsius'],
    '°F': [0, 'f fahrenheit'],
    K: [0, 'k kelvin'],
  },
};

const unitKey = (s) => fold(s).replace(/\bper\b/g, '/').replace(/²/g, '2').replace(/³/g, '3').replace(/[\s.°″]+/g, '');

const escape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Everything worked out from the user's languages is kept until the languages change.
let made = null;
let madeFor = -1;
function words() {
  if (made && madeFor === lang.version()) return made;
  madeFor = lang.version();

  const units = new Map();
  const bySymbol = new Map();
  for (const [kind, list] of Object.entries(UNITS)) {
    for (const [symbol, [size, names]] of Object.entries(list)) {
      const unit = { kind, symbol, size };
      bySymbol.set(symbol, unit);
      for (const name of new Set([symbol, ...names.split(' ').filter(Boolean)].map(unitKey))) {
        if (units.has(name)) throw new Error(`unit name used twice: ${name}`);
        units.set(name, unit);
      }
    }
  }
  // Spellings from the user's languages. A name that is taken keeps its first meaning.
  for (const [symbol, names] of lang.units()) {
    const unit = bySymbol.get(symbol);
    if (!unit) throw new Error(`a language file names an unknown unit: ${symbol}`);
    for (const name of names.split(' ').filter(Boolean).map(unitKey)) if (!units.has(name)) units.set(name, unit);
  }

  const d = lang.dates();
  // Longest first, so "bis zum" is not read as "bis" and a leftover word. Groups in the words must not shift the numbering.
  const alt = (list) => [...list].sort((a, b) => b.length - a.length).map((w) => w.replace(/\((?!\?)/g, '(?:')).join('|') || '(?!)';
  const span = `(${alt([...d.spans.day, ...d.spans.week, ...d.spans.month, ...d.spans.year])})`;
  const whole = (list) => new RegExp(`^(?:${alt(list)})$`);
  made = {
    units,
    convert: new RegExp(`^(-?\\d[\\d.,]*)\\s*(.+?)\\s+(?:${[...lang.connectors()].sort((a, b) => b.length - a.length).map(escape).join('|')}|=)\\s+(.+?)\\s*\\??$`, 'i'),
    today: whole(d.today),
    tomorrow: whole(d.tomorrow),
    yesterday: whole(d.yesterday),
    plainDay: whole([...d.today, ...d.tomorrow, ...d.yesterday]),
    holidays: d.holidays.map(([names, month, dayOfMonth]) => [whole([names]), month, dayOfMonth]),
    weekAsk: whole(d.weekAsk),
    dateAsk: whole(d.dateAsk),
    count: new RegExp(`^(?:(?:(?:${alt(d.howMany)}) )?(?:${alt(d.days)}) )?(${alt([...d.until, ...d.untilWeak, ...d.since, ...d.sinceWeak])}) (.+)$`),
    strong: whole([...d.until, ...d.since]),
    hasDays: new RegExp(`(?:^| )(?:${alt(d.days)}) `),
    isSince: whole([...d.since, ...d.sinceWeak]),
    inSpan: new RegExp(`^(?:${alt(d.inWord)}) (\\d{1,5}) ${span}$`),
    agoAfter: d.agoAfter.length ? new RegExp(`^(\\d{1,5}) ${span} (?:${alt(d.agoAfter)})$`) : null,
    agoBefore: d.agoBefore.length ? new RegExp(`^(?:${alt(d.agoBefore)}) (\\d{1,5}) ${span}$`) : null,
    around: new RegExp(`^(\\d{1,5}) ${span} (${alt([...d.after, ...d.before])}) (.+)$`),
    isBefore: whole(d.before),
    plusMinus: new RegExp(`^(.+?) ?([+-]) ?(\\d{1,5}) ?${span}$`),
    spanKind: Object.fromEntries(['day', 'week', 'month', 'year'].map((kind) => [kind, whole(d.spans[kind])])),
  };
  return made;
}

function unitOf(text) {
  const key = unitKey(text);
  const units = words().units;
  return units.get(key) || (key.length > 2 && units.get(key.replace(/e?s$/, ''))) || (key.length > 2 && units.get(key.replace(/s$/, ''))) || null;
}

const toKelvin = { '°C': (v) => v + 273.15, '°F': (v) => (v - 32) * 5 / 9 + 273.15, K: (v) => v };
const fromKelvin = { '°C': (v) => v - 273.15, '°F': (v) => (v - 273.15) * 9 / 5 + 32, K: (v) => v };

function tidy(n) {
  const r = Number(n.toPrecision(6));
  return r !== 0 && (Math.abs(r) >= 1e15 || Math.abs(r) < 1e-6) ? r.toExponential(4) : r.toLocaleString('en-US', { maximumFractionDigits: 10 });
}

/** "5 km to miles" -> { title, subtitle, copy }, or null when the text is not a conversion. */
function convert(text) {
  const m = words().convert.exec(String(text || '').trim());
  if (!m) return null;
  const amount = Number(m[1].replace(/,(?=\d{3}\b)/g, '').replace(',', '.'));
  const from = unitOf(m[2]);
  const to = unitOf(m[3]);
  if (!Number.isFinite(amount) || !from || !to || from.kind !== to.kind) return null;
  const value = from.kind === 'temperature' ? fromKelvin[to.symbol](toKelvin[from.symbol](amount)) : (amount * from.size) / to.size;
  if (!Number.isFinite(value)) return null;
  return { title: `= ${tidy(value)} ${to.symbol}`, subtitle: `${tidy(amount)} ${from.symbol}`, copy: String(Number(value.toPrecision(6))) };
}

// ---------------------------------------------------------------- dates

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY_MS = 86400000;

// Dates are kept as UTC midnights, so a daylight-saving change never makes a day 23 or 25 hours long.
const day = (y, m, d) => new Date(Date.UTC(y, m, d));
const exact = (y, m, d) => { const t = day(y, m, d); return t.getUTCFullYear() === y && t.getUTCMonth() === m && t.getUTCDate() === d ? t : null; };
const todayOf = (now) => day(now.getFullYear(), now.getMonth(), now.getDate());
const daysBetween = (a, b) => Math.round((b - a) / DAY_MS);
const formatDate = (d) => `${DAY_NAMES[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function relative(n) {
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

function isoWeek(d) {
  const t = day(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); // the Thursday of this week
  return 1 + Math.floor((t - day(t.getUTCFullYear(), 0, 1)) / DAY_MS / 7);
}

const monthOf = (word) => lang.monthOf(word);
const weekdayOf = (word) => lang.weekdayOf(word);

/**
 * Read a date: today, tomorrow, 24.12., 24.12.2026, 2026-12-24, 24 December, December 24, Friday, Christmas.
 * Without a year it is the next such day, or the last one when `past` is set.
 */
function parseDate(text, now, past) {
  const s = fold(text).replace(/\s+/g, ' ').trim();
  const today = todayOf(now);
  const shift = (n) => day(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + n);
  const w = words();
  if (w.today.test(s)) return today;
  if (w.tomorrow.test(s)) return shift(1);
  if (w.yesterday.test(s)) return shift(-1);

  const yearly = (m, d, year) => {
    if (year !== undefined) return exact(year < 100 ? 2000 + year : year, m, d);
    const t = exact(today.getUTCFullYear(), m, d);
    if (!t) return null;
    if (past ? t > today : t < today) return exact(today.getUTCFullYear() + (past ? -1 : 1), m, d);
    return t;
  };
  for (const [names, month, dayOfMonth] of w.holidays) if (names.test(s)) return yearly(month, dayOfMonth);

  const wd = /^[a-z]+$/.test(s) ? weekdayOf(s) : -1;
  if (wd >= 0) {
    const ahead = (wd - today.getUTCDay() + 7) % 7 || 7;
    return shift(past ? ahead - 7 || -7 : ahead);
  }

  let m = /^(\d{1,2})\. ?(\d{1,2})\.?(?: ?(\d{4}|\d{2})\.?)?$/.exec(s);
  if (m) return yearly(Number(m[2]) - 1, Number(m[1]), m[3] === undefined ? undefined : Number(m[3]));
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return exact(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = /^(\d{1,2})(?:\.|st|nd|rd|th|er)? (?:de |di )?([a-z]+)\.?,?(?: (?:de )?(\d{4})\.?)?$/.exec(s) || null; // 24 December, 24. Dezember, 24 de diciembre
  if (m && monthOf(m[2]) >= 0) return yearly(monthOf(m[2]), Number(m[1]), m[3] === undefined ? undefined : Number(m[3]));
  m = /^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?,?(?: (\d{4}))?$/.exec(s);
  if (m && monthOf(m[1]) >= 0) return yearly(monthOf(m[1]), Number(m[2]), m[3] === undefined ? undefined : Number(m[3]));
  return null;
}


function addSpan(date, n, word) {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const d = date.getUTCDate();
  const kind = words().spanKind;
  if (kind.day.test(word)) return day(y, m, d + n);
  if (kind.week.test(word)) return day(y, m, d + 7 * n);
  const months = kind.month.test(word) ? n : 12 * n;
  const last = day(y, m + months + 1, 0).getUTCDate(); // 31 January + 1 month is the last day of February
  return day(y, m + months, Math.min(d, last));
}

/** "days until 24.12." or "today + 30 days" -> { title, subtitle, copy }, or null when the text is not about a date. */
function dateAnswer(text, now = new Date()) {
  const s = fold(text).replace(/\s+/g, ' ').replace(/\s*\?$/, '').trim();
  if (!s || s.length > 60) return null;
  const today = todayOf(now);
  const shown = (date) => ({ title: formatDate(date), subtitle: `${relative(daysBetween(today, date))} · week ${isoWeek(date)}`, copy: formatDate(date) });

  const w = words();
  if (w.weekAsk.test(s)) {
    return { title: `Week ${isoWeek(today)}`, subtitle: formatDate(today), copy: String(isoWeek(today)) };
  }
  if (w.dateAsk.test(s)) return shown(today);

  let m = w.count.exec(s);
  if (m && (w.strong.test(m[1]) || w.hasDays.test(s))) {
    const since = w.isSince.test(m[1]);
    const date = parseDate(m[2], now, since);
    if (!date) return null;
    const n = daysBetween(today, date);
    return { title: `= ${plural(Math.abs(n), 'day')}`, subtitle: `${n < 0 ? 'since' : 'until'} ${formatDate(date)}`, copy: String(Math.abs(n)) };
  }

  m = w.inSpan.exec(s);
  if (m) return shown(addSpan(today, Number(m[1]), m[2]));
  m = (w.agoAfter && w.agoAfter.exec(s)) || (w.agoBefore && w.agoBefore.exec(s));
  if (m) return shown(addSpan(today, -Number(m[1]), m[2]));
  m = w.around.exec(s);
  if (m) {
    const base = parseDate(m[4], now);
    return base ? shown(addSpan(base, w.isBefore.test(m[3]) ? -Number(m[1]) : Number(m[1]), m[2])) : null;
  }
  m = w.plusMinus.exec(s);
  if (m) {
    const base = parseDate(m[1], now);
    return base ? shown(addSpan(base, m[2] === '-' ? -Number(m[3]) : Number(m[3]), m[4])) : null;
  }

  // A date on its own. A weekday or holiday name alone is more likely a file or a question, and "24.12" is a number.
  if (/^[a-z' ]+$/.test(s) && !w.plainDay.test(s)) return null;
  if (/^\d{1,2}\. ?\d{1,2}$/.test(s)) return null;
  const date = parseDate(s, now);
  return date ? shown(date) : null;
}

// ---------------------------------------------------------------- Windows Settings pages

// [title, page, names it is found by]. Pages are fixed here; nothing typed ends up in the address.
const SETTINGS = [
  ['Bluetooth', 'bluetooth', 'bluetooth'],
  ['Wi-Fi', 'network-wifi', 'wifi', 'wi fi', 'wireless'],
  ['Network & internet', 'network', 'network', 'internet', 'mreza'],
  ['VPN', 'network-vpn', 'vpn'],
  ['Display', 'display', 'display', 'screen', 'monitor', 'resolution', 'zaslon'],
  ['Night light', 'nightlight', 'night light'],
  ['Sound', 'sound', 'sound', 'audio', 'volume', 'zvuk'],
  ['Notifications', 'notifications', 'notifications', 'obavijesti'],
  ['Power & battery', 'powersleep', 'power', 'battery', 'sleep', 'baterija'],
  ['Storage', 'storagesense', 'storage', 'disk space'],
  ['Installed apps', 'appsfeatures', 'installed apps', 'apps', 'uninstall'],
  ['Default apps', 'defaultapps', 'default apps'],
  ['Startup apps', 'startupapps', 'startup apps', 'startup'],
  ['Windows Update', 'windowsupdate', 'windows update', 'update', 'updates', 'azuriranje'],
  ['Background', 'personalization-background', 'background', 'wallpaper', 'pozadina'],
  ['Colors', 'colors', 'colors', 'colours', 'dark mode', 'light mode', 'boje'],
  ['Themes', 'themes', 'themes', 'teme'],
  ['Taskbar', 'taskbar', 'taskbar'],
  ['Mouse', 'mousetouchpad', 'mouse', 'mis'],
  ['Touchpad', 'devices-touchpad', 'touchpad'],
  ['Printers & scanners', 'printers', 'printers', 'printer', 'scanners', 'pisaci'],
  ['Date & time', 'dateandtime', 'date and time', 'time zone', 'clock'],
  ['Language & region', 'regionlanguage', 'language', 'region', 'jezik'],
  ['Typing', 'typing', 'typing', 'autocorrect'],
  ['Your account', 'yourinfo', 'account', 'accounts', 'racun'],
  ['Sign-in options', 'signinoptions', 'sign in options', 'sign in', 'password', 'pin', 'lozinka'],
  ['Privacy & security', 'privacy', 'privacy', 'privatnost'],
  ['Microphone privacy', 'privacy-microphone', 'microphone', 'mikrofon'],
  ['Camera privacy', 'privacy-webcam', 'camera', 'webcam', 'kamera'],
  ['Clipboard', 'clipboard', 'clipboard'],
  ['Multitasking', 'multitasking', 'multitasking', 'snap'],
  ['About this PC', 'about', 'about', 'about pc', 'pc info', 'system info'],
];

/** Pages of Windows Settings matching a typed name. Saying "settings" ("sound settings") makes the match firmer. */
function settingsPages(query, limit = 2) {
  let q = fold(query).replace(/[^a-z0-9]+/g, ' ').trim();
  const asked = /\b(settings?|postavke)\b/.test(q);
  q = q.replace(/\b(windows|settings?|postavke)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (q.length < 3) return [];
  const hits = [];
  for (const [title, page, ...names] of SETTINGS) {
    let score = 0;
    for (const name of names) {
      if (name === q) score = Math.max(score, asked ? 125 : 104);
      else if (name.startsWith(q)) score = Math.max(score, asked ? 100 : 84);
    }
    if (score) hits.push({ title, target: `ms-settings:${page}`, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit);
}

module.exports = { convert, dateAnswer, parseDate, settingsPages, isoWeek, unitOf };
