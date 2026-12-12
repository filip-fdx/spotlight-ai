'use strict';
/**
 * The app's side of the text index: starts the index process (textindex-child.js), hands it the list
 * of documents after each rebuild of the file index, and asks it questions.
 */
const path = require('path');
const { fork } = require('child_process');

/**
 * @param {{dbPath: () => string, log: (line: string) => void, onChange?: (status: object) => void}} options
 *   `onChange` is told whenever the index starts, continues or finishes reading documents.
 */
function createTextSearch({ dbPath, log, onChange, languages }) {
  let child = null;
  let ready = null;
  let nextId = 1;
  const waiting = new Map();
  let state = { files: 0, readable: 0, working: false, done: 0, todo: 0 };
  const stamp = () => `[${new Date().toISOString()}]`;
  const status = () => ({ ...state, running: !!child });
  const changed = () => { if (onChange) { try { onChange(status()); } catch { /* the window may be gone */ } } };

  function stop() {
    const old = child;
    child = null;
    ready = null;
    for (const { resolve } of waiting.values()) resolve({ hits: [], partial: false, error: 'The text index stopped.' });
    waiting.clear();
    state = { ...state, working: false };
    changed();
    if (old) { try { old.kill(); } catch { /* already gone */ } }
  }

  function start() {
    if (ready) return ready;
    // Electron's own program, run as plain Node, so no separate Node installation is needed.
    child = fork(path.join(__dirname, 'textindex-child.js'), [], {
      execPath: process.execPath,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      windowsHide: true,
    });
    const mine = child;
    ready = new Promise((resolve, reject) => {
      mine.on('message', (message) => {
        if (!message || mine !== child) return;
        if (message.type === 'ready') {
          state = { ...state, files: message.files, readable: message.readable };
          resolve();
        } else if (message.type === 'progress') {
          state = { ...state, working: true, done: message.done, todo: message.todo };
          changed();
        } else if (message.type === 'synced') {
          state = { files: message.files, readable: message.readable, working: false, done: 0, todo: 0 };
          changed();
          if (message.todo || message.removed) {
            log(`${stamp()} text index: read ${message.added} documents in ${(message.ms / 1000).toFixed(1)} s${message.failed ? `, ${message.failed} could not be read` : ''}${message.removed ? `, forgot ${message.removed} that are gone` : ''}; ${message.readable} of ${message.files} documents have text`);
          }
        } else if (message.type === 'failed') {
          state = { ...state, working: false };
          changed();
          log(`${stamp()} text index: failed: ${message.message}`);
          reject(new Error(message.message));
        } else if (message.type === 'text') {
          const entry = waiting.get(message.id);
          if (!entry) return;
          waiting.delete(message.id);
          clearTimeout(entry.timer);
          entry.resolve(message);
        } else if (message.type === 'found') {
          const entry = waiting.get(message.id);
          if (!entry) return;
          waiting.delete(message.id);
          clearTimeout(entry.timer);
          entry.resolve({ hits: message.hits || [], partial: !!message.partial });
        }
      });
      mine.on('error', (err) => { reject(err); if (mine === child) stop(); });
      mine.on('exit', () => { reject(new Error('The text index stopped.')); if (mine === child) stop(); });
    });
    ready.catch(() => {}); // callers handle the failure; this only avoids an unhandled-rejection warning
    mine.send({ type: 'open', db: dbPath(), languages: languages ? languages() : undefined });
    return ready;
  }

  /** Hand over the current list of documents; new and changed ones are read in the background. */
  async function sync(files) {
    try {
      await start();
      state = { ...state, working: true };
      child.send({ type: 'sync', files });
    } catch { /* logged above; the next rebuild tries again */ }
  }

  /**
   * Documents containing the words. Gives up (with no hits) after `waitMs`, for example while a large PDF is being read.
   * @returns {Promise<{hits: {path: string, mtime: number, snippet: string}[], partial: boolean, late?: boolean}>}
   */
  async function search(query, limit = 8, waitMs = 4000) {
    try { await start(); } catch { return { hits: [], partial: false }; }
    return new Promise((resolve) => {
      const id = nextId++;
      const timer = setTimeout(() => { waiting.delete(id); resolve({ hits: [], partial: false, late: true }); }, waitMs);
      waiting.set(id, { resolve, timer });
      child.send({ type: 'search', id, query, limit, languages: languages ? languages() : undefined });
    });
  }

  /**
   * The text of one document, or with `find` the passages around those words.
   * @returns {Promise<{chars?: number, text?: string, passages?: string[], error?: string}>}
   */
  async function read(file, find = '', waitMs = 30000) {
    try { await start(); } catch (err) { return { error: err.message }; }
    return new Promise((resolve) => {
      const id = nextId++;
      const timer = setTimeout(() => { waiting.delete(id); resolve({ error: 'reading the document took too long' }); }, waitMs);
      waiting.set(id, { resolve, timer });
      child.send({ type: 'read', id, path: file, find });
    });
  }

  return { sync, search, read, stop, status };
}

module.exports = { createTextSearch };
