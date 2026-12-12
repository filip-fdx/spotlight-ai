'use strict';
/**
 * English. The pattern for every language file: all words in lower case with accents left out.
 * See index.js for how the parts are used.
 */
module.exports = {
  name: 'English',

  // January first; Sunday first. With `stems` unset, a word matches when it is the start of the name ("sept", "fri").
  months: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
  weekdays: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],

  // Words of a request rather than of a file name ("open the invoice"): ignored when searching names.
  filler: ['open', 'find', 'show', 'get', 'please', 'the', 'for', 'from', 'and', 'with', 'file', 'files', 'folder', 'document', 'that', 'this', 'mine'],
  // Ignored as well when searching inside documents ("which contract mentions ...").
  fillerText: ['documents', 'which', 'where', 'about', 'mentions', 'mentioning', 'says', 'contains', 'containing', 'has', 'text'],

  // Word endings cut in document search so other forms of a word are found. A final vowel is always cut.
  endings: [],
  // Letters the search index does not fold by itself, as [plain, special].
  letters: [],

  // Kinds of document, as beginnings of words. The keys are the same in every language file, which is how
  // "invoice" finds a folder called "Računi" or "Rechnungen".
  documents: {
    invoice: ['invoice', 'invoices'],
    contract: ['contract', 'contracts'],
    offer: ['offer', 'quote'],
    specification: ['specification', 'spec'],
    picture: ['picture', 'pictures', 'photo', 'photos'],
    report: ['report'],
  },
  // Everyday contract and business words, used only when searching inside documents.
  terms: {
    notice: ['notice'],
    cancel: ['cancel'],
    terminate: ['terminat'],
    day: ['day'],
    week: ['week'],
    month: ['month'],
    year: ['year'],
    deadline: ['deadline'],
    period: ['period'],
    payment: ['pay'],
    price: ['price'],
    amount: ['amount'],
    total: ['total'],
    tax: ['tax', 'vat'],
    warranty: ['warranty', 'guarantee'],
    delivery: ['deliver'],
    customer: ['customer', 'client', 'buyer'],
    supplier: ['supplier', 'vendor', 'provider'],
    agreement: ['agreement', 'contract'],
    service: ['service'],
    penalty: ['penalt'],
    interest: ['interest'],
    increase: ['increase'],
    discount: ['discount'],
    signature: ['signature', 'signed'],
    address: ['address'],
    employee: ['employee', 'worker'],
    salary: ['salary', 'wage'],
  },

  // Other spellings of units, by the symbol in src/quick.js. The English names are in that table already.
  units: {},
  // The word between the two units: "5 km to miles".
  convert: ['to', 'in', 'into', 'as'],

  // Date words for the instant answers. Entries are regular-expression text, so "days?" covers day and days.
  dates: {
    today: ['today', 'now'],
    tomorrow: ['tomorrow'],
    yesterday: ['yesterday'],
    holidays: [['christmas|xmas', 11, 25], ["new year'?s? eve", 11, 31], ["new year'?s?( day)?", 0, 1]], // [words, month 0-11, day]
    weekAsk: ['week', 'week number', 'which week'],
    dateAsk: ['date', "today'?s date"],
    howMany: ['how many'],
    days: ['days?'],
    until: ['until', 'till'], // enough on their own: "until christmas"
    untilWeak: ['to'], // only after "days": "days to christmas"
    since: ['since'],
    sinceWeak: ['from'],
    spans: { day: ['days?'], week: ['weeks?'], month: ['months?'], year: ['years?'] },
    inWord: ['in'], // "in 2 weeks"
    agoAfter: ['ago'], // "10 days ago"
    agoBefore: [], // for languages that say it first: "prije 10 dana"
    after: ['from', 'after'], // "3 days after 1.5."
    before: ['before'],
  },

  // What the speech model writes when it hears only noise.
  silence: ['you', 'thank you', 'thanks', 'thanks for watching', 'bye'],
};
