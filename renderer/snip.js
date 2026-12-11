'use strict';
/* global snip */
const shot = document.getElementById('shot');
const selection = document.getElementById('selection');
const sizeLabel = document.getElementById('size');
let start = null;
let rect = null;

snip.onImage((url) => {
  shot.onload = () => requestAnimationFrame(() => snip.ready()); // tell the app once the picture is on screen
  shot.src = url;
});

function draw(e) {
  rect = {
    x: Math.min(start.x, e.clientX),
    y: Math.min(start.y, e.clientY),
    w: Math.abs(e.clientX - start.x),
    h: Math.abs(e.clientY - start.y),
  };
  selection.style.left = `${rect.x}px`;
  selection.style.top = `${rect.y}px`;
  selection.style.width = `${rect.w}px`;
  selection.style.height = `${rect.h}px`;
  sizeLabel.textContent = `${Math.round(rect.w)} × ${Math.round(rect.h)}`;
}

document.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return snip.cancel(); // right click cancels
  start = { x: e.clientX, y: e.clientY };
  document.body.classList.add('selecting');
  selection.hidden = false;
  draw(e);
});
document.addEventListener('mousemove', (e) => { if (start) draw(e); });
document.addEventListener('mouseup', (e) => {
  if (!start || e.button !== 0) return;
  draw(e);
  start = null;
  if (rect.w < 8 || rect.h < 8) {
    // a click without a drag: start over
    document.body.classList.remove('selecting');
    selection.hidden = true;
    return;
  }
  snip.done(rect);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') snip.cancel(); });
document.addEventListener('contextmenu', (e) => e.preventDefault());
