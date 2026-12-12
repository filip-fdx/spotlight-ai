'use strict';
/**
 * Quick answers for the instant results, worked out without the model, the disk or the network:
 *
 *   convert        "5 km to miles", "100 f in c", "2,5 kg u lb"
 *   dateAnswer     "days until 24.12.", "today + 30 days", "in 2 weeks", "week"
 *   settingsPages  "bluetooth", "sound settings" -> a page of Windows Settings
 *
 * Nothing here needs Electron, so it can be tested on its own (test/quick.test.js).
 */

const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');

// ---------------------------------------------------------------- units

// kind -> symbol -> [size in the kind's base unit, other spellings]
const UNITS = {
  length: {
    mm: [0.001, 'millimeter millimetre milimetar'],
    cm: [0.01, 'centimeter centimetre centimetar'],
    m: [1, 'meter metre metar metara'],
    km: [1000, 'kilometer kilometre kilometar kilometara'],
    in: [0.0254, 'inch inches inc inca "'],
    ft: [0.3048, "foot feet stopa stope '"],
    yd: [0.9144, 'yard'],
    mi: [1609.344, 'mile milja milje'],
    nmi: [1852, 'nauticalmile'],
  },
  mass: {
    mg: [1e-6, 'milligram miligram'],
    g: [0.001, 'gram grama'],
    dag: [0.01, 'dkg deka'],
    kg: [1, 'kilogram kilograma kilo kila'],
    t: [1000, 'tonne ton tona'],
    oz: [0.028349523125, 'ounce unca'],
    lb: [0.45359237, 'lbs pound funta funte'],
    st: [6.35029318, 'stone'],
  },
  volume: {
    ml: [0.001, 'milliliter millilitre mililitar'],
    cl: [0.01, 'centiliter centilitre'],
    dl: [0.1, 'deciliter decilitre deci'],
    l: [1, 'liter litre litra litara'],
    'm³': [1000, 'm3 cubicmeter cubicmetre kubik'],
    tsp: [0.00492892159375, 'teaspoon'],
    tbsp: [0.01478676478125, 'tablespoon'],
    cup: [0.2365882365, ''],
    'fl oz': [0.0295735295625, 'floz fluidounce'],
    pt: [0.473176473, 'pint'],
    qt: [0.946352946, 'quart'],
    gal: [3.785411784, 'gallon galon'],
  },
  area: {
    'm²': [1, 'm2 sqm squaremeter squaremetre kvadrat kvadrata'],
    'km²': [1e6, 'km2 sqkm'],
    ha: [10000, 'hectare hektar'],
    acre: [4046.8564224, ''],
    'ft²': [0.09290304, 'ft2 sqft squarefoot squarefeet'],
  },
  speed: {
    'm/s': [1, 'mps'],
    'km/h': [1 / 3.6, 'kmh kph km/hour km/sat'],
    mph: [0.44704, 'mi/h mile/hour miles/hour'],
    kn: [1852 / 3600, 'knot kt cvor'],
  },
  time: {
    ms: [0.001, 'millisecond milisekunda'],
    s: [1, 'sec second sekunda sekunde sekundi'],
    min: [60, 'minute minuta minute'],
    h: [3600, 'hr hour sat sata sati'],
    d: [86400, 'day dan dana'],
    wk: [604800, 'week tjedan tjedna tjedana'],
    yr: [31557600, 'year godina godine'],
  },
  data: {
    B: [1, 'b byte bajt'],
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
    '°C': [0, 'c celsius celzij celzijus celzija'],
    '°F': [0, 'f fahrenheit farenhajt'],
    K: [0, 'k kelvin'],
  },
};

const unitKey = (s) => fold(s).replace(/\bper\b/g, '/').replace(/²/g, '2').replace(/³/g, '3').replace(/[\s.°″]+/g, '');

const UNIT_BY_NAME = new Map();
for (const [kind, units] of Object.entries(UNITS)) {
  for (const [symbol, [size, names]] of Object.entries(units)) {
    for (const name of new Set([symbol, ...names.split(' ').filter(Boolean)].map(unitKey))) {
      if (UNIT_BY_NAME.has(name)) throw new Error(`unit name used twice: ${name}`);
      UNIT_BY_NAME.set(name, { kind, symbol, size });
    }
  }
}

