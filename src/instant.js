'use strict';
/**
 * Instant results: things the bar can answer as you type, without the model.
 *
 *   apps    installed apps from the Start menu, matched by name
 *   files   files and folders in your usual folders, matched by name
 *   sums    arithmetic such as 128*1.25 or "15% of 80"
 *   links   a web address typed as-is
 *
 * Everything here is a lookup in memory, so it answers in a few milliseconds.
 * The model is only involved when you choose to ask it.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { startApps } = require('./localtools');

const MAX_ENTRIES = 80000;
const MAX_DEPTH = 4;
const INDEX_MAX_AGE_MS = 10 * 60 * 1000;
const SKIP_DIRS = new Set(['node_modules', 'appdata', '$recycle.bin', '__pycache__', 'venv', 'site-packages']);
const APP_ALIASES = { 'vs code': 'visual studio code', vscode: 'visual studio code', code: 'visual studio code', chrome: 'google chrome', edge: 'microsoft edge', explorer: 'file explorer', calc: 'calculator', cmd: 'command prompt' };
const NOISE = /\b(uninstall|readme|help|website|documentation|release notes|license|manual)\b/;

const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}+#.]+/gu, ' ').trim();

// ---------------------------------------------------------------- sums

/** Evaluate plain arithmetic. Returns a number, or null when the text is not a sum. No eval involved. */
function calculate(text) {
  let s = String(text).trim().replace(/[×x](?=\s*[\d(.-])/gi, '*').replace(/÷/g, '/').replace(/,(?=\d{3}\b)/g, '').replace(/(\d),(\d)/g, '$1.$2');
  const percentOf = s.match(/^(-?[\d.]+)\s*%\s*of\s*(-?[\d.]+)$/i);
  if (percentOf) s = `(${percentOf[1]}/100)*${percentOf[2]}`;
  // "100 - 20%" means twenty percent off 100, the way a pocket calculator reads it
  const offBy = s.match(/^(-?[\d.]+)\s*([+-])\s*([\d.]+)\s*%$/);
  if (offBy) s = `${offBy[1]}${offBy[2]}(${offBy[1]}*${offBy[3]}/100)`;
  s = s.replace(/=\s*$/, '');
  if (!/^[\d\s+\-*/^%().]+$/.test(s) || !/\d/.test(s) || !/[+\-*/^%]/.test(s.replace(/^\s*-/, ''))) return null;
  let i = 0;
  const peek = () => { while (s[i] === ' ') i++; return s[i]; };
  const number = () => {
    peek();
    const m = /^\d*\.?\d+(?:e[+-]?\d+)?/i.exec(s.slice(i));
    if (!m) throw new Error('number expected');
    i += m[0].length;
    let v = parseFloat(m[0]);
    if (peek() === '%' && !/^\s*%\s*[\d(]/.test(s.slice(i))) { i++; v /= 100; } // "20%" means 0.2, "7 % 3" is a remainder
    return v;
  };
  const factor = () => {
    const c = peek();
    if (c === '-') { i++; return -factor(); }
    if (c === '+') { i++; return factor(); }
    if (c === '(') { i++; const v = sum(); if (peek() !== ')') throw new Error(') expected'); i++; return v; }
    return number();
  };
  const power = () => { const base = factor(); if (peek() === '^') { i++; return base ** power(); } return base; };
  const product = () => {
    let v = power();
    for (;;) {
      const c = peek();
      if (c === '*') { i++; v *= power(); } else if (c === '/') { i++; v /= power(); } else if (c === '%') { i++; v %= power(); } else return v;
    }
  };
  function sum() {
    let v = product();
    for (;;) {
      const c = peek();
      if (c === '+') { i++; v += product(); } else if (c === '-') { i++; v -= product(); } else return v;
    }
  }
  try {
    const value = sum();
    if (peek() !== undefined || !Number.isFinite(value)) return null;
    return value;
  } catch {
    return null;
  }
}

function formatNumber(n) {
  const rounded = Number(n.toPrecision(12));
  return Math.abs(rounded) >= 1e15 || (rounded !== 0 && Math.abs(rounded) < 1e-6) ? rounded.toExponential(6) : rounded.toLocaleString('en-US', { maximumFractionDigits: 10 });
}

// ---------------------------------------------------------------- files

let index = [];
let indexedAt = 0;
let indexing = null;
let recentNames = new Set();

function roots() {
  const home = os.homedir();
  const list = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Videos', 'Music'].map((d) => path.join(home, d));
  if (process.env.OneDrive) list.push(process.env.OneDrive);
  return [...new Set(list.map((p) => p.toLowerCase()))].map((lower) => list.find((p) => p.toLowerCase() === lower)).filter((p) => fs.existsSync(p));
}

/** Walk the usual folders (a few levels deep) and remember every file and folder name. */
async function buildIndex() {
  const entries = [];
  const queue = roots().map((dir) => ({ dir, depth: 0 }));
  for (const { dir } of queue) entries.push({ name: path.basename(dir), lower: norm(path.basename(dir)), path: dir, dir: true });
  const seen = new Set();
  while (queue.length && entries.length < MAX_ENTRIES) {
    const { dir, depth } = queue.shift();
    const key = dir.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    let items;
    try { items = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const item of items) {
      const name = item.name;
      if (name.startsWith('.') || name.startsWith('~$') || name === 'desktop.ini' || name === 'Thumbs.db') continue;
      const isDir = item.isDirectory();
      if (isDir && SKIP_DIRS.has(name.toLowerCase())) continue;
      entries.push({ name, lower: norm(name), path: path.join(dir, name), dir: isDir });
      if (isDir && depth + 1 < MAX_DEPTH) queue.push({ dir: path.join(dir, name), depth: depth + 1 });
      if (entries.length >= MAX_ENTRIES) break;
    }
  }
  try {
    const recent = await fs.promises.readdir(path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Recent'));
    recentNames = new Set(recent.filter((f) => f.endsWith('.lnk')).map((f) => norm(f.slice(0, -4))));
  } catch {
    recentNames = new Set();
  }
  index = entries;
  indexedAt = Date.now();
}

function refreshIndex() {
  if (indexing || Date.now() - indexedAt < INDEX_MAX_AGE_MS) return indexing || Promise.resolve();
  indexing = buildIndex().catch(() => {}).finally(() => { indexing = null; });
  return indexing;
}

function searchFiles(query, limit) {
  const q = norm(query);
  const words = q.split(' ').filter(Boolean);
  if (q.length < 3 || !words.length) return [];
  const hits = [];
  for (const e of index) {
    let ok = true;
    for (const w of words) if (!e.lower.includes(w)) { ok = false; break; }
    if (!ok) continue;
    const stem = e.lower.replace(/\.[a-z0-9]{1,5}$/, '');
    let score = e.lower === q || stem === q ? 100 : e.lower.startsWith(q) ? 82 : e.lower.split(' ').some((w) => w.startsWith(words[0])) ? 62 : 45;
    if (recentNames.has(e.lower)) score += 12; // something you opened lately is more likely what you mean
    if (e.dir) score -= 3;
    score -= Math.min(e.lower.length, 80) / 40;
    hits.push({ e, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit).map(({ e, score }) => ({ kind: e.dir ? 'folder' : 'file', title: e.name, subtitle: path.dirname(e.path), target: e.path, score }));
}

// ---------------------------------------------------------------- apps

let apps = [];
async function loadApps(refresh) {
  try { apps = await startApps(refresh); } catch { /* keep what we had */ }
}

function searchApps(query, limit) {
  let q = norm(query);
  if (q.length < 2) return [];
  q = APP_ALIASES[q] || q;
  const hits = [];
  for (const app of apps) {
    const n = norm(app.Name);
    let score = 0;
    if (n === q) score = 100;
    else if (n.startsWith(q)) score = 90;
    else if (n.split(' ').some((w) => w.startsWith(q))) score = 80;
    else if (q.includes(' ') && q.split(' ').every((w) => n.split(' ').some((x) => x.startsWith(w)))) score = 78;
    else if (q.length >= 3 && n.includes(q)) score = 55;
    if (!score) continue;
    if (NOISE.test(n)) score -= 40;
    score -= Math.min(n.length, 60) / 30;
    score += 15; // an app is a likelier target than a file with a similar name
    hits.push({ app, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit).map(({ app, score }) => ({ kind: 'app', title: app.Name, subtitle: '', target: app.AppID, score }));
}

// ---------------------------------------------------------------- query + run

let lastRows = new Map();

/**
 * @returns {{rows: {id:string, kind:string, title:string, subtitle:string}[], strong: boolean}}
 * `strong` means the first row is very likely what was meant, so Enter should run it rather than ask the model.
 */
function query(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 120) return { rows: [], strong: false };
  // "open chrome" and "launch spotify" are still just a name to look up
  const verb = raw.match(/^(open|launch|start|run)\s+(.+)$/i);
  const name = verb ? verb[2] : raw;
  const rows = [];

  const value = calculate(raw);
  if (value !== null) rows.push({ kind: 'sum', title: `= ${formatNumber(value)}`, subtitle: 'Enter copies the result', target: String(Number(value.toPrecision(12))), score: 200 });

  if (/^(https?:\/\/|www\.)\S+$/i.test(raw) || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|org|net|io|dev|ai|app|de|hr|uk|eu|fr|it|es|nl|at|ch)(\/\S*)?$/i.test(raw)) {
    rows.push({ kind: 'link', title: raw, subtitle: 'Open in browser', target: /^https?:\/\//i.test(raw) ? raw : `https://${raw}`, score: 150 });
  }

  const questionLike = /\?$/.test(raw) || /^(what|how|why|when|where|who|which|can|could|should|is|are|do|does|did|please|tell|show|list|find|summarize|explain|create|make|delete|move|rename|write)\b/i.test(raw);
  if (!questionLike) {
    rows.push(...searchApps(name, 3));
    if (!verb || rows.length === 0) rows.push(...searchFiles(name, 4));
  }

  rows.sort((a, b) => b.score - a.score);
  const top = rows.slice(0, 6);
  lastRows = new Map(top.map((r, i) => [`r${i}`, r]));
  const words = name.split(/\s+/).length;
  const strong = top.length > 0 && (top[0].kind === 'sum' || top[0].kind === 'link' || (top[0].score >= 90 && words <= 4));
  return { rows: top.map((r, i) => ({ id: `r${i}`, kind: r.kind, title: r.title, subtitle: r.subtitle })), strong };
}

/** Carry out a row from the last query. Returns a short description of what happened. */
async function run(id, { shell, clipboard }) {
  const row = lastRows.get(id);
  if (!row) return { ok: false, text: 'That result is no longer available.' };
  if (row.kind === 'app') {
    await new Promise((resolve) => execFile('explorer.exe', [`shell:AppsFolder\\${row.target}`], { windowsHide: true }, () => resolve()));
    return { ok: true, text: `Opened ${row.title}` };
  }
  if (row.kind === 'file' || row.kind === 'folder') {
    const error = await shell.openPath(row.target);
    return error ? { ok: false, text: `Could not open ${row.title}: ${error}` } : { ok: true, text: `Opened ${row.title}` };
  }
  if (row.kind === 'link') {
    await shell.openExternal(row.target);
    return { ok: true, text: `Opened ${row.target}` };
  }
  if (row.kind === 'sum') {
    await Promise.resolve(clipboard.writeText(row.target));
    return { ok: true, text: `Copied ${row.target}`, stay: true };
  }
  return { ok: false, text: 'Unknown result.' };
}

/** Load the app list and file index in the background. Safe to call often. */
function warm() {
  if (!apps.length) loadApps(false);
  refreshIndex();
}

module.exports = { query, run, warm, calculate, formatNumber, searchFiles, searchApps, buildIndex, loadApps, stats: () => ({ apps: apps.length, files: index.length }) };
