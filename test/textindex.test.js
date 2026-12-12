'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const doctext = require('../src/doctext');
const textindex = require('../src/textindex');

require('../src/lang').use(['en', 'hr']); // the tests below ask in English and Croatian

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spotlight-text-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** A small zip file, every second entry compressed, the way Office files are built. */
function zip(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  Object.entries(entries).forEach(([name, content], i) => {
    const data = Buffer.from(content, 'utf8');
    const packed = i % 2 ? data : zlib.deflateRawSync(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(i % 2 ? 0 : 8, 8);
    head.writeUInt32LE(zlib.crc32(data), 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(Buffer.byteLength(name), 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(i % 2 ? 0 : 8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(Buffer.byteLength(name), 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(head, Buffer.from(name), packed);
    central.push(entry, Buffer.from(name));
    offset += 30 + Buffer.byteLength(name) + packed.length;
  });
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** A one-page PDF saying `text`. */
function pdf(text) {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const write = (name, data) => { const p = path.join(dir, name); fs.writeFileSync(p, data); return p; };

test('zip files are unpacked', () => {
  const files = doctext.unzip(zip({ 'a.txt': 'prvi '.repeat(500), 'mapa/b.txt': 'drugi' }));
  assert.deepStrictEqual([...files.keys()], ['a.txt', 'mapa/b.txt']);
  assert.strictEqual(files.get('a.txt')().toString(), 'prvi '.repeat(500));
  assert.strictEqual(files.get('mapa/b.txt')().toString(), 'drugi');
  assert.throws(() => doctext.unzip(Buffer.from('this is not a zip file at all, just some text')));
});

test('Word, Excel, PowerPoint and OpenDocument text', async () => {
  const docx = write('ugovor.docx', zip({
    '[Content_Types].xml': '<Types/>',
    'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>Ugovor o najmu</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Otkazni rok </w:t></w:r><w:r><w:instrText>PAGE \\* MERGEFORMAT</w:instrText></w:r><w:r><w:t>iznosi 30 dana &amp; plaća se račun &#353;</w:t></w:r></w:p></w:body></w:document>',
    'word/footer1.xml': '<w:ftr><w:p><w:r><w:t>Stranica u podnožju</w:t></w:r></w:p></w:ftr>',
  }));
  assert.strictEqual(await doctext.extract(docx), 'Ugovor o najmu\nOtkazni rok iznosi 30 dana & plaća se račun š\nStranica u podnožju');

  const xlsx = write('cjenik.xlsx', zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Cjenik 2026" sheetId="1"/><sheet name="Kupci &amp; dobavljači" sheetId="2"/></sheets></workbook>',
    'xl/sharedStrings.xml': '<sst><si><t>Montaža</t></si><si><r><t>Mater</t></r><r><t>ijal</t></r></si></sst>',
  }));
  assert.strictEqual(await doctext.extract(xlsx), 'Cjenik 2026\nKupci & dobavljači\nMontaža\nMaterijal');

  const pptx = write('prezentacija.pptx', zip({
    'ppt/slides/slide10.xml': '<p:sld><a:p><a:r><a:t>Zadnji slajd</a:t></a:r></a:p></p:sld>',
    'ppt/slides/slide2.xml': '<p:sld><a:p><a:r><a:t>Drugi slajd</a:t></a:r></a:p></p:sld>',
    'ppt/slides/slide1.xml': '<p:sld><a:p><a:r><a:t>Prvi</a:t></a:r><a:r><a:t> slajd</a:t></a:r></a:p></p:sld>',
  }));
  assert.strictEqual(await doctext.extract(pptx), 'Prvi slajd\nDrugi slajd\nZadnji slajd');

  const odt = write('dopis.odt', zip({ 'content.xml': '<office:text><text:h>Naslov</text:h><text:p>Prvi odlomak</text:p></office:text>' }));
  assert.strictEqual(await doctext.extract(odt), 'Naslov\nPrvi odlomak');
});

test('PDF text', async () => {
  assert.strictEqual(await doctext.extract(write('notice.pdf', pdf('Notice period of 30 days'))), 'Notice period of 30 days');
  await assert.rejects(doctext.extract(write('broken.pdf', 'not a pdf')));
});

test('plain text, old encodings and things that are not documents', async () => {
  assert.strictEqual(await doctext.extract(write('a.txt', 'Prvi   red\r\n\r\n\r\n\tdrugi red  ')), 'Prvi red\ndrugi red');
  assert.strictEqual(await doctext.extract(write('stari.txt', Buffer.from([0x52, 0x61, 0xe8, 0x75, 0x6e, 0x20, 0x9a, 0x65, 0xe6, 0x65, 0x72]))), 'Račun šećer'); // windows-1250
  assert.strictEqual(await doctext.extract(write('binary.txt', Buffer.from([1, 0, 2, 0, 0]))), '');
  assert.strictEqual(await doctext.extract(write('empty.docx', '')), '');
  assert.strictEqual(await doctext.extract(write('program.exe', 'MZ')), '');
  await assert.rejects(doctext.extract(write('broken.docx', 'not a zip, but long enough to be looked at properly')));
});

test('requests become match expressions', () => {
  const all = (q) => textindex.buildMatch(q)?.all;
  assert.strictEqual(all('ponuda krov'), 'body : (("ponud"* OR "ponuđ"* OR "ponuda" OR "offer"* OR "quote"*) AND "krov"*)');
  assert.strictEqual(all('find the document that mentions krovište'), 'body : (("krovišt"* OR "krovište"))');
  assert.strictEqual(all('30 dana'), 'body : ("30" AND ("dan"* OR "đan"* OR "dana" OR "day"*))');
  assert.strictEqual(all('notice'), 'body : (("notic"* OR "notice" OR "otkaz"*))'); // the other language's word comes along
  assert.strictEqual(all('"otkazni rok" najam'), 'body : ("otkazni rok" AND "najam"*)');
  assert.strictEqual(all('građevina'), 'body : (("građevin"* OR "gradevin"* OR "građevina"))');
  assert.strictEqual(all('invoice'), 'body : (("invoic"* OR "invoice" OR "invoices"* OR "racun"* OR "faktur"*))');
  assert.strictEqual(all('the of a'), undefined);
  assert.strictEqual(all('weird" OR (brackets*'), 'body : (("weird"* OR "weirđ"*) AND "brackets"*)');
  assert.strictEqual(textindex.buildMatch('krov najam').any, 'body : ("krov"* OR "najam"*)');
});

test('the index finds documents by the words inside them', async () => {
  const texts = {
    'C:\\docs\\najam.docx': 'Ugovor o najmu poslovnog prostora. Otkazni rok iznosi 30 dana od dana primitka obavijesti.',
    'C:\\docs\\racun-014.pdf': 'Račun br. 014 za montažu i materijal. Plaćanje u roku od 300 dana nije moguće.',
    'C:\\docs\\gradnja.txt': 'Građevinska dozvola za objekt u Šibeniku izdana je u travnju.',
    'C:\\docs\\warranty.pdf': 'The warranty covers parts and labour for two years from the invoice date.',
    'C:\\docs\\scan.pdf': '',
  };
  const read = [];
  const index = textindex.open(':memory:', { extract: async (p) => { read.push(p); if (p.endsWith('bad.docx')) throw new Error('damaged zip file'); return texts[p]; } });
  const list = () => [...Object.keys(texts), 'C:\\docs\\bad.docx'].map((p) => ({ path: p, mtime: 1000 }));
  const found = (q) => index.search(q).hits.map((h) => path.win32.basename(h.path));

  assert.deepStrictEqual(await index.sync(list()), { added: 4, removed: 0, failed: 1, todo: 6, files: 6, readable: 4 });
  assert.deepStrictEqual(found('otkazni rok'), ['najam.docx']);
  assert.deepStrictEqual(found('otkaznog roka'), ['najam.docx']); // another form of the same words
  assert.deepStrictEqual(found('racun montaza'), ['racun-014.pdf']); // typed without accents
  assert.deepStrictEqual(found('RAČUN 014'), ['racun-014.pdf']);
  assert.deepStrictEqual(found('invoice').sort(), ['racun-014.pdf', 'warranty.pdf']); // the same thing in the other language
  assert.deepStrictEqual(found('gradevinska dozvola'), ['gradnja.txt']); // d for đ
  assert.deepStrictEqual(found('sibenik'), ['gradnja.txt']);
  assert.deepStrictEqual(found('30 dana'), ['najam.docx']); // 30 is not 300
  assert.deepStrictEqual(found('"rok iznosi 30"'), ['najam.docx']);
  assert.deepStrictEqual(found('"rok 30 iznosi"'), ['najam.docx']); // not written like that, so its words are looked for
  assert.strictEqual(index.search('"rok 31 iznosi"').partial, true); // no document has all three: the closest are offered
  assert.deepStrictEqual(found('which document mentions warranty'), ['warranty.pdf']);
  assert.deepStrictEqual(found('nepostojeca rijec'), []);
  assert.match(index.search('otkazni rok').hits[0].snippet, /Otkazni rok iznosi 30 dana/);
  assert.strictEqual(index.search('otkazni rok').hits[0].mtime, 1000);

  // no document has every word: the ones with the most are offered, and marked as such
  const partial = index.search('warranty otkazni zzzz');
  assert.strictEqual(partial.partial, true);
  assert.deepStrictEqual(partial.hits.map((h) => path.win32.basename(h.path)).sort(), ['najam.docx', 'warranty.pdf']);

  // nothing changed: nothing is read again, not even the file that failed
  read.length = 0;
  assert.deepStrictEqual(await index.sync(list()), { added: 0, removed: 0, failed: 0, todo: 0, files: 6, readable: 4 });
  assert.deepStrictEqual(read, []);

  // one changed, one gone
  texts['C:\\docs\\najam.docx'] = 'Novi ugovor bez tog roka, s jamstvom.';
  const next = list().filter((f) => !f.path.endsWith('warranty.pdf')).map((f) => (f.path.endsWith('najam.docx') ? { ...f, mtime: 2000 } : f));
  assert.deepStrictEqual(await index.sync(next), { added: 1, removed: 1, failed: 0, todo: 1, files: 5, readable: 3 });
  assert.deepStrictEqual(read, ['C:\\docs\\najam.docx']);
  assert.deepStrictEqual(found('otkazni'), []);
  assert.deepStrictEqual(found('jamstvo'), ['najam.docx']);
  assert.deepStrictEqual(found('labour'), []);
  index.close();
});

test('the index is kept on disk and read from real files', async () => {
  const db = path.join(dir, 'text-index.db');
  const file = write('ponuda.txt', 'Ponuda za krovište, rok isporuke četiri tjedna.');
  let index = textindex.open(db);
  assert.strictEqual((await index.sync([{ path: file, mtime: 5 }])).added, 1);
  index.close();
  index = textindex.open(db);
  assert.deepStrictEqual(index.search('kroviste isporuka').hits.map((h) => h.path), [file]);
  assert.deepStrictEqual(index.count(), { files: 1, readable: 1 });
  index.close();
  textindex.erase(db);
  assert.strictEqual(fs.existsSync(db), false);
});

test('a Word file with footnotes and numbered headers is read in full', async () => {
  const docx = write('fusnote.docx', zip({
    'word/document.xml': '<w:document><w:p><w:r><w:t>Glavni tekst</w:t></w:r></w:p></w:document>',
    'word/footnotes.xml': '<w:footnotes><w:p><w:r><w:t>Prva fusnota</w:t></w:r></w:p></w:footnotes>',
    'word/header2.xml': '<w:hdr><w:p><w:r><w:t>Zaglavlje dva</w:t></w:r></w:p></w:hdr>',
    'word/header1.xml': '<w:hdr><w:p><w:r><w:t>Zaglavlje jedan</w:t></w:r></w:p></w:hdr>',
    'word/endnotes.xml': '<w:endnotes><w:p><w:r><w:t>Završna bilješka</w:t></w:r></w:p></w:endnotes>',
  }));
  const text = await doctext.extract(docx);
  assert.ok(text.startsWith('Glavni tekst\n'));
  for (const part of ['Prva fusnota', 'Završna bilješka', 'Zaglavlje jedan\nZaglavlje dva']) assert.ok(text.includes(part), part);
});

test('log files are not documents', async () => {
  assert.strictEqual(doctext.TYPES.has('log'), false);
  assert.strictEqual(await doctext.extract(write('game.log', 'frame 1 ok')), '');
});

test('passages around words in a long document', () => {
  const filler = 'Opće odredbe ugovora bez posebnog značenja. '.repeat(60);
  const text = `${filler}Članak 9. Otkazni rok iznosi 90 dana od dana primitka obavijesti o otkazu. ${filler}Članak 14. Ukupan iznos naknade je 2.666,66 EUR mjesečno. ${filler}`;
  const notice = textindex.passages(text, 'otkaznog roka');
  assert.strictEqual(notice.length, 1);
  assert.match(notice[0], /^….*Otkazni rok iznosi 90 dana.*…$/s);
  assert.ok(notice[0].length < 1100);
  const both = textindex.passages(text, 'OTKAZNI iznos naknade');
  assert.strictEqual(both.length, 2);
  assert.match(both[0], /Otkazni rok/);
  assert.match(both[1], /Ukupan iznos naknade je 2\.666,66 EUR/);
  assert.deepStrictEqual(textindex.passages(text, 'jamstvo'), []);
  assert.deepStrictEqual(textindex.passages(text, ''), []);
  assert.deepStrictEqual(textindex.passages('Kratak tekst o građevini.', 'gradevina'), ['Kratak tekst o građevini.']);
  // many matches: only the best few passages, never the whole document
  assert.ok(textindex.passages(text, 'odredbe').length <= 5);
  assert.ok(textindex.passages(text, 'odredbe').every((p) => p.length <= 2401));
});

test('a request in English finds a Croatian document, and the other way round', async () => {
  const texts = {
    'C:\\docs\\prima.docx': 'Ugovor se može otkazati pisanom obavijesti, uz otkazni rok od 90 dana od dana primitka obavijesti o otkazu. Cijena usluge iznosi 2.666,66 EUR.',
    'C:\\docs\\web.docx': 'Svaka ugovorna strana može raskinuti ugovor pisanom obavijesti. Jamstvo traje dvije godine.',
    'C:\\docs\\terms.pdf': 'Either party may terminate with 30 days notice. The price of the service is fixed.',
  };
  const index = textindex.open(':memory:', { extract: async (p) => texts[p] });
  await index.sync(Object.keys(texts).map((p) => ({ path: p, mtime: 1 })));
  const found = (q) => { const r = index.search(q); return [r.hits.map((h) => path.win32.basename(h.path)).sort(), r.partial]; };
  assert.deepStrictEqual(found('90 day notice'), [['prima.docx'], false]);
  assert.deepStrictEqual(found('"90 day notice"'), [['prima.docx'], false]); // the phrase is nowhere, its words are
  assert.deepStrictEqual(found('"90 days"'), [['prima.docx'], false]);
  assert.deepStrictEqual(found('notice period'), [['prima.docx'], false]);
  assert.deepStrictEqual(found('contract termination'), [['web.docx'], false]);
  assert.deepStrictEqual(found('otkaz 30 dana'), [['terms.pdf'], false]);
  assert.deepStrictEqual(found('warranty years'), [['web.docx'], false]);
  assert.deepStrictEqual(found('cijena usluge'), [['prima.docx', 'terms.pdf'], false]);
  assert.deepStrictEqual(found('"otkazni rok od 90 dana"'), [['prima.docx'], false]);
  assert.deepStrictEqual(found('"nepostojeca fraza"'), [[], false]);
  index.close();
});

test('Word and PDF documents rank above plain text files with the same words', async () => {
  const body = 'Otkazni rok od 90 dana vrijedi za obje strane.';
  const index = textindex.open(':memory:', { extract: async () => body });
  await index.sync(['C:\\d\\README.md', 'C:\\d\\notes.TXT', 'C:\\d\\ugovor.docx', 'C:\\d\\ugovor.pdf'].map((p) => ({ path: p, mtime: 1 })));
  const order = index.search('otkazni rok').hits.map((h) => path.win32.extname(h.path).toLowerCase());
  assert.deepStrictEqual(order.slice(0, 2).sort(), ['.docx', '.pdf']);
  assert.deepStrictEqual(order.slice(2).sort(), ['.md', '.txt']);
  index.close();
});
