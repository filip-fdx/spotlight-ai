'use strict';
/**
 * Load the model into memory when Spotlight AI starts, so the first request of
 * the day does not have to wait for it.
 *
 * This goes through LM Studio's own command-line tool (`lms`): it waits for LM
 * Studio's background service to come up (both start at login, in no fixed order),
 * checks whether the model is already loaded, and loads it if not. The model is
 * loaded with LM Studio's saved settings for it (context length, GPU offload).
 */
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const WAIT_FOR_SERVICE_MS = 4 * 60 * 1000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function lmsPath() {
  const bundled = path.join(os.homedir(), '.lmstudio', 'bin', process.platform === 'win32' ? 'lms.exe' : 'lms');
  return fs.existsSync(bundled) ? bundled : 'lms';
}

function lms(args, timeout) {
  return new Promise((resolve) => {
    execFile(lmsPath(), args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || (err && err.message) || '') });
    });
  });
}

/** Model keys currently in memory, or null when LM Studio does not answer yet. */
async function loadedModels() {
  const res = await lms(['ps', '--json'], 15000);
  if (!res.ok) return null;
  try {
    return JSON.parse(res.out.trim() || '[]').map((m) => m.modelKey || m.identifier || m.path);
  } catch {
    return null;
  }
}

/**
 * @param {object} o
 * @param {string} o.model        model key, e.g. "qwen/qwen3.5-9b"
 * @param {number} o.ttlSeconds   unload after this long unused; 0 keeps it loaded until LM Studio stops
 * @param {number} [o.contextLength] context size in tokens; 0 or missing uses LM Studio's saved setting for the model
 * @param {(line:string)=>void} o.log
 * @returns {Promise<'loaded'|'already-loaded'|'failed'|'skipped'>}
 */
async function preloadModel({ model, ttlSeconds, contextLength, log }) {
  const stamp = () => `[${new Date().toISOString()}]`;
  if (!model) return 'skipped';

  const deadline = Date.now() + WAIT_FOR_SERVICE_MS;
  let loaded = await loadedModels();
  while (loaded === null && Date.now() < deadline) {
    await sleep(5000);
    loaded = await loadedModels();
  }
  if (loaded === null) {
    log(`${stamp()} preload: LM Studio did not answer within ${WAIT_FOR_SERVICE_MS / 60000} minutes; the model will load on first use instead`);
    return 'failed';
  }
  if (loaded.includes(model)) {
    log(`${stamp()} preload: ${model} is already in memory`);
    return 'already-loaded';
  }

  const args = ['load', model, '--yes'];
  if (ttlSeconds > 0) args.push('--ttl', String(Math.round(ttlSeconds)));
  if (contextLength > 0) args.push('--context-length', String(Math.round(contextLength)));
  const started = Date.now();
  const res = await lms(args, 5 * 60 * 1000);
  if (res.ok) {
    log(`${stamp()} preload: loaded ${model} in ${Math.round((Date.now() - started) / 1000)} s${ttlSeconds > 0 ? ` (unloads after ${Math.round(ttlSeconds / 60)} min unused)` : ' (stays loaded)'}`);
    return 'loaded';
  }
  log(`${stamp()} preload: could not load ${model}: ${res.err.replace(/\u001b\[[0-9;]*m/g, '').trim().split(/\r?\n/).pop()}`);
  return 'failed';
}

let catalogCache = null;
/**
 * Facts about every downloaded model, keyed by model key:
 * { maxContextLength, vision, trainedForToolUse, sizeBytes }. Empty when LM Studio's CLI is unavailable.
 */
async function modelCatalog() {
  if (catalogCache && Date.now() - catalogCache.at < 60000) return catalogCache.data;
  const res = await lms(['ls', '--json'], 20000);
  const data = {};
  if (res.ok) {
    try {
      for (const m of JSON.parse(res.out.trim() || '[]')) {
        if (m.modelKey) data[m.modelKey] = { maxContextLength: m.maxContextLength || 0, vision: !!m.vision, trainedForToolUse: m.trainedForToolUse !== false, sizeBytes: m.sizeBytes || 0 };
      }
    } catch { /* leave empty */ }
  }
  catalogCache = { at: Date.now(), data };
  return data;
}

/**
 * Unload models from memory. With no argument, everything that is loaded.
 * @returns {Promise<string[]|null>} the models that were unloaded, or null when LM Studio does not answer
 */
async function unloadModels(only) {
  const loaded = await loadedModels();
  if (loaded === null) return null;
  const targets = only ? loaded.filter((m) => m === only) : loaded;
  if (!targets.length) return [];
  const res = await lms(only ? ['unload', only] : ['unload', '--all'], 60000);
  return res.ok ? targets : null;
}

module.exports = { preloadModel, loadedModels, unloadModels, modelCatalog };
