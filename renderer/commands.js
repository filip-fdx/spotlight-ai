'use strict';
/* global api, $, el, prompt, busy, confirmReq, startTurn, setStatus, renderAnswer, syncBar, newChat, toggleSettings, closeSheets, turn */
/**
 * Slash commands. Typing "/" in the bar lists them; they act on the app or on LM Studio
 * directly and are never sent to the model.
 */
const palette = $('palette');

const COMMANDS = [
  { name: 'models', hint: 'Choose which model answers', run: showModels },
  { name: 'context', hint: 'Context size for the model in use', run: showContext },
  { name: 'eject', hint: 'Unload the model from memory', run: eject },
  { name: 'snip', hint: 'Select an area of the screen to ask about', run: () => { finish(); api.command('snip').then((res) => { if (res && res.text) note('/snip', res.text); }); } },
  { name: 'voice', hint: 'Speak your request instead of typing it', run: () => { finish(); api.voiceStart(); } },
  { name: 'folders', hint: 'Which folders are searched for files', run: showFolders },
  { name: 'clear', hint: 'Start a new conversation', run: () => { finish(); newChat(); } },
  { name: 'settings', hint: 'Token, server address, web search key, start with Windows', run: () => { finish(); toggleSettings(true); } },
];

let rows = []; // what the list currently shows: { label, hint, tag, run, disabled }
let selected = 0;
let modelInfo = null; // answer to the last "which models are there" question
let contextInfo = null; // answer to the last "what context size is set" question
let folderInfo = null; // answer to the last "which folders are indexed" question

function close() {
  rows = [];
  palette.hidden = true;
  palette.replaceChildren();
}

/** Leave command mode: empty the bar and hide the list. */
function finish() {
  prompt.value = '';
  modelInfo = null;
  contextInfo = null;
  folderInfo = null;
  close();
}

/** Show a command's outcome in the conversation area, without involving the model. */
function note(command, text) {
  startTurn(command);
  renderAnswer({ text, done: true, muted: true }, false);
  syncBar();
}

function draw() {
  palette.replaceChildren(
    ...rows.map((row, i) => {
      const button = el('button', 'row');
      button.disabled = !!row.disabled;
      button.setAttribute('aria-selected', String(i === selected && !row.disabled));
      button.append(el('span', 'label', row.label));
      if (row.hint) button.append(el('span', 'hint', row.hint));
      if (row.tag) button.append(el('span', 'tag', row.tag));
      button.addEventListener('click', () => { if (row.run) row.run(); });
      return button;
    })
  );
  palette.hidden = rows.length === 0;
  palette.querySelector("[aria-selected='true']")?.scrollIntoView({ block: 'nearest' });
}

