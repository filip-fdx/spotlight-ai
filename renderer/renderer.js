'use strict';
/* global api, markdown */
const $ = (id) => document.getElementById(id);
const root = $('root');
const prompt = $('prompt');
const feed = $('feed');

const ICONS = {
  done: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3.2L13 5"/></svg>',
  error: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  blocked: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="8" cy="8" r="5.500"/><path d="M4.200 11.800l7.600-7.600"/></svg>',
  denied: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 8h8"/></svg>',
  waiting: '<svg viewBox="0 0 16 16" fill="currentColor"><rect x="4" y="3.500" width="2.800" height="9" rx="1"/><rect x="9.200" y="3.500" width="2.800" height="9" rx="1"/></svg>',
  running: '<div class="spinner"></div>',
};

let state = { models: [], model: '', busy: false };
let busy = false;
let turn = null; // DOM nodes of the turn in progress
let confirmReq = null;
let attachment = false; // a selected screen area is waiting to be sent
let confirmShownAt = 0;
let lastError = false;
const past = [];
let pastIndex = -1;

// ---------------------------------------------------------------- helpers

function setMode() {
  document.body.dataset.mode = confirmReq ? 'confirm' : busy ? 'busy' : lastError ? 'error' : 'idle';
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function scrollDown() {
  feed.scrollTop = feed.scrollHeight;
}

// ---------------------------------------------------------------- conversation

/** Keep the placeholder and the clear button in step with whether a conversation is on screen. */
function syncBar() {
  const talking = feed.children.length > 0;
  prompt.placeholder = busy ? '' : attachment ? 'Ask about this picture, or just press Enter' : talking ? 'Ask a follow-up' : 'Ask anything';
  $('clear').hidden = busy || !talking;
}

/** Empty the conversation on screen (the main process has its own copy to reset). */
function clearFeed() {
  feed.replaceChildren();
  turn = null;
  lastError = false;
  setMode();
  syncBar();
}

function startTurn(question, pictureUrl) {
  const node = el('div', 'turn');
  if (pictureUrl) {
    const picture = el('img', 'shot');
    picture.src = pictureUrl;
    picture.alt = 'The selected area of the screen';
    node.append(picture);
  }
  const q = el('div', 'q', question);
  const steps = el('div', 'steps');
  const status = el('div', 'status', 'Thinking…');
  const answer = el('div', 'a');
  answer.hidden = true;
  node.append(q, steps, status, answer);
  feed.append(node);
  turn = { node, steps, status, answer, stepNodes: new Map() };
  scrollDown();
}

/** Show or remove the picture waiting to go out with the next request. */
function setAttachment(url) {
  attachment = !!url;
  $('attachment').hidden = !url;
  if (url) $('attachment-img').src = url;
  syncBar();
}

function ask() {
  let text = prompt.value.trim();
  if (!text && attachment) text = 'What is this? Tell me what it is and what you know about it.';
  if (!text || busy) return;
  closeSheets();
  lastError = false;
  past.unshift(text);
  pastIndex = -1;
  prompt.value = '';
  startTurn(text, attachment ? $('attachment-img').src : null);
  api.ask(text, { withImage: attachment });
  setAttachment(null);
}

function renderStep(s) {
  if (!turn) return;
  let node = turn.stepNodes.get(s.id);
  if (!node) {
    node = el('div', 'step');
    const head = el('button', 'step-head');
    head.append(el('span', 'dot'), el('span', 'name'), el('span', 'detail'));
    head.addEventListener('click', () => {
      const pre = node.querySelector('pre');
      if (pre) pre.hidden = !pre.hidden;
    });
    node.append(head);
    turn.stepNodes.set(s.id, node);
    turn.steps.append(node);
  }
  node.dataset.state = s.state;
  if (turn.status.isConnected && (s.state === 'running' || s.state === 'waiting')) {
    turn.status.hidden = false;
    turn.status.textContent = s.state === 'waiting' ? 'Waiting for your approval…' : 'Running…';
  }
  node.querySelector('.dot').innerHTML = ICONS[s.state] || '';
  node.querySelector('.name').textContent = s.title || s.tool || 'Step';
  node.querySelector('.detail').textContent = String(s.detail || '').split('\n')[0];
  node.querySelector('.note')?.remove();
  node.querySelector('pre')?.remove();
  if (s.state === 'blocked' || s.state === 'denied') {
    node.append(el('div', 'note', s.output));
  } else if (s.output) {
    const pre = el('pre', '', s.output);
    pre.hidden = s.state !== 'error';
    node.append(pre);
  }
  scrollDown();
}

function renderAnswer({ text, done, muted }, isError) {
  if (!turn) startTurn('');
  turn.answer.hidden = false;
  turn.answer.className = `a${muted ? ' muted' : ''}${isError ? ' error' : ''}`;
  turn.answer.innerHTML = markdown(text);
  turn.status.hidden = true;
  if (done) turn.status.remove();
  scrollDown();
}

function newChat() {
  if (busy) return;
  api.newChat();
  clearFeed();
  prompt.focus();
}

// ---------------------------------------------------------------- confirmation

function showConfirm(req) {
  confirmReq = req;
  confirmShownAt = Date.now();
  $('confirm-title').textContent = `${req.title}?`;
  $('confirm-reason').textContent = req.reason || 'This can change things on your PC';
  $('confirm-detail').textContent = req.detail;
  $('confirm').hidden = false;
  setMode();
  $('allow').focus();
}

function answerConfirm(ok) {
  if (!confirmReq) return;
  // Ignore keys pressed in the first moment, so a stray Enter can't approve something unseen.
  if (ok && Date.now() - confirmShownAt < 500) return;
  api.confirmReply(confirmReq.id, ok);
}

function closeConfirm() {
  confirmReq = null;
  $('confirm').hidden = true;
  setMode();
}

// ---------------------------------------------------------------- model menu + settings

function closeSheets() {
  $('settings').hidden = true;
}

function toggleSettings(force) {
  const panel = $('settings');
  const open = force ?? panel.hidden;
  closeSheets();
  if (!open) return prompt.focus();
  $('set-url').value = state.baseUrl || '';
  $('set-key').value = '';
  $('set-key').placeholder = state.hasApiKey ? 'Saved. Leave blank to keep it' : 'Paste token';
  $('set-search').value = '';
  $('set-search').placeholder = state.hasSearchKey ? 'Saved. Leave blank to keep it' : 'Brave Search API key';
  $('set-auto').checked = !!state.autostart;
  $('set-msg').textContent = '';
  panel.hidden = false;
  (state.hasApiKey ? $('set-url') : $('set-key')).focus();
}

async function saveSettings() {
  $('set-save').disabled = true;
  $('set-msg').textContent = 'Checking connection…';
  const next = await api.saveSettings({ baseUrl: $('set-url').value, apiKey: $('set-key').value, searchKey: $('set-search').value, autostart: $('set-auto').checked });
  $('set-save').disabled = false;
  applyState(next);
  if (next.models.length) {
    toggleSettings(false);
  } else {
    $('set-msg').textContent = 'Saved, but LM Studio did not answer. Check the token and server.';
  }
}

function applyState(next) {
  state = { ...state, ...next };
  const banner = $('banner');
  let message = null;
  let action = null;
  if (state.elevated) {
    message = 'Running as administrator. For safety, only read-only actions are allowed. Restart without admin rights for full use.';
  } else if (state.serverError) {
    message = state.serverError.text;
    if (state.serverError.code === 'auth') action = ['Add token', () => toggleSettings(true)];
  } else if (state.hotkeyOk === false) {
    message = `The shortcut ${state.hotkey} is held by another program right now. It will start working as soon as it is free; until then, open me from the tray icon.`;
  }
  banner.replaceChildren();
  banner.hidden = !message;
  if (message) {
    banner.append(el('span', '', message));
    if (action) {
      const b = el('button', 'btn', action[0]);
      b.addEventListener('click', action[1]);
      banner.append(b);
    }
  }
}

// ---------------------------------------------------------------- blurred backdrop
//
// A live, low-resolution video of the screen runs while the bar is open. Each glass surface
// copies the patch of screen that lies behind it into a small canvas, which CSS then blurs.
// The capture runs outside the app's main thread, so it never delays typing.

const BLEED = 40; // px the canvas extends past its surface, so the blur has no faded edge
const backdrop = { info: null, stream: null, video: null, token: 0 };

function drawBackdrops() {
  const { video, info } = backdrop;
  if (!video || !info || !video.videoWidth) return;
  const kx = video.videoWidth / info.display.width;
  const ky = video.videoHeight / info.display.height;
  for (const canvas of document.querySelectorAll('.backdrop canvas')) {
    const surface = canvas.parentElement.parentElement;
    if (!surface.offsetWidth) continue;
    let x = 0;
    let y = 0;
    for (let node = surface; node; node = node.offsetParent) {
      x += node.offsetLeft;
      y += node.offsetTop;
    }
    const w = surface.offsetWidth + BLEED * 2;
    const h = surface.offsetHeight + BLEED * 2;
    const cw = Math.max(1, Math.round(w / 4));
    const ch = Math.max(1, Math.round(h / 4));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    canvas.getContext('2d').drawImage(
      video,
      (info.win.x - info.display.x + x - BLEED) * kx, (info.win.y - info.display.y + y - BLEED) * ky, w * kx, h * ky,
      0, 0, cw, ch
    );
  }
  document.body.classList.add('has-shot');
}

function stopBackdrop() {
  backdrop.token++;
  if (backdrop.stream) backdrop.stream.getTracks().forEach((t) => t.stop());
  backdrop.stream = null;
  backdrop.video = null;
  document.body.classList.remove('has-shot');
}

async function startBackdrop(info) {
  stopBackdrop();
  if (!info || !info.sourceId) return;
  const token = backdrop.token;
  backdrop.info = info;
  const width = Math.round(info.display.width / 4);
  const height = Math.round(info.display.height / 4);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: info.sourceId, maxWidth: width, maxHeight: height, maxFrameRate: 12 } },
    });
    if (token !== backdrop.token) return stream.getTracks().forEach((t) => t.stop());
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    backdrop.stream = stream;
    backdrop.video = video;
    await video.play();
    const onFrame = () => {
      if (token !== backdrop.token) return;
      drawBackdrops();
      video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback(onFrame);
  } catch (err) {
    // No screen stream: the bar keeps its solid dark glass.
    console.warn('backdrop unavailable:', err && err.name, err && err.message);
  }
}

