'use strict';
/* global api, $, el, prompt, busy, attachment, confirmReq */
/**
 * Instant results under the bar: apps, files, sums and web addresses matched as you
 * type, without the model. The last row always offers to ask the model instead.
 *
 * Enter runs the highlighted row. When the first result is a confident match it is
 * highlighted; otherwise "Ask the model" is, so plain questions behave as before.
 * Ctrl+Enter always asks the model.
 *
 * Right arrow (with the cursor at the end of the text) shows a quick look at the highlighted
 * file or folder without opening it; Left arrow or Esc closes it again.
 */
const instantBox = $('instant');
const KIND_LABEL = { app: 'App', file: 'File', folder: 'Folder', sum: 'Copy', link: 'Open', setting: 'Open', text: 'In text', ask: 'Ctrl+Enter' };

let instantRows = [];
let instantSelected = 0;
let instantToken = 0;
let instantTimer = null;
const INSTANT_PAUSE_MS = 220;

const previewBox = $('preview');
let previewOn = false;
let previewToken = 0;
const canPreview = (row) => !!row && (row.kind === 'file' || row.kind === 'folder' || row.kind === 'text');

function closePreview() {
  previewOn = false;
  previewToken++;
  previewBox.hidden = true;
  previewBox.replaceChildren();
}

/** Show the quick look for the highlighted row; rows that are not files leave the panel empty until a file is highlighted again. */
async function showPreview() {
  const row = instantRows[instantSelected];
  const token = ++previewToken;
  previewOn = true;
  if (!canPreview(row)) { previewBox.hidden = true; previewBox.replaceChildren(); return; }
  const data = await api.instantPreview(row.id);
  if (token !== previewToken) return; // another row has been highlighted meanwhile
  const parts = [];
  if (!data.ok) parts.push(el('div', 'facts', data.text));
  else {
    if (data.kind === 'text') parts.push(el('pre', 'look', data.more ? data.text + '\n…' : data.text));
    else if (data.kind === 'folder' && data.items.length) {
      const list = el('div', 'look list');
      list.append(...data.items.map((item) => el('div', item.dir ? 'dir' : '', item.name)));
      if (data.more) list.append(el('div', 'rest', '…'));
      parts.push(list);
    } else if (data.image) {
      const img = el('img', 'look');
      img.alt = '';
      img.src = data.image;
      parts.push(img);
    }
    const facts = el('div', 'facts');
    facts.append(el('div', 'name', data.name), el('div', '', data.details), el('div', '', 'Changed ' + data.changed), el('div', 'where', data.where), el('div', 'keys', 'Enter opens · ← closes'));
    parts.push(facts);
  }
  previewBox.replaceChildren(...parts);
  previewBox.hidden = false;
}

function closeInstant() {
  instantToken++;
  instantRows = [];
  instantBox.hidden = true;
  instantBox.replaceChildren();
  closePreview();
}

function drawInstant() {
  instantBox.replaceChildren(
    ...instantRows.map((row, i) => {
      const button = el('button', `row ${row.kind}`);
      button.setAttribute('aria-selected', String(i === instantSelected));
      button.append(el('span', 'label', row.title));
      if (row.subtitle) button.append(el('span', 'hint', row.subtitle));
      const lookable = i === instantSelected && canPreview(row) && !previewOn;
      button.append(el('span', 'tag', (KIND_LABEL[row.kind] || '') + (lookable ? ' · → Preview' : '')));
      button.addEventListener('click', () => { instantSelected = i; runInstant(); });
      return button;
    })
  );
  instantBox.hidden = instantRows.length === 0;
}

async function updateInstant() {
  const text = prompt.value;
  if (busy || attachment || confirmReq || !text.trim() || text.startsWith('/')) return closeInstant();
  const token = ++instantToken;
  const result = await api.instant(text);
  if (token !== instantToken || prompt.value !== text) return; // a newer keystroke has taken over
  if (!result.rows.length) return closeInstant();
  instantRows = [...result.rows, { id: 'ask', kind: 'ask', title: 'Ask the model', subtitle: '' }];
  instantSelected = result.strong ? 0 : instantRows.length - 1;
  closePreview(); // the rows it belonged to are gone
  drawInstant();
}

async function runInstant() {
  const row = instantRows[instantSelected];
  if (!row) return;
  if (row.kind === 'ask') {
    closeInstant();
    prompt.focus();
    prompt.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); // hand over to the normal "ask" path
    return;
  }
  const result = await api.instantRun(row.id);
  if (!result.ok) {
    instantRows = [{ id: 'none', kind: 'none', title: result.text, subtitle: '' }];
    instantSelected = -1;
    return drawInstant();
  }
  if (result.stay) {
    // a copied sum: say so in place, and leave the bar open for the next one
    instantRows = [{ id: 'none', kind: 'none', title: result.text, subtitle: 'on the clipboard' }];
    instantSelected = -1;
    drawInstant();
    prompt.select();
    return;
  }
  prompt.value = '';
  closeInstant();
  api.hide();
}

prompt.addEventListener('input', () => {
  clearTimeout(instantTimer);
  // Wait for a short pause in the typing, so results do not flash past while a question is being written.
  // Clearing the box, a sum or a command reacts at once.
  const text = prompt.value;
  const atOnce = !text.trim() || text.startsWith('/') || /^[\d\s+\-*/^%().,=x×÷]+$/i.test(text);
  instantTimer = setTimeout(updateInstant, atOnce ? 0 : INSTANT_PAUSE_MS);
});

// Runs before the bar's own key handling.
document.addEventListener('keydown', (e) => {
  if (instantBox.hidden || confirmReq || document.activeElement !== prompt) return;
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  const choices = instantRows.filter((r) => r.kind !== 'none').length;
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Tab') && choices) {
    stop();
    const step = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) ? instantRows.length - 1 : 1;
    instantSelected = (Math.max(instantSelected, 0) + step) % instantRows.length;
    drawInstant();
    if (previewOn) showPreview();
  } else if (e.key === 'ArrowRight' && !previewOn && canPreview(instantRows[instantSelected]) && prompt.selectionStart === prompt.value.length && prompt.selectionEnd === prompt.value.length) {
    stop();
    showPreview();
    drawInstant();
  } else if ((e.key === 'ArrowLeft' || e.key === 'Escape') && previewOn) {
    stop(); // closes the quick look only; the results stay
    closePreview();
    drawInstant();
  } else if (e.key === 'Enter') {
    const row = instantRows[instantSelected];
    if (e.ctrlKey || !row || row.kind === 'ask' || row.kind === 'none') return closeInstant(); // falls through: the bar asks the model
    stop();
    runInstant();
  } else if (e.key === 'Escape') {
    stop(); // first Esc dismisses the results; the next one closes the bar
    closeInstant();
  }
}, true);

api.on('busy', closeInstant);
api.on('hidden', closeInstant);
api.on('attach', closeInstant);
