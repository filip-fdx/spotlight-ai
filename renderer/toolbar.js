'use strict';
/* global tb, markdown, startBackdrop, stopBackdrop */
const $ = (id) => document.getElementById(id);
const root = $('root');
const thread = $('thread');
const LABELS = { summarize: 'Summarizing', translate: 'Translating to English', ask: 'Thinking', replace: 'Rewriting' };
let answerNode = null; // the answer currently being written

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function setPressed(kind) {
  for (const id of ['summarize', 'translate', 'rewrite']) $(id).setAttribute('aria-pressed', String(id === kind || (id === 'rewrite' && kind === 'replace')));
}

function reset() {
  setPressed(null);
  $('output').hidden = true;
  $('foot').hidden = true;
  $('note').hidden = true;
  $('edit').hidden = true;
  $('instruction').value = '';
  thread.replaceChildren();
  answerNode = null;
  $('ask').value = '';
  $('copy').textContent = 'Copy';
}

function scrollDown() {
  thread.scrollTop = thread.scrollHeight;
}

function sendQuestion() {
  const question = $('ask').value.trim();
  if (!question) return;
  $('ask').value = '';
  tb.ask(question);
}

function sendInstruction() {
  const instruction = $('instruction').value.trim();
  if (instruction) tb.rewrite(instruction);
}

// Replace: first ask what should change; the rewritten text then goes straight over the selection.
$('rewrite').addEventListener('click', () => {
  reset();
  setPressed('replace');
  $('status').hidden = true;
  $('output').hidden = false;
  $('edit').hidden = false;
  $('instruction').focus();
});
$('go').addEventListener('click', sendInstruction);
$('summarize').addEventListener('click', () => tb.act('summarize'));
$('translate').addEventListener('click', () => tb.act('translate'));
$('close').addEventListener('click', () => tb.close());
$('replace').addEventListener('click', () => tb.replace());
$('copy').addEventListener('click', () => {
  tb.copy();
  $('copy').textContent = 'Copied';
  setTimeout(() => { $('copy').textContent = 'Copy'; }, 1400);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') tb.close();
  else if (e.key === 'Enter' && document.activeElement === $('ask')) sendQuestion();
  else if (e.key === 'Enter' && document.activeElement === $('instruction')) sendInstruction();
});

tb.on('tb-show', (d) => {
  reset();
  startBackdrop(d && d.backdrop);
  document.body.classList.remove('closed', 'closing');
  document.body.classList.add('open');
});
tb.on('tb-hide', () => {
  document.body.classList.remove('open');
  document.body.classList.add('closing');
  setTimeout(() => {
    document.body.classList.remove('closing');
    document.body.classList.add('closed');
    reset();
    stopBackdrop();
  }, 200);
});
tb.on('tb-start', ({ kind, question }) => {
  if (kind === 'ask') {
    thread.append(el('div', 'q', question)); // a follow-up continues the thread
  } else {
    reset(); // Summarize / Translate start over
    setPressed(kind);
  }
  answerNode = null;
  $('output').hidden = false;
  $('foot').hidden = true;
  $('status').hidden = false;
  $('status').textContent = `${LABELS[kind] || 'Working'}…`;
  scrollDown();
});
tb.on('tb-text', ({ text, done, note }) => {
  $('status').hidden = true;
  if (!answerNode) {
    answerNode = el('div', 'a');
    thread.append(answerNode);
  }
  answerNode.innerHTML = markdown(text);
  scrollDown();
  if (done) {
    answerNode = null;
    $('note').textContent = note || '';
    $('note').hidden = !note;
    $('foot').hidden = false;
    if (document.hasFocus()) $('ask').focus();
  }
});
tb.on('tb-note', ({ text }) => {
  $('note').textContent = text;
  $('note').hidden = false;
});
tb.on('tb-error', ({ text }) => {
  $('status').hidden = true;
  thread.append(el('div', 'a error', text));
  answerNode = null;
  $('foot').hidden = thread.querySelectorAll('.a:not(.error)').length === 0;
  scrollDown();
});

new ResizeObserver(() => tb.resize(root.offsetHeight)).observe(root);
