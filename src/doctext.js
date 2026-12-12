'use strict';
/**
 * The words inside a document, for the text index (textindex.js):
 *
 *   Word, PowerPoint, Excel, OpenDocument   zip files holding XML; unpacked here with zlib
 *   PDF                                      through unpdf (pdf.js); a scanned PDF has no text and gives ''
 *   plain text                               txt, md, csv
 *
 * Files are only read. Nothing is run, and macros and embedded objects are never looked at.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const TYPES = new Set(['docx', 'docm', 'pdf', 'pptx', 'xlsx', 'xlsm', 'odt', 'txt', 'md', 'markdown', 'csv']);
const MAX_FILE_BYTES = 40 * 1024 * 1024;
const MAX_TEXT_BYTES = 1024 * 1024; // of a plain text file
const MAX_UNPACKED = 60 * 1024 * 1024;
const MAX_CHARS = 300000;
const MAX_PDF_PAGES = 150;

// ---------------------------------------------------------------- zip

/** The files inside a zip, as name -> function returning the unpacked bytes. */
function unzip(buf) {
  const files = new Map();
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  for (let n = 0; n < count && at + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) break;
    const method = buf.readUInt16LE(at + 10);
    const packed = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
    files.set(name, () => {
      if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('damaged zip file');
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + packed);
      if (method === 0) return data;
      if (method === 8) return zlib.inflateRawSync(data, { maxOutputLength: MAX_UNPACKED });
      throw new Error('unsupported zip compression');
    });
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return files;
}

// ---------------------------------------------------------------- XML to text

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
  if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
  const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});

/** Text of an XML part: the given closing tags end a line, every other tag is dropped. */
function xmlText(xml, lineEnds, drop) {
  let s = xml;
  if (drop) s = s.replace(drop, '');
  return decode(s.replace(lineEnds, '\n').replace(/<[^>]*>/g, ''));
}

// Parts in their numbered order (slide2 before slide10); a part without a number, such as footnotes.xml, comes first.
const partNumber = (name) => Number((name.match(/(\d+)\.xml$/) || [0, 0])[1]);
const numbered = (files, pattern) => [...files.keys()].filter((n) => pattern.test(n)).sort((a, b) => partNumber(a) - partNumber(b));
const part = (files, name) => (files.has(name) ? files.get(name)().toString('utf8') : '');

function officeText(buf, type) {
  const files = unzip(buf);
  if (type === 'docx' || type === 'docm') {
    const parts = ['word/document.xml', ...numbered(files, /^word\/(footnotes|endnotes)\.xml$|^word\/(header|footer)\d+\.xml$/)];
    return parts.map((name) => xmlText(part(files, name), /<\/w:p>|<w:br\b[^>]*>|<\/w:tc>/g, /<w:instrText[^>]*>[\s\S]*?<\/w:instrText>/g).replace(/<w:tab\b[^>]*>/g, ' ')).join('\n');
  }
  if (type === 'pptx') {
    return numbered(files, /^ppt\/slides\/slide\d+\.xml$/).map((name) => xmlText(part(files, name), /<\/a:p>/g)).join('\n\n');
  }
  if (type === 'xlsx' || type === 'xlsm') {
    const sheets = [...part(files, 'xl/workbook.xml').matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => decode(m[1]));
    // The text of every cell lives in one shared list; numbers typed into cells are not included.
    return `${sheets.join('\n')}\n${xmlText(part(files, 'xl/sharedStrings.xml'), /<\/si>/g, /<rPh\b[\s\S]*?<\/rPh>/g)}`;
  }
  if (type === 'odt') return xmlText(part(files, 'content.xml'), /<\/text:(p|h)>|<text:line-break\/>/g).replace(/<text:tab\/>/g, ' ');
  return '';
}

// ---------------------------------------------------------------- PDF and plain text

let pdfjs = null;
async function pdfText(buf) {
  if (!pdfjs) pdfjs = await import('unpdf');
  const pdf = await pdfjs.getDocumentProxy(new Uint8Array(buf));
  try {
    const pages = [];
    let chars = 0;
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PDF_PAGES) && chars < MAX_CHARS; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const text = content.items.map((item) => (item.str || '') + (item.hasEOL ? '\n' : ' ')).join('');
      chars += text.length;
      pages.push(text);
      page.cleanup();
    }
    return pages.join('\n\n');
  } finally {
    try { await (pdf.destroy ? pdf.destroy() : pdf.cleanup && pdf.cleanup()); } catch { /* already closed */ }
  }
}

function plainText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2, buf.length - (buf.length % 2)).toString('utf16le');
  if (buf.includes(0)) return ''; // not text, whatever the name says
  const text = buf.toString('utf8').replace(/^﻿/, '');
  // An older Croatian text file: not UTF-8, so read it the way Windows wrote it.
  return text.includes('�') ? new TextDecoder('windows-1250').decode(buf) : text;
}

/** Tidy for the index: runs of spaces become one, blank lines are dropped, and very long documents are cut. */
function tidy(text) {
  return String(text || '').replace(/[^\S\n]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim().slice(0, MAX_CHARS);
}

const typeOf = (filePath) => path.extname(filePath).slice(1).toLowerCase();

/** The text of one document. Throws for a file that cannot be read; returns '' when it holds no text. */
async function extract(filePath) {
  const type = typeOf(filePath);
  if (!TYPES.has(type)) return '';
  const stat = await fs.promises.stat(filePath);
  if (stat.size === 0) return '';
  const textFile = ['txt', 'md', 'markdown', 'csv'].includes(type);
  if (!textFile && stat.size > MAX_FILE_BYTES) throw new Error('too large to index');
  if (textFile) {
    const handle = await fs.promises.open(filePath, 'r');
    try {
      const length = Math.min(stat.size, MAX_TEXT_BYTES);
      const { bytesRead, buffer } = await handle.read(Buffer.alloc(length), 0, length, 0);
      return tidy(plainText(buffer.subarray(0, bytesRead)));
    } finally {
      await handle.close();
    }
  }
  const buf = await fs.promises.readFile(filePath);
  return tidy(type === 'pdf' ? await pdfText(buf) : officeText(buf, type));
}

module.exports = { extract, unzip, officeText, plainText, tidy, typeOf, TYPES };
