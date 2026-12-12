'use strict';
/**
 * The file index: the names, places and dates of the user's files and folders, kept in memory.
 *
 * It is what makes "open the Kaminski specification" work without searching the disk: instant
 * results match against it as you type, and the model looks things up in it with find_files.
 *
 * Where it looks is different on every PC and is never written into the code:
 *   standard      Desktop, Documents, Downloads, Pictures, Videos, Music, OneDrive of whoever runs the app
 *   quick access  the folders pinned to (or often used in) Quick Access in File Explorer
 *   added         folders the user added with /folders (kept in their own settings file)
 * A folder the user removed with /folders is left out, wherever it came from.
 *
 * Only names, folders and dates are read. File contents are never opened.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const MAX_TOTAL = 250000;
const MAX_PER_ROOT = 80000;
const DEPTH = { standard: 4, 'quick access': 5, added: 7 };
const MAX_AGE_MS = 10 * 60 * 1000;
const SKIP_DIRS = new Set([
  'node_modules', 'appdata', '$recycle.bin', 'system volume information', '__pycache__', 'venv', 'site-packages',
  'windows', 'program files', 'program files (x86)', 'programdata', 'recovery', 'bin', 'obj', 'dist', 'build', 'target', 'vendor',
]);

/** Lower case, accents removed, punctuation to spaces: "Specifikacija_Šibenik.docx" -> "specifikacija sibenik.docx". */
const fold = (s) => String(s || '')
  .normalize('NFD').replace(/\p{M}+/gu, '')
  .replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .toLowerCase().replace(/[^\p{L}\p{N}+#.]+/gu, ' ').trim();

let options = () => ({ workFolders: [], excludedFolders: [], quickAccess: true });
let entries = [];
let rootInfo = []; // { path, kind, count, missing }
let builtAt = 0;
let building = null;
let recentNames = new Set();

function configure(getOptions) {
  options = getOptions;
}

const sameFolder = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

function powershell(script) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve(err ? '' : String(stdout)));
  });
}

/** What File Explorer shows under Quick Access: pinned and often-used folders, and recently opened files. */
async function quickAccess() {
  const script = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ns = (New-Object -ComObject Shell.Application).Namespace('shell:::{679f85cb-0220-4080-b29b-5540cc05aab6}'); if ($ns) { foreach ($item in $ns.Items()) { if ($item.Path) { $item.Path } } }";
  const lines = (await powershell(script)).split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[a-z]:\\|^\\\\/i.test(l));
  const folders = [];
  const files = [];
  await Promise.all(lines.map(async (p) => {
    try {
      const stat = await fs.promises.stat(p);
      (stat.isDirectory() ? folders : files).push({ path: p, mtime: stat.mtimeMs });
    } catch { /* gone, or a drive that is not connected */ }
  }));
  return { folders: folders.map((f) => f.path), files };
}

/** The folders to index right now, most specific kind winning when one is listed twice. */
async function findRoots() {
  const { workFolders = [], excludedFolders = [], quickAccess: useQuick = true } = options() || {};
  const home = os.homedir();
  const standard = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Videos', 'Music'].map((d) => path.join(home, d));
  if (process.env.OneDrive) standard.push(process.env.OneDrive);
  const quick = useQuick ? await quickAccess() : { folders: [], files: [] };
  const list = [];
  const add = (p, kind) => {
    if (typeof p !== 'string' || !p.trim()) return;
    const full = path.resolve(p.trim());
    if (excludedFolders.some((x) => typeof x === 'string' && sameFolder(x, full))) return;
    if (list.some((r) => sameFolder(r.path, full))) return;
    // A Quick Access folder that already lies inside another indexed folder adds nothing to the list.
    if (kind === 'quick access' && list.some((r) => full.toLowerCase().startsWith(r.path.toLowerCase().replace(/\\+$/, '') + '\\'))) return;
    list.push({ path: full, kind });
  };
  for (const p of workFolders) add(p, 'added');
  for (const p of standard) add(p, 'standard');
  for (const p of quick.folders) add(p, 'quick access');
  return { roots: list, recentFiles: quick.files };
}