// ---------------------------------------------------------------- wiring

$('set-save').addEventListener('click', saveSettings);
$('stop').addEventListener('click', () => api.stop());
$('clear').addEventListener('click', newChat);
$('attachment').addEventListener('click', () => {
  api.dropImage();
  setAttachment(null);
  prompt.focus();
});
$('allow').addEventListener('click', () => answerConfirm(true));
$('deny').addEventListener('click', () => answerConfirm(false));

document.addEventListener('keydown', (e) => {
  if (confirmReq) {
    if (e.key === 'Escape') { e.preventDefault(); answerConfirm(false); }
    else if (e.key === 'Enter' && document.activeElement !== $('deny')) { e.preventDefault(); answerConfirm(true); }
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    if (busy) api.stop();
    else if (!$('settings').hidden) { closeSheets(); prompt.focus(); }
    else api.hide();
  } else if (e.key === 'Enter') {
    if (!$('settings').hidden) saveSettings();
    else if (document.activeElement === prompt) ask();
  } else if (e.key.toLowerCase() === 'n' && e.ctrlKey) {
    e.preventDefault();
    newChat();
  } else if (e.key === ',' && e.ctrlKey) {
    e.preventDefault();
    toggleSettings();
  } else if (document.activeElement === prompt && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    if (e.key === 'ArrowUp' && pastIndex < past.length - 1) pastIndex++;
    else if (e.key === 'ArrowDown' && pastIndex > -1) pastIndex--;
    else return;
    e.preventDefault();
    prompt.value = pastIndex === -1 ? '' : past[pastIndex];
  }
});