function unitOf(text) {
  const key = unitKey(text);
  return UNIT_BY_NAME.get(key) || (key.length > 2 && UNIT_BY_NAME.get(key.replace(/e?s$/, ''))) || (key.length > 2 && UNIT_BY_NAME.get(key.replace(/s$/, ''))) || null;
}

const toKelvin = { '°C': (v) => v + 273.15, '°F': (v) => (v - 32) * 5 / 9 + 273.15, K: (v) => v };
const fromKelvin = { '°C': (v) => v - 273.15, '°F': (v) => (v - 273.15) * 9 / 5 + 32, K: (v) => v };

function tidy(n) {
  const r = Number(n.toPrecision(6));
  return r !== 0 && (Math.abs(r) >= 1e15 || Math.abs(r) < 1e-6) ? r.toExponential(4) : r.toLocaleString('en-US', { maximumFractionDigits: 10 });
}

/** "5 km to miles" -> { title, subtitle, copy }, or null when the text is not a conversion. */
function convert(text) {
  const m = /^(-?\d[\d.,]*)\s*(.+?)\s+(?:to|in|into|as|u|=)\s+(.+?)\s*\??$/i.exec(String(text || '').trim());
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
const MONTH_STEMS_HR = ['sijec', 'veljac', 'ozuj', 'trav', 'svib', 'lip', 'srp', 'kolovoz', 'ruj', 'listopad', 'studen', 'prosin'];
const DAY_STEMS_HR = [/^nedjelj/, /^ponedjelj/, /^utor/, /^srijed/, /^cetvrt/, /^pet(ak|ka|kom)$/, /^subot/];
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

function monthOf(word) {
  if (word.length < 3) return -1;
  const en = MONTH_NAMES.findIndex((m) => m.toLowerCase().startsWith(word));
  return en >= 0 ? en : MONTH_STEMS_HR.findIndex((m) => word.startsWith(m));
}

function weekdayOf(word) {
  const en = word.length >= 3 ? DAY_NAMES.findIndex((n) => n.toLowerCase().startsWith(word)) : -1;
  return en >= 0 ? en : DAY_STEMS_HR.findIndex((re) => re.test(word));
}

/**
 * Read a date: today, tomorrow, 24.12., 24.12.2026, 2026-12-24, 24 December, December 24, Friday, Christmas.
 * Without a year it is the next such day, or the last one when `past` is set.
 */
function parseDate(text, now, past) {
  const s = fold(text).replace(/\s+/g, ' ').trim();
  const today = todayOf(now);
  const shift = (n) => day(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + n);
  if (/^(today|now|danas|sada)$/.test(s)) return today;
  if (/^(tomorrow|sutra)$/.test(s)) return shift(1);
  if (/^(yesterday|jucer)$/.test(s)) return shift(-1);

  const yearly = (m, d, year) => {
    if (year !== undefined) return exact(year < 100 ? 2000 + year : year, m, d);
    const t = exact(today.getUTCFullYear(), m, d);
    if (!t) return null;
    if (past ? t > today : t < today) return exact(today.getUTCFullYear() + (past ? -1 : 1), m, d);
    return t;
  };
  if (/^(christmas|xmas|bozica?)$/.test(s)) return yearly(11, 25);
  if (/^(new year'?s? eve|silvestrovo|stara godina)$/.test(s)) return yearly(11, 31);
  if (/^(new year'?s?( day)?|nova godina)$/.test(s)) return yearly(0, 1);

  const wd = /^[a-z]+$/.test(s) ? weekdayOf(s) : -1;
  if (wd >= 0) {
    const ahead = (wd - today.getUTCDay() + 7) % 7 || 7;
    return shift(past ? ahead - 7 || -7 : ahead);
  }

  let m = /^(\d{1,2})\. ?(\d{1,2})\.?(?: ?(\d{4}|\d{2})\.?)?$/.exec(s);
  if (m) return yearly(Number(m[2]) - 1, Number(m[1]), m[3] === undefined ? undefined : Number(m[3]));
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return exact(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = /^(\d{1,2})(?:\.|st|nd|rd|th)? ([a-z]+)\.?,?(?: (\d{4})\.?)?$/.exec(s) || null;
  if (m && monthOf(m[2]) >= 0) return yearly(monthOf(m[2]), Number(m[1]), m[3] === undefined ? undefined : Number(m[3]));
  m = /^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?,?(?: (\d{4}))?$/.exec(s);
  if (m && monthOf(m[1]) >= 0) return yearly(monthOf(m[1]), Number(m[2]), m[3] === undefined ? undefined : Number(m[3]));
  return null;
}

const SPAN = '(days?|dana?|weeks?|tjed[a-z]*|months?|mjesec[a-z]*|years?|godin[a-z]*)';

function addSpan(date, n, word) {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const d = date.getUTCDate();
  if (/^d/.test(word)) return day(y, m, d + n);
  if (/^(w|t)/.test(word)) return day(y, m, d + 7 * n);
  const months = /^m/.test(word) ? n : 12 * n;
  const last = day(y, m + months + 1, 0).getUTCDate(); // 31 January + 1 month is the last day of February
  return day(y, m + months, Math.min(d, last));
}

/** "days until 24.12." or "today + 30 days" -> { title, subtitle, copy }, or null when the text is not about a date. */
function dateAnswer(text, now = new Date()) {
  const s = fold(text).replace(/\s+/g, ' ').replace(/\s*\?$/, '').trim();
  if (!s || s.length > 60) return null;
  const today = todayOf(now);
  const shown = (date) => ({ title: formatDate(date), subtitle: `${relative(daysBetween(today, date))} · week ${isoWeek(date)}`, copy: formatDate(date) });

  if (/^(week|week number|which week|tjedan|broj tjedna|koji tjedan)$/.test(s)) {
    return { title: `Week ${isoWeek(today)}`, subtitle: formatDate(today), copy: String(isoWeek(today)) };
  }
  if (/^(date|datum|today'?s date)$/.test(s)) return shown(today);

  let m = /^(?:(?:how many |koliko )?(?:days?|dana) )?(until|till|to|since|from|do|od) (.+)$/.exec(s);
  if (m && (/^(until|till|since)$/.test(m[1]) || /(days?|dana) /.test(s))) {
    const since = /^(since|from|od)$/.test(m[1]);
    const date = parseDate(m[2], now, since);
    if (!date) return null;
    const n = daysBetween(today, date);
    return { title: `= ${plural(Math.abs(n), 'day')}`, subtitle: `${n < 0 ? 'since' : 'until'} ${formatDate(date)}`, copy: String(Math.abs(n)) };
  }

  m = new RegExp(`^(?:in|za) (\\d{1,5}) ${SPAN}$`).exec(s);
  if (m) return shown(addSpan(today, Number(m[1]), m[2]));
  m = new RegExp(`^(\\d{1,5}) ${SPAN} ago$`).exec(s) || new RegExp(`^prije (\\d{1,5}) ${SPAN}$`).exec(s);
  if (m) return shown(addSpan(today, -Number(m[1]), m[2]));
  m = new RegExp(`^(\\d{1,5}) ${SPAN} (from|after|before|nakon|poslije|prije) (.+)$`).exec(s);
  if (m) {
    const base = parseDate(m[4], now);
    return base ? shown(addSpan(base, /^(before|prije)$/.test(m[3]) ? -Number(m[1]) : Number(m[1]), m[2])) : null;
  }
  m = new RegExp(`^(.+?) ?([+-]) ?(\\d{1,5}) ?${SPAN}$`).exec(s);
  if (m) {
    const base = parseDate(m[1], now);
    return base ? shown(addSpan(base, m[2] === '-' ? -Number(m[3]) : Number(m[3]), m[4])) : null;
  }

  // A date on its own. A weekday or holiday name alone is more likely a file or a question, and "24.12" is a number.
  if (/^[a-z' ]+$/.test(s) && !/^(today|tomorrow|yesterday|danas|sutra|jucer)$/.test(s)) return null;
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
