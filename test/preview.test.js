'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { describe, firstLines, formatSize } = require('../src/preview');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spotlight-preview-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const write = (name, data) => { const p = path.join(dir, name); fs.writeFileSync(p, data); return p; };

test('sizes', () => {
  assert.strictEqual(formatSize(0), '0 bytes');
  assert.strictEqual(formatSize(1023), '1023 bytes');
  assert.strictEqual(formatSize(1536), '1.5 KB');
  assert.strictEqual(formatSize(250 * 1024 * 1024), '250 MB');
  assert.strictEqual(formatSize(3.25 * 1024 ** 3), '3.3 GB');
});

test('a short text file is shown whole', async () => {
  const p = write('notes.txt', '\ufeffPrvi red\r\n\tčaj i šećer\r\n\r\n');
  const got = await describe(p);
  assert.deepStrictEqual([got.ok, got.kind, got.text, got.more, got.name, got.where, got.details], [true, 'text', 'Prvi red\n  čaj i šećer', false, 'notes.txt', dir, 'TXT · 32 bytes']);
  assert.match(got.changed, /^\d{1,2}\.\d{1,2}\.\d{4}\. \d\d:\d\d$/);
});

test('a long text file shows its first lines only', async () => {
  const p = write('long.log', Array.from({ length: 5000 }, (_, i) => `line ${i} ${'x'.repeat(200)}`).join('\n'));
  const got = await describe(p);
  assert.strictEqual(got.kind, 'text');
  assert.strictEqual(got.more, true);
  const lines = got.text.split('\n');
  assert.ok(lines.length <= 14);
  assert.ok(lines.every((l) => l.length <= 141));
  assert.ok(lines[0].startsWith('line 0 '));
});

test('text encodings and files that only look like text', async () => {
  assert.strictEqual(firstLines(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('žuto\nplavo', 'utf16le')]), true).text, 'žuto\nplavo');
  const binary = await describe(write('fake.txt', Buffer.from([1, 2, 0, 3, 0, 0, 9])));
  assert.strictEqual(binary.kind, 'file');
  assert.strictEqual(binary.text, undefined);
  assert.strictEqual((await describe(write('empty.txt', ''))).kind, 'file');
});

test('other files get the picture from Windows, when there is one', async () => {
  const p = write('photo.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
  const asked = [];
  const got = await describe(p, { thumbnail: async (file) => { asked.push(file); return 'data:image/png;base64,AAAA'; } });
  assert.deepStrictEqual([got.kind, got.image, got.details, asked], ['file', 'data:image/png;base64,AAAA', 'JPG · 4 bytes', [p]]);
  const failed = await describe(p, { thumbnail: async () => { throw new Error('no handler'); } });
  assert.deepStrictEqual([failed.ok, failed.kind, failed.image], [true, 'file', undefined]);
});

test('a network path is never asked for a picture', async () => {
  let asked = 0;
  const got = await describe('\\\\spotlight-test-nowhere.invalid\\share\\x.pdf', { thumbnail: async () => { asked++; return 'x'; } });
  assert.strictEqual(asked, 0);
  assert.strictEqual(got.ok, false);
});

test('a folder lists its first entries, folders first', async () => {
  const folder = path.join(dir, 'Projekt');
  fs.mkdirSync(path.join(folder, 'Zadnje'), { recursive: true });
  for (let i = 1; i <= 14; i++) fs.writeFileSync(path.join(folder, `file ${i}.txt`), 'x');
  fs.writeFileSync(path.join(folder, 'desktop.ini'), 'x');
  const got = await describe(folder);
  assert.deepStrictEqual([got.kind, got.details, got.more, got.items.length], ['folder', '15 items', true, 12]);
  assert.deepStrictEqual(got.items.slice(0, 3), [{ name: 'Zadnje', dir: true }, { name: 'file 1.txt', dir: false }, { name: 'file 2.txt', dir: false }]);
  fs.mkdirSync(path.join(dir, 'Prazno'));
  assert.strictEqual((await describe(path.join(dir, 'Prazno'))).details, 'Empty folder');
});

test('a file that has gone', async () => {
  assert.deepStrictEqual(await describe(path.join(dir, 'nema.txt')), { ok: false, text: 'That file is no longer there.' });
});
