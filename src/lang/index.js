'use strict';
/**
 * Everything the app knows about a language lives in one file per language in this folder (en.js,
 * hr.js, ...): month and weekday names, small words to ignore, word endings, everyday document and
 * contract words, unit and date words, and the phrases the speech model invents from silence.
 *
 * The `languages` setting says which ones the user works in. `use()` combines those files, and the
 * search, instant-answer and voice code ask this module instead of holding word lists themselves.
 * To add a language: copy en.js, translate the words (lower case, accents left out), and add the
 * file to FILES below. test/lang.test.js checks every file has the right shape.
 *
 * Nothing here needs Electron. Each process (the app, the text-index process) calls use() itself.
 */

const FILES = {
  en: require('./en'),
  hr: require('./hr'),
  de: require('./de'),
  es: require('./es'),
  fr: require('./fr'),
  it: require('./it'),
};

const escape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/đ/g, 'd');

let state = null;
let version = 0;

/** Choose the languages. Codes without a file are ignored here (voice can still use them). */
function use(codes) {
  const wanted = [...new Set((Array.isArray(codes) ? codes : []).map((c) => String(c).toLowerCase().slice(0, 2)))].filter((c) => FILES[c]);
  const list = wanted.length ? wanted : ['en'];
  const files = list.map((c) => FILES[c]);
  const all = (pick) => files.flatMap((f) => pick(f) || []);

  // concept -> every active language's words for it, in the order of the languages
  const groups = (key) => {
    const byConcept = new Map();
    for (const f of files) for (const [concept, words] of Object.entries(f[key] || {})) byConcept.set(concept, [...(byConcept.get(concept) || []), ...words]);
    return [...byConcept.values()].map((words) => [...new Set(words)]);
  };

  const endings = [...new Set(all((f) => f.endings))].sort((a, b) => b.length - a.length);
  const dates = {};
  for (const key of ['today', 'tomorrow', 'yesterday', 'weekAsk', 'dateAsk', 'howMany', 'days', 'until', 'untilWeak', 'since', 'sinceWeak', 'inWord', 'agoAfter', 'agoBefore', 'after', 'before']) {
    dates[key] = [...new Set(all((f) => (f.dates || {})[key]))];
  }
  dates.spans = {};
  for (const kind of ['day', 'week', 'month', 'year']) dates.spans[kind] = [...new Set(all((f) => ((f.dates || {}).spans || {})[kind]))];
  dates.holidays = all((f) => (f.dates || {}).holidays);

  state = {
    codes: list,
    files,
    fillerNames: new Set(all((f) => f.filler)),
    fillerText: new Set([...all((f) => f.filler), ...all((f) => f.fillerText)]),
    endings: endings.length ? new RegExp(`(${endings.map(escape).join('|')})$`) : null,
    letters: all((f) => f.letters),
    documents: groups('documents'),
    terms: groups('terms'),
    units: files.flatMap((f) => Object.entries(f.units || {})),
    connectors: [...new Set(all((f) => f.convert))],
    dates,
    silence: new RegExp(`^(${[...new Set(all((f) => f.silence))].join('|')})$`),
  };
  version++;
  return list;
}

const current = () => state || (use(['en']), state);

/** A month or weekday name matches when the word is the start of it ("sept"), or for a stem when the word starts with it ("lipnja"). */
function nameIndex(lists, word) {
  for (const file of current().files) {
    const names = lists(file);
    const at = names.findIndex((name) => (name instanceof RegExp ? name.test(word) : file.stems ? word.startsWith(name) : word.length >= 3 && name.startsWith(word)));
    if (at >= 0) return at;
  }
  return -1;
}

/** Which month (0-11) a word names in one of the user's languages, or -1. */
const monthOf = (word) => (word.length < 3 ? -1 : nameIndex((f) => f.months, word));
/** Which weekday (0 = Sunday) a word names, or -1. */
const weekdayOf = (word) => nameIndex((f) => f.weekdays, word);
/** How a month is written in file names, one spelling per language. */
const monthSpellings = (month) => [...new Set(current().files.map((f) => f.months[month]))];

const prefixed = (word, groupList) => {
  const found = new Set();
  for (const group of groupList) {
    if (group.some((x) => word.startsWith(x))) for (const x of group) if (!word.startsWith(x)) found.add(x);
  }
  return [...found];
};
/** Other everyday names for a kind of document (invoice, račun, faktura), as beginnings of words. */
const alternatives = (word) => prefixed(word, current().documents);
/** The same, plus everyday contract and business words: what a word is called in the user's other languages. */
const otherWords = (word) => [...new Set([...alternatives(word), ...prefixed(word, current().terms)])];

/** The beginning a word shares with its other forms: a common ending or a final vowel is dropped, as long as three letters are left. */
function stem(word) {
  const { endings } = current();
  const cut = endings && word.length >= 5 ? word.replace(endings, '') : word;
  if (cut !== word && cut.length >= 3) return cut;
  return word.length >= 4 ? word.replace(/[aeiou]$/, '') : word;
}

/** Letters the search index does not fold (đ for d): the word with each of them written both ways. */
function variants(word) {
  const out = new Set([word]);
  for (const [plain, special] of current().letters) {
    for (const base of [...out]) {
      const spots = [...base].map((c, i) => (c === plain || c === special ? i : -1)).filter((i) => i >= 0).slice(0, 3);
      for (let mask = 0; mask < 1 << spots.length; mask++) {
        const chars = [...base];
        spots.forEach((at, bit) => { chars[at] = mask & (1 << bit) ? special : plain; });
        out.add(chars.join(''));
      }
    }
  }
  return [...out];
}

/** Is this all the speech model heard? Given noise instead of speech it answers with one of a few stock phrases. */
const isSilence = (text) => current().silence.test(fold(text).replace(/^[\s¡¿]+|[\s.!?…]+$/g, ''));

module.exports = {
  use,
  active: () => [...current().codes],
  available: () => Object.entries(FILES).map(([code, file]) => ({ code, name: file.name })),
  has: (code) => !!FILES[String(code).toLowerCase().slice(0, 2)],
  version: () => (current(), version),
  isFiller: (word, inText) => (inText ? current().fillerText : current().fillerNames).has(word),
  units: () => current().units,
  connectors: () => current().connectors,
  dates: () => current().dates,
  monthOf, weekdayOf, monthSpellings, alternatives, otherWords, stem, variants, isSilence, fold,
  FILES,
};
