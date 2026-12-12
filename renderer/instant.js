'use strict';
/* global api, $, el, prompt, busy, attachment, confirmReq */
/**
 * Instant results under the bar: apps, files, sums and web addresses matched as you
 * type, without the model. The last row always offers to ask the model instead.
 *
 * Enter runs the highlighted row. When the first result is a confident match it is
 * highlighted; otherwise "Ask the model" is, so plain questions behave as before.
 * Ctrl+Enter always asks the model.
 */
const instantBox = $('instant');
const KIND_LABEL = { app: 'App', file: 'File', folder: 'Folder', sum: 'Copy', link: 'Open', ask: 'Ctrl+Enter' };

let instantRows = [];
let instantSelected = 0;
let instantToken = 0;
let instantTimer = null;
const INSTANT_PAUSE_MS = 220;

function closeInstant() {
  instantToken++;
  instantRows = [];
  instantBox.hidden = true;
  instantBox.replaceChildren();
}

function drawInstant() {
  instantBox.replaceChildren(
    ...instantRows.map((row, i) => {
      const button = el('button', `row ${row.kind}`);
      button.setAttribute('aria-selected', String(i === instantSelected));
      button.append(el('span', 'label', row.title));
      if (row.subtitle) button.append(el('span', 'hint', row.subtitle));
      button.append(el('span', 'tag', KIND_LABEL[row.kind] || ''));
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
