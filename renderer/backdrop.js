'use strict';
/* exported startBackdrop, stopBackdrop */
// In screenshot mode (info.freeze) the video stops after its first clean pictures and the last one is kept as a
// still. The window can then be let into screen captures without the backdrop photographing the window itself.
// ---------------------------------------------------------------- blurred backdrop
//
// A live, low-resolution video of the screen runs while the bar (or the selection toolbar) is open. Each glass surface
// copies the patch of screen that lies behind it into a small canvas, which CSS then blurs.
// The capture runs outside the app's main thread, so it never delays typing.

const BLEED = 40; // px the canvas extends past its surface, so the blur has no faded edge
const FREEZE_AFTER = 4; // frames
const backdrop = { info: null, stream: null, video: null, still: null, stillTimer: null, token: 0 };

function drawBackdrops() {
  const { info } = backdrop;
  const video = backdrop.still || backdrop.video; // the kept still, or the live picture
  const videoWidth = video && (video.videoWidth || video.width);
  if (!video || !info || !videoWidth) return;
  const kx = videoWidth / info.display.width;
  const ky = (video.videoHeight || video.height) / info.display.height;
  const at = info.win || { x: window.screenX, y: window.screenY }; // no fixed position given: the window may move, so ask where it is now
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
      (at.x - info.display.x + x - BLEED) * kx, (at.y - info.display.y + y - BLEED) * ky, w * kx, h * ky,
      0, 0, cw, ch
    );
  }
  document.body.classList.add('has-shot');
}

function stopBackdrop() {
  backdrop.token++;
  if (backdrop.stream) backdrop.stream.getTracks().forEach((t) => t.stop());
  clearInterval(backdrop.stillTimer);
  backdrop.stream = null;
  backdrop.video = null;
  backdrop.still = null;
  document.body.classList.remove('has-shot');
}

async function startBackdrop(info, onFrozen) {
  stopBackdrop();
  const frozen = () => { if (info && info.freeze && onFrozen) onFrozen(); };
  if (!info || !info.sourceId) return frozen();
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
    let frames = 0;
    const onFrame = () => {
      if (token !== backdrop.token) return;
      drawBackdrops();
      if (info.freeze && ++frames >= FREEZE_AFTER) {
        // keep this picture, stop watching the screen, and keep painting from the still as the window grows
        const still = document.createElement('canvas');
        still.width = video.videoWidth;
        still.height = video.videoHeight;
        still.getContext('2d').drawImage(video, 0, 0);
        stream.getTracks().forEach((t) => t.stop());
        backdrop.stream = null;
        backdrop.video = null;
        backdrop.still = still;
        backdrop.stillTimer = setInterval(drawBackdrops, 120);
        return frozen();
      }
      video.requestVideoFrameCallback(onFrame);
    };
    // Ask for frames before playing: a video nobody is watching yet hands over its first picture
    // about 0.3 s later, which showed as the blur arriving well after the bar.
    video.requestVideoFrameCallback(onFrame);
    await video.play();
  } catch (err) {
    // No screen stream: the bar keeps its solid dark glass.
    console.warn('backdrop unavailable:', err && err.name, err && err.message);
    frozen();
  }
}