/** Rebuild the list from what is typed. */
function update() {
  const typed = prompt.value;
  if (!typed.startsWith('/') || busy) return close();
  closeSheets();
  const models = typed.match(/^\/models(?:\s+(.*))?$/i);
  if (models) {
    if (!modelInfo) {
      rows = [{ label: 'Looking for models…', disabled: true }];
      api.command('models').then((info) => {
        modelInfo = info;
        if (/^\/models(\s|$)/i.test(prompt.value)) update();
      });
    } else {
      const filter = (models[1] || '').trim().toLowerCase();
      rows = modelInfo.models
        .filter((id) => id.toLowerCase().includes(filter))
        .map((id) => ({
          label: id,
          tag: [
            id === modelInfo.current ? 'in use' : '',
            modelInfo.loaded.includes(id) ? 'in memory' : '',
            modelInfo.info[id] && modelInfo.info[id].context ? `${Math.round(modelInfo.info[id].context / 1024)}k context` : '',
            modelInfo.info[id] && modelInfo.info[id].trainedForToolUse === false ? 'not trained for tools' : '',
          ].filter(Boolean).join(' · '),
          run: () => useModel(id),
        }));
      if (!rows.length) rows = [{ label: modelInfo.models.length ? 'No model matches' : 'No models found. Is LM Studio running?', disabled: true }];
      const current = rows.findIndex((r) => r.label === modelInfo.current);
      if (selected >= rows.length || (filter === '' && current >= 0 && selected === 0)) selected = Math.max(0, current);
    }
  } else if (/^\/folders(\s|$)/i.test(typed)) {
    const change = (arg) => async () => {
      rows = [{ label: arg.add ? 'Choose a folder in the window that opened…' : 'Updating the index…', disabled: true }];
      draw();
      folderInfo = await api.command('folders', arg);
      prompt.focus();
      if (/^\/folders(\s|$)/i.test(prompt.value)) update();
    };
    if (!folderInfo) {
      rows = [{ label: 'Looking at the folders…', disabled: true }];
      api.command('folders').then((info) => {
        folderInfo = info;
        if (/^\/folders(\s|$)/i.test(prompt.value)) update();
      });
    } else {
      rows = [
        { label: `${folderInfo.total.toLocaleString()} files and folders are indexed`, hint: folderInfo.message || 'Enter on a folder removes it', disabled: true },
        ...(folderInfo.text ? [{
          label: `The text of ${folderInfo.text.readable.toLocaleString()} documents can be searched`,
          hint: folderInfo.text.working && folderInfo.text.todo ? `reading ${folderInfo.text.done.toLocaleString()} of ${folderInfo.text.todo.toLocaleString()} now` : `${folderInfo.text.files.toLocaleString()} documents found`,
          disabled: true,
        }] : []),
        { label: 'Add a folder…', hint: 'Opens a folder window', run: change({ add: true }) },
        ...folderInfo.roots.map((root) => ({
          label: root.path,
          tag: root.missing ? `${root.kind} · not found right now` : `${root.kind} · ${root.count.toLocaleString()}`,
          run: change({ remove: root.path }),
        })),
        ...folderInfo.removed.map((folder) => ({ label: folder, tag: 'removed · Enter puts it back', run: change({ restore: folder }) })),
      ];
      if (selected === 0) selected = 1; // the first row is information, not a choice
    }
  } else if (/^\/context(\s|$)/i.test(typed)) {
    const wanted = typed.replace(/^\/context\s*/i, '').trim().toLowerCase();
    if (!contextInfo) {
      rows = [{ label: 'Checking…', disabled: true }];
      api.command('context').then((info) => {
        contextInfo = info;
        if (/^\/context(\s|$)/i.test(prompt.value)) update();
      });
    } else if (contextInfo.text) {
      rows = [{ label: contextInfo.text, disabled: true }];
    } else {
      const { model, current, max } = contextInfo;
      const set = (size) => async () => { finish(); note('/context', (await api.command('context', size)).text); };
      const now = current ? `${current.toLocaleString()} tokens` : "LM Studio's own setting";
      rows = [{ label: model, hint: `now: ${now}${max ? `, supports up to ${max.toLocaleString()}` : ''}`, disabled: true }];
      if (/^\d+$/.test(wanted)) {
        rows.push({ label: `Set to ${Number(wanted).toLocaleString()} tokens`, run: set(Number(wanted)) });
      } else {
        for (const size of [8192, 16384, 32768, 65536, 131072]) {
          if (!max || size <= max) rows.push({ label: `${size.toLocaleString()} tokens`, tag: size === current ? 'current' : '', run: set(size) });
        }
        rows.push({ label: "Use LM Studio's own setting", tag: current ? '' : 'current', run: set(0) });
      }
      if (selected === 0) selected = 1; // the first row is information, not a choice
    }
  } else {
    const word = typed.trim().toLowerCase();
    rows = COMMANDS.filter((c) => ('/' + c.name).startsWith(word)).map((c) => ({ label: '/' + c.name, hint: c.hint, run: c.run }));
    if (!rows.length) rows = [{ label: 'No such command', hint: 'Type / to see the list', disabled: true }];
  }
  selected = Math.min(selected, rows.length - 1);
  draw();
}

function showModels() {
  prompt.value = '/models ';
  modelInfo = null;
  selected = 0;
  prompt.focus();
  update();
}

function showFolders() {
  prompt.value = '/folders ';
  folderInfo = null;
  selected = 0;
  prompt.focus();
  update();
}

function showContext() {
  prompt.value = '/context ';
  contextInfo = null;
  selected = 0;
  prompt.focus();
  update();
}

async function useModel(id) {
  finish();
  const result = await api.command('use', id);
  note('/models', result.text);
}

async function eject() {
  finish();
  startTurn('/eject');
  setStatus('Unloading…');
  const result = await api.command('eject');
  renderAnswer({ text: result.text, done: true, muted: true }, false);
  syncBar();
}

prompt.addEventListener('input', () => { selected = 0; update(); });

// Runs before the bar's own key handling, and keeps command keys away from it.
document.addEventListener('keydown', (e) => {
  if (confirmReq || document.activeElement !== prompt || !prompt.value.startsWith('/')) return;
  const usable = rows.filter((r) => !r.disabled).length > 0;
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    stop();
    if (!usable) return;
    do { selected = (selected + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length; } while (rows[selected].disabled); // skip information rows
    draw();
  } else if (e.key === 'Tab') {
    stop();
    if (usable && rows[selected].label.startsWith('/')) { prompt.value = rows[selected].label + (['/models', '/context', '/folders'].includes(rows[selected].label) ? ' ' : ''); update(); }
  } else if (e.key === 'Enter') {
    stop(); // a line starting with "/" is never sent to the model
    if (usable && rows[selected] && rows[selected].run) rows[selected].run();
  } else if (e.key === 'Escape') {
    stop(); // first Esc leaves command mode; the next one closes the bar as usual
    finish();
  }
}, true);
