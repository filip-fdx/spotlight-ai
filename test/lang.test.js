'use strict';
const test = require('node:test');
const assert = require('node:assert');
const lang = require('../src/lang');
const { convert, dateAnswer } = require('../src/quick');
const textindex = require('../src/textindex');

const NOW = new Date(2026, 5, 10); // Wednesday 10 June 2026
const using = (codes, run) => { lang.use(codes); try { run(); } finally { lang.use(['en', 'hr']); } };
const KEYS = ['today', 'tomorrow', 'yesterday', 'weekAsk', 'dateAsk', 'howMany', 'days', 'until', 'untilWeak', 'since', 'sinceWeak', 'inWord', 'agoAfter', 'agoBefore', 'after', 'before'];

test('every language file has every part, in lower case without accents', () => {
  const english = lang.FILES.en;
  for (const [code, file] of Object.entries(lang.FILES)) {
    const where = `${code}.js`;
    assert.ok(file.name, where);
    assert.strictEqual(file.months.length, 12, `${where} months`);
    assert.strictEqual(file.weekdays.length, 7, `${where} weekdays`);
    for (const key of ['filler', 'fillerText', 'endings', 'letters', 'convert', 'silence']) assert.ok(Array.isArray(file[key]), `${where} ${key}`);
    // the same kinds of document and contract words in every language, or the languages cannot find each other's words
    assert.deepStrictEqual(Object.keys(file.documents).sort(), Object.keys(english.documents).sort(), `${where} documents`);
    assert.deepStrictEqual(Object.keys(file.terms).sort(), Object.keys(english.terms).sort(), `${where} terms`);
    for (const key of KEYS) assert.ok(Array.isArray(file.dates[key]), `${where} dates.${key}`);
    for (const kind of ['day', 'week', 'month', 'year']) assert.ok(file.dates.spans[kind].length, `${where} dates.spans.${kind}`);
    assert.ok(file.dates.holidays.every(([names, month, day]) => typeof names === 'string' && month >= 0 && month < 12 && day >= 1 && day <= 31), `${where} holidays`);

    const plain = (word) => word === word.toLowerCase() && word === word.normalize('NFD').replace(/\p{M}+/gu, '');
    const everyWord = [
      ...file.months, ...file.weekdays.filter((d) => typeof d === 'string'), ...file.filler, ...file.fillerText, ...file.endings,
      ...Object.values(file.documents).flat(), ...Object.values(file.terms).flat(), ...Object.values(file.units), ...file.convert, ...file.silence,
      ...KEYS.flatMap((key) => file.dates[key]), ...file.dates.holidays.map((h) => h[0]),
    ];
    for (const word of everyWord) assert.ok(plain(word), `${where}: "${word}" must be lower case without accents`);
  }
});

test('every language loads alone and together with the others', () => {
  for (const code of Object.keys(lang.FILES)) {
    using([code], () => {
      assert.deepStrictEqual(lang.active(), [code]);
      assert.ok(convert('5 km = m'), code); // builds the unit and date words; an unknown unit symbol in a file throws here
      assert.strictEqual(dateAnswer('2026-12-24', NOW).title, 'Thursday, 24 December 2026', code);
    });
  }
  using(Object.keys(lang.FILES), () => assert.strictEqual(convert('5 km to miles').title, '= 3.10686 mi'));
});

test('codes without a word file are ignored, and English is the fallback', () => {
  using(['ja', 'de'], () => assert.deepStrictEqual(lang.active(), ['de']));
  using(['ja'], () => assert.deepStrictEqual(lang.active(), ['en']));
  using([], () => assert.deepStrictEqual(lang.active(), ['en']));
});

test('a language that is not chosen does not apply', () => {
  using(['en'], () => {
    assert.strictEqual(convert('2,5 kg u lb'), null);
    assert.strictEqual(dateAnswer('za 5 dana', NOW), null);
    assert.strictEqual(lang.monthOf('listopad'), -1);
    assert.deepStrictEqual(lang.alternatives('invoice'), ['invoices']);
  });
});

test('months and weekdays', () => {
  using(['en', 'de', 'es', 'fr', 'it', 'hr'], () => {
    for (const [word, month] of [['october', 9], ['oct', 9], ['oktober', 9], ['octubre', 9], ['octobre', 9], ['ottobre', 9], ['listopada', 9], ['marz', 2], ['aout', 7], ['gennaio', 0], ['diciembre', 11]]) {
      assert.strictEqual(lang.monthOf(word), month, word);
    }
    for (const [word, weekday] of [['friday', 5], ['freitag', 5], ['viernes', 5], ['vendredi', 5], ['venerdi', 5], ['petak', 5], ['sonntag', 0]]) {
      assert.strictEqual(lang.weekdayOf(word), weekday, word);
    }
    assert.strictEqual(lang.monthOf('zebra'), -1);
  });
});

