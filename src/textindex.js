'use strict';
/**
 * The text index: the words inside the user's documents, so "the contract that mentions a 30 day
 * notice" can be found. It is a full-text table (SQLite FTS5, which ships inside Electron) in the
 * app's data folder. Accents are ignored when matching, so "racun" finds "račun".
 *
 * This file is the index itself and has no Electron in it (see test/textindex.test.js). It runs
 * in a process of its own (textindex-child.js), started and spoken to by textsearch.js.
 */
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const doctext = require('./doctext');
const { alternatives } = require('./fileindex');

const VERSION = 2; // raising it rebuilds the index from scratch on the next start
const MAX_WORDS = 8;
// Words of the request rather than of the document.
const FILLER = new Set(['open', 'find', 'show', 'get', 'please', 'the', 'for', 'from', 'and', 'with', 'file', 'files', 'folder', 'document', 'documents', 'that', 'this', 'mine', 'which', 'where', 'about', 'mentions', 'mentioning', 'says', 'contains', 'containing', 'has', 'text', 'koji', 'koja', 'koje', 'gdje', 'spominje', 'sadrzi', 'dokument']);

// Everyday contract and business words in English and Croatian (beginnings of words, accents left out). A request in
// one language then finds a document written in the other: "90 day notice" finds "otkazni rok od 90 dana".
const BOTH_LANGUAGES = [
  ['notice', 'otkaz'], ['cancel', 'otkaz', 'storn'], ['terminat', 'rask'], ['day', 'dan'], ['week', 'tjed'], ['month', 'mjesec'], ['year', 'godin'],
  ['deadline', 'rok'], ['period', 'razdoblj', 'rok'], ['pay', 'placanj', 'uplat', 'isplat'], ['price', 'cijen'], ['amount', 'iznos'], ['total', 'ukup'],
  ['tax', 'vat', 'porez', 'pdv'], ['warranty', 'guarantee', 'jamstv', 'garancij'], ['deliver', 'isporuk', 'dostav'],
  ['customer', 'client', 'buyer', 'kupac', 'kupc', 'klijent', 'narucitelj'], ['supplier', 'vendor', 'provider', 'dobavljac', 'izvodac', 'pruzatelj'],
  ['agreement', 'contract', 'ugovor'], ['service', 'uslug'], ['penalt', 'kazn', 'penal'], ['interest', 'kamat'], ['increase', 'povecanj', 'uvecanj'],
  ['discount', 'popust', 'rabat'], ['signature', 'signed', 'potpis'], ['address', 'adres'], ['employee', 'worker', 'zaposlenik', 'radnik'], ['salary', 'wage', 'plac', 'placa'],
];

/** What a word is called in the other language, and its other everyday names (invoice, račun, faktura). */
function otherWords(plain) {
  const found = new Set(alternatives(plain));
  for (const group of BOTH_LANGUAGES) {
    if (group.some((x) => plain.startsWith(x))) for (const x of group) if (!plain.startsWith(x)) found.add(x);
  }
  return [...found];
}

/** "gradjevina" style spellings aside, đ is the one Croatian letter the tokenizer does not fold: try both d and đ. */
function dVariants(word) {
  const spots = [...word].map((c, i) => (c === 'd' || c === 'đ' ? i : -1)).filter((i) => i >= 0).slice(0, 3);
  const out = new Set([word]);
  for (let mask = 0; mask < 1 << spots.length; mask++) {
    const chars = [...word];
    spots.forEach((at, bit) => { chars[at] = mask & (1 << bit) ? 'đ' : 'd'; });
    out.add(chars.join(''));
  }
  return [...out];
}

/**
 * The beginning a word shares with its other forms, so "otkaznog roka" finds "otkazni rok": a common Croatian
 * ending or a final vowel is dropped, as long as three letters are left.
 */
function stem(word) {
  const cut = word.length >= 5 ? word.replace(/(ima|ama|og|eg|om|em|im|ih|oj)$/, '') : word;
  if (cut !== word && cut.length >= 3) return cut;
  return word.length >= 4 ? word.replace(/[aeiou]$/, '') : word;
}

const foldChar = (c) => { const f = c.toLowerCase().normalize('NFD')[0] || c; return f === 'đ' ? 'd' : f; };

