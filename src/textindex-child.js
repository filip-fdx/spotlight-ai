'use strict';
/**
 * The text index in a process of its own, so reading thousands of documents never slows the bar.
 * Started by textsearch.js with Electron's own program run as plain Node. Messages in:
 *   { type: 'open', db, languages }       open (or create) the index file; the user's languages for matching
 *   { type: 'sync', files }               bring it in line with this list of documents
 *   { type: 'search', id, query, limit, languages }  answer with { type: 'found', id, hits, partial }
 *   { type: 'read', id, path, find }      the text of one document, or the passages around the words in `find`
 */
const os = require('os');
const textindex = require('./textindex');
const doctext = require('./doctext');
const lang = require('./lang');

let spoken = '';
/** The user's languages come with the messages, so a change in the settings needs no restart of this process. */
function useLanguages(codes) {
  const key = Array.isArray(codes) ? codes.join(',') : '';
  if (key && key !== spoken) { spoken = key; lang.use(codes); }
}

const READ_CHARS = 12000;

async function read(message) {
  try {
    const text = await doctext.extract(message.path);
    const found = message.find ? textindex.passages(text, message.find) : [];
    process.send({ type: 'text', id: message.id, chars: text.length, passages: found, text: found.length ? '' : text.slice(0, message.find ? 3000 : READ_CHARS) });
  } catch (err) {
    process.send({ type: 'text', id: message.id, error: String(err && err.message ? err.message : err) });
  }
}

try { os.setPriority(process.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* stays at normal priority */ }

let index = null;
let running = false;
let next = null; // a newer list that arrived while one was being worked through
let generation = 0;

async function sync(files) {
  if (running) { next = files; generation++; return; } // the list in progress is out of date: stop it and take this one
  running = true;
  const mine = ++generation;
  const started = Date.now();
  try {
    const result = await index.sync(files, {
      progress: (done, todo) => process.send({ type: 'progress', done, todo }),
      stopped: () => generation !== mine,
    });
    if (generation === mine) process.send({ type: 'synced', ...result, ms: Date.now() - started });
  } catch (err) {
    process.send({ type: 'failed', message: String(err && err.message ? err.message : err) });
  }
  running = false;
  if (next) { const files2 = next; next = null; sync(files2); }
}

process.on('message', (message) => {
  if (!message) return;
  try {
    useLanguages(message.languages);
    if (message.type === 'open') {
      index = textindex.open(message.db);
      process.send({ type: 'ready', ...index.count() });
    } else if (message.type === 'sync' && index) {
      sync(message.files);
    } else if (message.type === 'read') {
      read(message);
    } else if (message.type === 'search' && index) {
      process.send({ type: 'found', id: message.id, ...index.search(message.query, message.limit) });
    }
  } catch (err) {
    if (message.type === 'search') process.send({ type: 'found', id: message.id, hits: [], partial: false, error: String(err.message || err) });
    else process.send({ type: 'failed', message: String(err && err.message ? err.message : err) });
  }
});

process.on('disconnect', () => process.exit(0)); // the app has gone