test('units in other languages', () => {
  using(['en', 'de'], () => {
    assert.strictEqual(convert('3 stunden in minuten').title, '= 180 min');
    assert.strictEqual(convert('10 zoll in cm').title, '= 25.4 cm');
    assert.strictEqual(convert('2 wochen in tage').title, '= 14 d');
  });
  using(['en', 'es'], () => {
    assert.strictEqual(convert('5 kilometros a millas').title, '= 3.10686 mi');
    assert.strictEqual(convert('2 horas en minutos').title, '= 120 min');
  });
  using(['en', 'fr'], () => {
    assert.strictEqual(convert('2 heures en minutes').title, '= 120 min');
    assert.strictEqual(convert('3 pouces en cm').title, '= 7.62 cm');
  });
  using(['en', 'it'], () => {
    assert.strictEqual(convert('5 chilometri in miglia').title, '= 3.10686 mi');
    assert.strictEqual(convert('2 ore in minuti').title, '= 120 min');
  });
  using(['en', 'hr'], () => assert.strictEqual(convert('2,5 kg u lb').title, '= 5.51156 lb'));
});

test('dates in other languages', () => {
  const title = (text) => { const answer = dateAnswer(text, NOW); return answer ? answer.title : null; };
  using(['en', 'de'], () => {
    assert.strictEqual(title('in 2 wochen'), 'Wednesday, 24 June 2026');
    assert.strictEqual(title('vor 10 tagen'), 'Sunday, 31 May 2026');
    assert.strictEqual(title('tage bis weihnachten'), '= 198 days');
    assert.strictEqual(title('bis weihnachten'), '= 198 days');
    assert.strictEqual(title('heute + 30 tage'), 'Friday, 10 July 2026');
    assert.strictEqual(title('24. Dezember 2026'), 'Thursday, 24 December 2026');
    assert.strictEqual(title('3 tage nach 1.7.'), 'Saturday, 4 July 2026');
    assert.strictEqual(title('kalenderwoche'), 'Week 24');
  });
  using(['en', 'es'], () => {
    assert.strictEqual(title('en 2 semanas'), 'Wednesday, 24 June 2026');
    assert.strictEqual(title('hace 10 días'), 'Sunday, 31 May 2026');
    assert.strictEqual(title('días hasta navidad'), '= 198 days');
    assert.strictEqual(title('24 de diciembre de 2026'), 'Thursday, 24 December 2026');
    assert.strictEqual(title('mañana'), 'Thursday, 11 June 2026');
  });
  using(['en', 'fr'], () => {
    assert.strictEqual(title('dans 2 semaines'), 'Wednesday, 24 June 2026');
    assert.strictEqual(title('il y a 10 jours'), 'Sunday, 31 May 2026');
    assert.strictEqual(title("jours jusqu'à noël"), '= 198 days');
    assert.strictEqual(title('24 décembre 2026'), 'Thursday, 24 December 2026');
    assert.strictEqual(title("aujourd'hui + 1 mois"), 'Friday, 10 July 2026');
  });
  using(['en', 'it'], () => {
    assert.strictEqual(title('tra 2 settimane'), 'Wednesday, 24 June 2026');
    assert.strictEqual(title('10 giorni fa'), 'Sunday, 31 May 2026');
    assert.strictEqual(title('giorni a natale'), '= 198 days');
    assert.strictEqual(title('24 dicembre 2026'), 'Thursday, 24 December 2026');
    assert.strictEqual(title('oggi + 1 anno'), 'Thursday, 10 June 2027');
  });
});

test('document search: other names and other forms of a word', () => {
  using(['en', 'de'], () => {
    assert.deepStrictEqual(lang.alternatives('invoice'), ['invoices', 'rechnung']);
    assert.ok(lang.otherWords('kundigung').includes('notice'));
    const match = textindex.buildMatch('notice period').all;
    assert.ok(match.includes('"kundigung"*') && match.includes('"frist"*'), match);
    assert.strictEqual(lang.stem('rechnungen'), 'rechnung');
    assert.ok(!textindex.buildMatch('welche rechnung').all.includes('welche'));
  });
  using(['en', 'es'], () => {
    assert.ok(lang.otherWords('contract').includes('contrato'));
    assert.strictEqual(lang.stem('contratos'), 'contrat');
  });
  using(['en', 'fr'], () => assert.ok(lang.otherWords('facture').includes('invoice')));
  using(['en', 'it'], () => assert.ok(lang.otherWords('fattura').includes('invoice')));
  using(['en', 'hr'], () => assert.deepStrictEqual(lang.variants('dodatak').sort(), ['dodatak', 'dođatak', 'đodatak', 'đođatak'].sort()));
});

test('what the speech model says for silence', () => {
  using(['en', 'hr', 'de'], () => {
    for (const text of ['Thank you.', 'you', 'Hvala!', 'Hvala što pratite.', 'Titlovi i prijevod', 'Vielen Dank.', 'Untertitel der Amara.org-Community']) assert.ok(lang.isSilence(text), text);
    for (const text of ['Thank you for the report, now open it', 'hvala ti, otvori racun', 'Gracias.']) assert.ok(!lang.isSilence(text), text);
  });
  using(['es', 'fr', 'it'], () => {
    for (const text of ['¡Gracias!', 'Merci.', 'Grazie a tutti.', 'Sous-titres réalisés par la communauté']) assert.ok(lang.isSilence(text), text);
  });
});
