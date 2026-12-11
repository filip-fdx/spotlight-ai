'use strict';
/**
 * The Recycle Bin, for the model's tools.
 *
 *   moveToBin   deletes the reversible way: files and folders go to the Recycle Bin
 *   binAction   looks into the bin: list, restore, delete for good, empty
 *
 * Moving to the bin goes through Windows' own shell (Electron's trashItem). The bin
 * itself is read through recycle-bin.ps1. What may run without asking is decided in
 * safety.js, not here.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const SCRIPT = path.join(__dirname, 'recycle-bin.ps1');

/** @returns {Promise<{done:string[], failed:string[]}>} */
async function moveToBin(paths, shell) {
  const done = [];
  const failed = [];
  for (const p of paths) {
    try {
      if (!fs.existsSync(p)) { failed.push(`${p} (not found)`); continue; }
      await shell.trashItem(path.resolve(p));
      done.push(p);
    } catch (err) {
      failed.push(`${p} (${err.message})`);
    }
  }
  return { done, failed };
}

/** Run the bin script (passed on standard input, so no execution-policy change is needed). */
function binAction(action, names) {
  return new Promise((resolve, reject) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '& ([scriptblock]::Create([Console]::In.ReadToEnd()))'], {
      windowsHide: true,
      env: { ...process.env, LMS_BIN_ACTION: action, LMS_BIN_NAMES: JSON.stringify(names || []) },
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { ps.kill(); reject(new Error('The Recycle Bin did not answer in time.')); }, 60000);
    ps.stdout.setEncoding('utf8').on('data', (d) => (out += d));
    ps.stderr.setEncoding('utf8').on('data', (d) => (err += d));
    ps.on('error', (e) => { clearTimeout(timer); reject(e); });
    ps.on('close', () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(out.trim().split(/\r?\n/).pop()));
      } catch {
        reject(new Error(`The Recycle Bin could not be read. ${err.trim().split(/\r?\n/)[0] || ''}`.trim()));
      }
    });
    ps.stdin.end(fs.readFileSync(SCRIPT, 'utf8'));
  });
}

module.exports = { moveToBin, binAction };
