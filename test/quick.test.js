'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { convert, dateAnswer, settingsPages, isoWeek } = require('../src/quick');

require('../src/lang').use(['en', 'hr']); // the tests below ask in English and Croatian

const NOW = new Date(2026, 11, 12, 15, 30); // Saturday 12 December 2026

test('unit conversions', () => {
  const cases = {
    '5 km to miles': '= 3.10686 mi',
    '5km in mi': '= 3.10686 mi',
    '100 f to c': '= 37.7778 °C',
    '100°F in celsius': '= 37.7778 °C',
    '-40 c to f': '= -40 °F',
    '0 c to k': '= 273.15 K',
    '2,5 kg u lb': '= 5.51156 lb',
    '1,500 m to km': '= 1.5 km',
    '6 feet to cm': '= 182.88 cm',
    '5 in in cm': '= 12.7 cm',
    '12 cm in in': '= 4.72441 in',
    '90 min to h': '= 1.5 h',
    '1 gb to mb': '= 1,024 MB',
    '100 km/h to mph': '= 62.1371 mph',
    '100 km per hour to mph': '= 62.1371 mph',
    '150 ks to kw': '= 110.325 kW',
    '2 cups to ml': '= 473.176 ml',
    '70 m2 to sq ft': '= 753.474 ft²',
    '3 milje u km': '= 4.82803 km',
    '500 kcal to kj': '= 2,092 kJ',
  };
  for (const [text, title] of Object.entries(cases)) assert.strictEqual(convert(text)?.title, title, text);
  assert.strictEqual(convert('5 km to miles').copy, '3.10686');
});

test('text that is not a conversion', () => {
  for (const text of ['5 km to kg', '5 km', 'km to miles', '5 apples to oranges', 'open 5 files in word', '3 to 4', 'convert this to pdf']) {
    assert.strictEqual(convert(text), null, text);
  }
});

test('dates', () => {
  const cases = {
    today: ['Saturday, 12 December 2026', 'today · week 50'],
    danas: ['Saturday, 12 December 2026', 'today · week 50'],
    sutra: ['Sunday, 13 December 2026', 'tomorrow · week 50'],
    week: ['Week 50', 'Saturday, 12 December 2026'],
    'days until 24.12.': ['= 12 days', 'until Thursday, 24 December 2026'],
    'days until 24.12': ['= 12 days', 'until Thursday, 24 December 2026'],
    'koliko dana do 24.12.': ['= 12 days', 'until Thursday, 24 December 2026'],
    'until christmas': ['= 13 days', 'until Friday, 25 December 2026'],
    'dana do bozica': ['= 13 days', 'until Friday, 25 December 2026'],
    'dana do božić': ['= 13 days', 'until Friday, 25 December 2026'],
    'days until 1.1.': ['= 20 days', 'until Friday, 1 January 2027'],
    'days since 1.1.': ['= 345 days', 'since Thursday, 1 January 2026'],
    'days until friday': ['= 6 days', 'until Friday, 18 December 2026'],
    'days until saturday': ['= 7 days', 'until Saturday, 19 December 2026'],
    'days until 13.12.': ['= 1 day', 'until Sunday, 13 December 2026'],
    'until 2027-03-01': ['= 79 days', 'until Monday, 1 March 2027'],
    'today + 30 days': ['Monday, 11 January 2027', 'in 30 days · week 2'],
    'in 2 weeks': ['Saturday, 26 December 2026', 'in 14 days · week 52'],
    'za 3 dana': ['Tuesday, 15 December 2026', 'in 3 days · week 51'],
    '10 days ago': ['Wednesday, 2 December 2026', '10 days ago · week 49'],
    'prije 2 tjedna': ['Saturday, 28 November 2026', '14 days ago · week 48'],
    '31.1.2027 + 1 month': ['Sunday, 28 February 2027', 'in 78 days · week 8'],
    '24.12. - 10 days': ['Monday, 14 December 2026', 'in 2 days · week 51'],
    '90 days from now': ['Friday, 12 March 2027', 'in 90 days · week 10'],
    '2 weeks before christmas': ['Friday, 11 December 2026', 'yesterday · week 50'],
    '24.12.2026': ['Thursday, 24 December 2026', 'in 12 days · week 52'],
    '24. prosinca': ['Thursday, 24 December 2026', 'in 12 days · week 52'],
    '5 may 2027': ['Wednesday, 5 May 2027', 'in 144 days · week 18'],
    'march 3': ['Wednesday, 3 March 2027', 'in 81 days · week 9'],
  };
  for (const [text, want] of Object.entries(cases)) {
    const got = dateAnswer(text, NOW);
    assert.deepStrictEqual(got && [got.title, got.subtitle], want, text);
  }
  assert.strictEqual(dateAnswer('days until 24.12.', NOW).copy, '12');
});

test('text that is not a date', () => {
  for (const text of ['24.12', 'friday', 'christmas', 'petak', '31.2.2027', 'until further notice', 'to do list', 'do homework', 'report + 3 pages', '5 mayo', 'what day is it', 'since when']) {
    assert.strictEqual(dateAnswer(text, NOW), null, text);
  }
});

test('ISO week numbers at the turn of the year', () => {
  const week = (y, m, d) => isoWeek(new Date(Date.UTC(y, m, d)));
  assert.strictEqual(week(2026, 11, 31), 53);
  assert.strictEqual(week(2027, 0, 3), 53);
  assert.strictEqual(week(2027, 0, 4), 1);
  assert.strictEqual(week(2024, 11, 30), 1);
  assert.strictEqual(week(2021, 0, 1), 53);
});

test('Windows Settings pages', () => {
  const first = (q) => settingsPages(q)[0];
  assert.deepStrictEqual(first('bluetooth'), { title: 'Bluetooth', target: 'ms-settings:bluetooth', score: 104 });
  assert.strictEqual(first('sound settings').target, 'ms-settings:sound');
  assert.strictEqual(first('zvuk').target, 'ms-settings:sound');
  assert.strictEqual(first('Wi-Fi').target, 'ms-settings:network-wifi');
  assert.strictEqual(first('windows update').target, 'ms-settings:windowsupdate');
  assert.strictEqual(first('blue').score, 84); // a beginning is a weaker match than the whole name
  assert.ok(first('display settings').score > first('display').score);
  for (const q of ['settings', 'so', 'spotify', 'quarterly report']) assert.deepStrictEqual(settingsPages(q), [], q);
  for (const page of settingsPages('s', 99).concat(settingsPages('network'))) assert.match(page.target, /^ms-settings:[a-z-]+$/);
});