/**
 * The parts of a document around certain words, for reading a long document without all of it.
 * @returns {string[]} up to `max` passages in the order they appear, the ones with the most of the words kept
 */
function passages(text, find, { around = 450, max = 5 } = {}) {
  const folded = Array.from({ length: text.length }, (_, i) => foldChar(text[i])).join(''); // same length as the text
  const words = [...new Set((String(find || '').match(/[\p{L}\p{N}]+/gu) || []).map((w) => [...w].map(foldChar).join('')).filter((w) => w.length >= 2))]
    .map((w) => (/^\d+$/.test(w) ? w : stem(w))).slice(0, MAX_WORDS);
  const spots = [];
  words.forEach((word, which) => {
    for (let at = folded.indexOf(word), n = 0; at >= 0 && n < 60; at = folded.indexOf(word, at + word.length), n++) spots.push({ at, which });
  });
  spots.sort((a, b) => a.at - b.at);
  const windows = [];
  for (const spot of spots) {
    const last = windows[windows.length - 1];
    if (last && spot.at - around <= last.end) { last.end = spot.at + around; last.words.add(spot.which); }
    else windows.push({ start: spot.at - around, end: spot.at + around, words: new Set([spot.which]) });
  }
  const best = [...windows].sort((a, b) => b.words.size - a.words.size || a.start - b.start).slice(0, max).sort((a, b) => a.start - b.start);
  return best.map((w) => {
    const start = Math.max(0, w.start);
    const end = Math.min(text.length, w.end, start + 2400);
    let part = text.slice(start, end);
    if (start > 0) part = '…' + part.replace(/^\S*\s/, '');
    if (end < text.length) part = part.replace(/\s\S*$/, '') + '…';
    return part.trim();
  });
}

/**
 * Turn a request into FTS5 match expressions.
 * @returns {{all: string, any: string, words: number} | null} `all` needs every word, `any` ranks by how many are there.
 */
function buildMatch(query) {
  const text = String(query || '').toLowerCase().slice(0, 300);
  const groups = [];
  // "…" keeps words together, exactly as written
  const rest = text.replace(/"([^"]+)"/g, (_whole, phrase) => {
    const words = phrase.match(/[\p{L}\p{N}]+/gu);
    if (words) groups.push(`"${words.join(' ')}"`);
    return ' ';
  });
  for (const word of new Set(rest.match(/[\p{L}\p{N}]+/gu) || [])) {
    if (groups.length >= MAX_WORDS) break;
    if (/^\d+$/.test(word)) { groups.push(`"${word}"`); continue; } // 30 is not 300
    const plain = word.normalize('NFD').replace(/\p{M}+/gu, '');
    if (plain.length < 3 || FILLER.has(plain)) continue;
    const short = stem(word);
    const forms = dVariants(short).map((f) => `"${f}"*`);
    if (short !== word) forms.push(`"${word}"`); // the word exactly as asked counts once more, so it ranks first
    for (const other of otherWords(plain.replace(/đ/g, 'd'))) forms.push(`"${other}"*`);
    groups.push(forms.length === 1 ? forms[0] : `(${forms.join(' OR ')})`);
  }
  if (!groups.length) return null;
  return { all: `body : (${groups.join(' AND ')})`, any: `body : (${groups.join(' OR ')})`, words: groups.length };
}

/**
 * @param {string} dbPath where the index is kept (':memory:' in tests)
 * @param {{extract?: (path: string) => Promise<string>}} [tools]
 */
