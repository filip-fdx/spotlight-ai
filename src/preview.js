'use strict';
/**
 * A quick look at a file or folder before opening it: its place, size and date, and
 *   - the first lines of a text file,
 *   - the first entries of a folder,
 *   - for everything else the picture Windows shows for it in File Explorer (a photo, the first
 *     page of a PDF, a frame of a video, or the file type's icon).
 *
 * Nothing is opened or run. Only the first few kilobytes of a text file are read.
 */
const fs = require('fs');
const path = require('path');

const TEXT_TYPES = new Set(['txt', 'md', 'markdown', 'log', 'csv', 'tsv', 'json', 'jsonl', 'xml', 'yml', 'yaml', 'ini', 'cfg', 'conf', 'toml', 'env', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'css', 'scss', 'html', 'htm', 'py', 'ps1', 'bat', 'cmd', 'sh', 'sql', 'c', 'h', 'cpp', 'cs', 'java', 'go', 'rs', 'php', 'rb', 'srt', 'tex', 'gitignore']);
const READ_BYTES = 6000;
const MAX_LINES = 14;
const MAX_LINE = 140;
const MAX_ITEMS = 12;
const THUMB_WAIT_MS = 2500;

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} bytes`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let n = bytes / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n >= 100 ? Math.round(n) : Number(n.toFixed(1))} ${units[i]}`;
}

function formatDate(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}. ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The first lines of a text file, or null when the bytes are not text. */
function firstLines(buffer, complete) {
  let text;
  if (buffer[0] === 0xff && buffer[1] === 0xfe) text = buffer.subarray(2, buffer.length - (buffer.length % 2)).toString('utf16le');
  else {
    if (buffer.includes(0)) return null; // a binary file with a text-like name
    text = buffer.toString('utf8').replace(/^﻿/, '');
  }
  let lines = text.split(/\r?\n/);
  if (!complete) lines.pop(); // the last line was cut off mid-way
  const more = !complete || lines.length > MAX_LINES;
  lines = lines.slice(0, MAX_LINES).map((line) => (line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line).replace(/\t/g, '  '));
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return { text: lines.join('\n'), more };
}

async function readStart(filePath, size) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(Math.min(size, READ_BYTES)), 0, Math.min(size, READ_BYTES), 0);
    return firstLines(buffer.subarray(0, bytesRead), bytesRead >= size);
  } finally {
    await handle.close();
  }
}

async function listFolder(folder) {
  const entries = await fs.promises.readdir(folder, { withFileTypes: true });
  const shown = entries.filter((e) => !e.name.startsWith('.') && !/^(desktop\.ini|thumbs\.db)$/i.test(e.name));
  shown.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  return { items: shown.slice(0, MAX_ITEMS).map((e) => ({ name: e.name, dir: e.isDirectory() })), total: shown.length };
}

/**
 * @param {string} filePath
 * @param {{thumbnail?: (path: string) => Promise<string|null>}} [tools] `thumbnail` returns a data: address of the picture
 *   Windows shows for the file. Left out in tests.
 */
async function describe(filePath, tools = {}) {
  let stat;
  try { stat = await fs.promises.stat(filePath); } catch { return { ok: false, text: 'That file is no longer there.' }; }
  const name = path.basename(filePath);
  const out = { ok: true, name, where: path.dirname(filePath), changed: formatDate(stat.mtime) };

  if (stat.isDirectory()) {
    out.kind = 'folder';
    try {
      const { items, total } = await listFolder(filePath);
      out.items = items;
      out.details = total === 0 ? 'Empty folder' : `${total} ${total === 1 ? 'item' : 'items'}`;
      out.more = total > items.length;
    } catch {
      out.items = [];
      out.details = 'Folder (cannot be read)';
    }
    return out;
  }

  const type = path.extname(name).slice(1).toLowerCase() || (name.startsWith('.') ? name.slice(1).toLowerCase() : '');
  out.details = `${type ? `${type.toUpperCase()} · ` : ''}${formatSize(stat.size)}`;

  if (TEXT_TYPES.has(type) && stat.size > 0) {
    try {
      const start = await readStart(filePath, stat.size);
      if (start && start.text) return { ...out, kind: 'text', text: start.text, more: start.more };
    } catch { /* fall through to the picture */ }
  }

  out.kind = 'file';
  // A network path can hang for a long time, and nothing from it is read without being asked.
  if (tools.thumbnail && !/^(\\\\|\/\/)/.test(filePath)) {
    try {
      out.image = await Promise.race([tools.thumbnail(filePath), new Promise((resolve) => setTimeout(() => resolve(null), THUMB_WAIT_MS))]);
    } catch { /* no picture for this type */ }
  }
  return out;
}

module.exports = { describe, firstLines, formatSize, formatDate };
