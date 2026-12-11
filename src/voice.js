'use strict';
/**
 * Voice input, app side: keeps the speech-to-text process (transcriber.js) and talks to it.
 *
 * The process is started the first time it is needed, kept while it is in use, and stopped after
 * a while without use so the model does not sit in memory all day.
 */
const path = require('path');
const { fork } = require('child_process');

const IDLE_MS = 10 * 60 * 1000;

function createVoice({ model, cacheDir, languages, device, log, onProgress }) {
  let child = null;
  let ready = null; // promise for "model loaded"
  let idleTimer = null;
  let nextId = 1;
  const waiting = new Map();

  function stop(reason) {
    clearTimeout(idleTimer);
    if (!child) return;
    const old = child;
    child = null;
    ready = null;
    for (const { reject } of waiting.values()) reject(new Error('Speech recognition stopped.'));
    waiting.clear();
    try { old.kill(); } catch { /* already gone */ }
    if (reason) log(`[${new Date().toISOString()}] voice: speech model unloaded (${reason})`);
  }

  function touch() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => stop('not used for 10 minutes'), IDLE_MS);
  }

  /** Start the process and load the model, once. Resolves when it can transcribe. */
  function warm() {
    touch();
    if (ready) return ready;
    const started = Date.now();
    // Electron's own program, run as plain Node, so no separate Node installation is needed.
    child = fork(path.join(__dirname, 'transcriber.js'), [], {
      execPath: process.execPath,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      serialization: 'advanced', // lets the audio travel as numbers, not text
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      windowsHide: true,
    });
    const mine = child;
    ready = new Promise((resolve, reject) => {
      mine.on('message', (message) => {
        if (!message || mine !== child) return;
        if (message.type === 'progress') {
          if (onProgress) onProgress(message.percent);
        } else if (message.type === 'ready') {
          log(`[${new Date().toISOString()}] voice: speech model ${model()} loaded on the ${message.device} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
          resolve();
        } else if (message.type === 'failed') {
          reject(new Error(message.message));
          stop();
        } else if (message.type === 'result' || message.type === 'error') {
          const entry = waiting.get(message.id);
          if (!entry) return;
          waiting.delete(message.id);
          if (message.type === 'result') entry.resolve(message);
          else entry.reject(new Error(message.message));
        }
      });
      mine.on('error', (err) => { reject(err); if (mine === child) stop(); });
      mine.on('exit', () => {
        reject(new Error('The speech recognition process stopped unexpectedly.'));
        if (mine === child) stop();
      });
    });
    ready.catch(() => {}); // callers handle the failure; this only avoids an unhandled-rejection warning
    mine.send({ type: 'load', model: model(), cacheDir, device: device ? device() : 'auto' });
    return ready;
  }

  /** Turn 16 kHz mono audio into text. Returns { text, language, ms }. */
  async function transcribe(audio) {
    await warm();
    touch();
    const id = nextId++;
    const result = new Promise((resolve, reject) => waiting.set(id, { resolve, reject }));
    child.send({ type: 'transcribe', id, audio, languages: languages() });
    return result;
  }

  return { warm, transcribe, stop, isLoaded: () => !!child };
}

module.exports = { createVoice };