function open(dbPath, tools = {}) {
  const extract = tools.extract || doctext.extract;
  let db = new DatabaseSync(dbPath);
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version !== VERSION) {
    db.exec('DROP TABLE IF EXISTS docs; DROP TABLE IF EXISTS files;');
    db.exec(`PRAGMA user_version = ${VERSION}`);
  }
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY, path TEXT UNIQUE NOT NULL, mtime REAL NOT NULL, chars INTEGER NOT NULL, error TEXT); CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(body, tokenize = 'unicode61 remove_diacritics 2');");

  const sql = {
    known: db.prepare('SELECT id, path, mtime FROM files'),
    forget: db.prepare('DELETE FROM files WHERE id = ?'),
    forgetText: db.prepare('DELETE FROM docs WHERE rowid = ?'),
    add: db.prepare('INSERT INTO files(path, mtime, chars, error) VALUES (?, ?, ?, ?)'),
    addText: db.prepare('INSERT INTO docs(rowid, body) VALUES (?, ?)'),
    count: db.prepare('SELECT COUNT(*) AS files, COALESCE(SUM(chars > 0), 0) AS readable FROM files'),
    find: db.prepare("SELECT f.path AS path, f.mtime AS mtime, snippet(docs, 0, '', '', '…', 32) AS snippet FROM docs JOIN files f ON f.id = docs.rowid WHERE docs MATCH ? ORDER BY bm25(docs) * (CASE WHEN lower(f.path) GLOB '*.md' OR lower(f.path) GLOB '*.markdown' OR lower(f.path) GLOB '*.txt' OR lower(f.path) GLOB '*.csv' THEN 0.4 ELSE 1 END) LIMIT ?"), // notes and read-me files rank below Word, PDF, Excel and PowerPoint documents
  };
  const remove = (id) => { sql.forgetText.run(id); sql.forget.run(id); };

  /**
   * Bring the index in line with a list of documents: read the new and changed ones, forget the ones that are gone.
   * @param {{path: string, mtime: number}[]} files
   * @param {{progress?: (done: number, todo: number) => void, stopped?: () => boolean}} [hooks]
   */
  async function sync(files, hooks = {}) {
    const known = new Map(sql.known.all().map((row) => [row.path, row]));
    const wanted = new Map(files.map((f) => [f.path, f]));
    let removed = 0;
    for (const row of known.values()) {
      if (!wanted.has(row.path)) { remove(row.id); removed++; }
    }
    const todo = files.filter((f) => { const row = known.get(f.path); return !row || Math.abs(row.mtime - f.mtime) > 1; });
    let added = 0;
    let failed = 0;
    if (hooks.progress && todo.length) hooks.progress(0, todo.length);
    for (let i = 0; i < todo.length; i++) {
      if (hooks.stopped && hooks.stopped()) break;
      const file = todo[i];
      let text = '';
      let error = null;
      try { text = await extract(file.path); } catch (err) { error = String(err && err.message ? err.message : err).slice(0, 200); failed++; }
      const old = known.get(file.path);
      if (old) remove(old.id);
      // A file that could not be read is remembered too, so it is not tried again until it changes.
      const id = sql.add.run(file.path, file.mtime, text.length, error).lastInsertRowid;
      if (text) { sql.addText.run(id, text); added++; }
      if (hooks.progress && (i % 25 === 24 || i === todo.length - 1)) hooks.progress(i + 1, todo.length);
      await new Promise((resolve) => setImmediate(resolve)); // let a search in between
    }
    return { added, removed, failed, todo: todo.length, ...count() };
  }

  function count() {
    const row = sql.count.get();
    return { files: Number(row.files), readable: Number(row.readable) };
  }

  /**
   * @returns {{hits: {path: string, mtime: number, snippet: string}[], partial: boolean}} `partial` means no document
   *   had every word, and the ones with the most are given instead.
   */
  function search(query, limit = 8) {
    const match = buildMatch(query);
    if (!match) return { hits: [], partial: false };
    const tidy = (rows) => rows.map((r) => ({ path: r.path, mtime: r.mtime, snippet: String(r.snippet || '').replace(/\s+/g, ' ').trim() }));
    let rows = sql.find.all(match.all, limit);
    if (rows.length) return { hits: tidy(rows), partial: false };
    // An exact phrase that is nowhere: look for its words instead, which also lets the other language match.
    if (/"/.test(String(query))) return search(String(query).replace(/"/g, ' '), limit);
    if (match.words < 2) return { hits: [], partial: false };
    rows = sql.find.all(match.any, limit);
    return { hits: tidy(rows), partial: rows.length > 0 };
  }

  function close() {
    if (db) { db.close(); db = null; }
  }

  return { sync, search, count, close };
}

/** Delete the index from disk (when the setting is turned off). */
function erase(dbPath) {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(dbPath + suffix); } catch { /* was not there */ }
  }
}

module.exports = { open, erase, buildMatch, passages };