async function build() {
  const { roots, recentFiles } = await findRoots();
  const found = [];
  const seen = new Set();
  const info = [];
  for (const root of roots) {
    const entry = { path: root.path, kind: root.kind, count: 0, missing: false };
    info.push(entry);
    try {
      if (!(await fs.promises.stat(root.path)).isDirectory()) throw new Error('not a folder');
    } catch {
      entry.missing = true; // for example a network drive that is not connected right now
      continue;
    }
    const maxDepth = DEPTH[root.kind] || 4;
    found.push({ name: path.basename(root.path) || root.path, lower: fold(path.basename(root.path) || root.path), path: root.path, dir: true, mtime: 0 });
    const queue = [{ dir: root.path, depth: 0 }];
    while (queue.length && entry.count < MAX_PER_ROOT && found.length < MAX_TOTAL) {
      const { dir, depth } = queue.shift();
      const key = dir.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      let items;
      try { items = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
      const kept = [];
      for (const item of items) {
        const name = item.name;
        if (name.startsWith('.') || name.startsWith('~$') || name.startsWith('$') || name === 'desktop.ini' || name === 'Thumbs.db') continue;
        const isDir = item.isDirectory();
        if (isDir && SKIP_DIRS.has(name.toLowerCase())) continue;
        kept.push({ name, lower: fold(name), path: path.join(dir, name), dir: isDir, mtime: 0 });
        if (isDir && depth + 1 < maxDepth) queue.push({ dir: path.join(dir, name), depth: depth + 1 });
      }
      // When each file last changed, so "the one I worked on yesterday" can be told apart. A few at a time.
      for (let i = 0; i < kept.length; i += 48) {
        await Promise.all(kept.slice(i, i + 48).map(async (e) => {
          if (e.dir) return;
          try { e.mtime = (await fs.promises.stat(e.path)).mtimeMs; } catch { /* leave it undated */ }
        }));
      }
      for (const e of kept) {
        if (entry.count >= MAX_PER_ROOT || found.length >= MAX_TOTAL) break;
        found.push(e);
        entry.count++;
      }
    }
  }
  // Files opened lately belong in the index even when their folder is not one of the roots.
  const known = new Set(found.map((e) => e.path.toLowerCase()));
  for (const file of recentFiles) {
    if (known.has(file.path.toLowerCase())) continue;
    found.push({ name: path.basename(file.path), lower: fold(path.basename(file.path)), path: file.path, dir: false, mtime: file.mtime });
  }
  try {
    const recent = await fs.promises.readdir(path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Recent'));
    recentNames = new Set(recent.filter((f) => f.endsWith('.lnk')).map((f) => fold(f.slice(0, -4))));
  } catch {
    recentNames = new Set();
  }
  entries = found;
  rootInfo = info;
  builtAt = Date.now();
}

/** Bring the index up to date in the background. `force` rebuilds even when it is fresh. */
function refresh(force) {
  if (building) return building;
  if (!force && Date.now() - builtAt < MAX_AGE_MS) return Promise.resolve();
  building = build().catch(() => {}).finally(() => { building = null; });
  return building;
}

function recencyBonus(mtime) {
  if (!mtime) return 0;
  const days = (Date.now() - mtime) / 86400000;
  return days < 2 ? 14 : days < 14 ? 9 : days < 90 ? 5 : days < 365 ? 2 : 0;
}

/**
 * Find files and folders whose name contains the words of the query.
 * With `paths`, a word may also match a folder on the way to the file (as long as one word is in the name).
 * @returns {{name:string, path:string, dir:boolean, mtime:number, score:number}[]}
 */
function search(query, { limit = 8, kind = 'any', paths = false } = {}) {
  const q = fold(query);
  const words = q.split(' ').filter(Boolean);
  if (q.length < 2 || !words.length) return [];
  const hits = [];
  for (const e of entries) {
    if ((kind === 'file' && e.dir) || (kind === 'folder' && !e.dir)) continue;
    let inName = 0;
    for (const w of words) if (e.lower.includes(w)) inName++;
    if (inName === 0) continue;
    if (inName < words.length) {
      if (!paths) continue;
      const whole = fold(e.path);
      if (!words.every((w) => whole.includes(w))) continue;
    }
    const stem = e.lower.replace(/\.[a-z0-9]{1,5}$/, '');
    let score = e.lower === q || stem === q ? 100 : e.lower.startsWith(q) ? 82 : e.lower.split(' ').some((w) => w.startsWith(words[0])) ? 62 : 45;
    if (inName < words.length) score -= 12; // part of the match is only in the folder names
    if (recentNames.has(e.lower)) score += 12; // something opened lately is more likely what is meant
    score += recencyBonus(e.mtime);
    if (e.dir) score -= 3;
    score -= Math.min(e.lower.length, 80) / 40;
    hits.push({ name: e.name, path: e.path, dir: e.dir, mtime: e.mtime, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit);
}

const MONTHS_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTHS_HR = ['sijec', 'veljac', 'ozuj', 'trav', 'svib', 'lip', 'srp', 'kolovoz', 'ruj', 'listopad', 'studen', 'prosin'];
const FILLER = new Set(['open', 'find', 'show', 'get', 'please', 'the', 'for', 'from', 'and', 'with', 'file', 'files', 'folder', 'document', 'that', 'this', 'mine']);

// Everyday document words in English and Croatian, so "invoice" also finds a folder called "Računi".
const SAME_THING = [['invoice', 'invoices', 'racun', 'faktur'], ['contract', 'contracts', 'ugovor'], ['offer', 'quote', 'ponud'], ['specification', 'spec', 'specifikacij'], ['picture', 'pictures', 'photo', 'photos', 'slik'], ['report', 'izvjesc', 'izvjestaj']];
const alternatives = (word) => { const group = SAME_THING.find((g) => g.some((x) => word.startsWith(x))); return group ? group.filter((x) => !word.startsWith(x)) : []; };

/** Which month (0-11) a word names, in English or Croatian, or -1. */
function monthOf(word) {
  if (word.length < 3) return -1;
  const en = MONTHS_EN.findIndex((m) => m.startsWith(word));
  return en >= 0 ? en : MONTHS_HR.findIndex((m) => word.startsWith(m));
}

/**
 * For a description rather than a name ("invoice prima topp april"): rank by how many of the words
 * an entry has, in its name or in the folders above it. A month word also counts when the file was
 * last changed in that month. Entries that only match through their folders or the month are left out.
 */
function searchLoose(query, { limit = 8, kind = 'any' } = {}) {
  const words = [...new Set(fold(query).split(' ').filter((w) => w.length >= 3 && !FILLER.has(w)))].slice(0, 8);
  if (!words.length) return [];
  const months = words.map(monthOf);
  const others = words.map(alternatives);
  const hits = [];
  for (const e of entries) {
    if ((kind === 'file' && e.dir) || (kind === 'folder' && !e.dir)) continue;
    // Spoken names arrive joined or split differently ("PrimaTop" for "prima-topp"), so spaces are ignored too.
    let squashed = null;
    // A name that has the word exactly as written counts in full; one that only has it with spaces ignored counts a little less.
    const has = (w) => (e.lower.includes(w) ? 1 : w.length >= 5 && (squashed ?? (squashed = e.lower.replace(/ /g, ''))).includes(w) ? 0.8 : 0);
    let inName = 0;
    for (const w of words) inName += has(w);
    if (inName === 0) continue;
    let matched = inName;
    let whole = null;
    const month = e.mtime ? new Date(e.mtime).getMonth() : -1;
    words.forEach((w, i) => {
      if (has(w)) return;
      // "october" also finds a name that says it in the other language ("Listopad")
      if (months[i] >= 0 && (e.lower.includes(MONTHS_HR[months[i]]) || e.lower.includes(MONTHS_EN[months[i]]))) { matched += 1; return; }
      if (months[i] >= 0 && months[i] === month) { matched += 1; return; }
      if (others[i].some((x) => e.lower.includes(x))) { matched += 1; return; }
      if (whole === null) whole = fold(path.dirname(e.path));
      if (whole.includes(w) || others[i].some((x) => whole.includes(x))) matched += 0.6;
    });
    let score = matched * 30 + inName * 5 + recencyBonus(e.mtime) / 2;
    if (recentNames.has(e.lower)) score += 6;
    if (e.dir) score -= 3;
    score -= Math.min(e.lower.length, 80) / 40;
    hits.push({ name: e.name, path: e.path, dir: e.dir, mtime: e.mtime, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit);
}

function status() {
  return { total: entries.length, roots: rootInfo.map((r) => ({ ...r })), builtAt, building: !!building };
}

/** The indexed files of the given types (extensions without the dot), most recently changed first, for the text index. */
function documents(types, limit = 30000) {
  const out = [];
  for (const e of entries) {
    if (e.dir || !e.mtime) continue;
    const dot = e.name.lastIndexOf('.');
    if (dot > 0 && types.has(e.name.slice(dot + 1).toLowerCase())) out.push({ path: e.path, mtime: e.mtime });
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out.slice(0, limit);
}

module.exports = { configure, refresh, search, searchLoose, status, fold, quickAccess, documents, alternatives };