api.on('shown', (d) => {
  startBackdrop(d && d.backdrop);
  document.body.classList.remove('closed', 'closing');
  document.body.classList.add('open');
  if (confirmReq) $('allow').focus();
  else if ($('settings').hidden) { prompt.focus(); prompt.select(); }
});
api.on('hiding', () => {
  document.body.classList.remove('open');
  document.body.classList.add('closing');
});
api.on('hidden', () => {
  document.body.classList.remove('closing');
  document.body.classList.add('closed');
  setAttachment(null); // an unsent picture is dropped when the bar closes
  stopBackdrop();
});
api.on('open-settings', () => toggleSettings(true));
api.on('clear', () => { if (!busy) clearFeed(); });
api.on('attach', (d) => {
  closeSheets();
  setAttachment(d.url);
  prompt.focus();
});
api.on('state', applyState);
api.on('busy', (d) => {
  busy = d.busy;
  prompt.disabled = busy;
  $('stop').hidden = !busy;
  syncBar();
  if (!busy) {
    turn?.status.remove();
    prompt.focus();
  }
  setMode();
});
api.on('status', (d) => {
  if (turn && turn.status.isConnected) {
    turn.status.hidden = false;
    turn.status.textContent = `${d.text}…`;
  }
});
api.on('step', renderStep);
// Search buttons offered by the model: built by the app, opened in the default browser.
api.on('links', ({ query, items, label }) => {
  if (!turn) return;
  // One row per search, so asking about two products keeps both sets of buttons (a repeat of the same search replaces its row).
  for (const old of turn.node.querySelectorAll('.links')) if (old.dataset.query === query) old.remove();
  const row = el('div', 'links');
  row.dataset.query = query;
  row.append(el('span', 'links-label', label || `Search for ${query}`));
  for (const item of items) {
    const a = el('a', 'chip', item.name);
    a.href = item.url;
    a.target = '_blank';
    a.rel = 'noreferrer';
    a.title = item.url;
    row.append(a);
  }
  turn.node.append(row);
  scrollDown();
});
api.on('answer', (d) => renderAnswer(d, false));
api.on('error', (d) => {
  lastError = true;
  renderAnswer({ text: d.text, done: true }, true);
  if (d.code === 'auth') toggleSettings(true);
  setMode();
});
api.on('confirm', showConfirm);
api.on('confirm-closed', closeConfirm);

new ResizeObserver(() => {
  api.resize(root.offsetHeight);
  drawBackdrops();
}).observe(root);
api.getState().then(applyState);
prompt.focus();
