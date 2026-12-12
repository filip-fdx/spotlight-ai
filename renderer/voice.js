'use strict';
/* global api, $, prompt, busy, confirmReq, closeSheets, syncBar, ask, note */
/**
 * Voice input. The bar listens to the microphone, notices by itself when you have stopped
 * talking, and hands the recording to the app, which turns it into text on this PC.
 *
 * The microphone is only open between "Listening…" and the end of the sentence; nothing is
 * recorded at any other time, and the recording is never stored or sent anywhere.
 */
const SILENCE_MS = 1300; // this much quiet after speech ends the recording
const NO_SPEECH_MS = 7000; // give up if nobody says anything
const MAX_MS = 45000;
const TICK_MS = 50;

const voice = {
  state: 'idle', // idle | listening | transcribing
  autoSend: true,
  keepListening: true, // listen again once the answer is there, until nothing more is said
  talking: false, // a spoken request is being answered: the next thing will be spoken too
  again: false, // this round of listening followed an answer (it ends quietly if nothing is said)
  progress: 100, // model download, percent
  stream: null,
  context: null,
  recorder: null,
  chunks: [],
  timer: null,
  run: 0, // increases with every start, so a cancelled run's late results are ignored
};

/** What the bar's text field shows while voice input is at work (used by syncBar). */
function voicePlaceholder() { // eslint-disable-line no-unused-vars
  if (voice.state === 'idle') return '';
  if (voice.progress < 100) return `Downloading the speech model… ${voice.progress}%`;
  return voice.state === 'listening' ? 'Listening…' : 'Transcribing…';
}

function setVoiceState(state) {
  voice.state = state;
  if (state === 'idle') delete document.body.dataset.voice;
  else document.body.dataset.voice = state;
  $('mic').hidden = state === 'idle';
  $('mic').style.setProperty('--level', '0');
  prompt.readOnly = state !== 'idle';
  syncBar();
}

function releaseMicrophone() {
  clearInterval(voice.timer);
  voice.timer = null;
  if (voice.recorder && voice.recorder.state !== 'inactive') {
    try { voice.recorder.stop(); } catch { /* already stopped */ }
  }
  if (voice.stream) voice.stream.getTracks().forEach((track) => track.stop());
  if (voice.context) voice.context.close().catch(() => {});
  voice.stream = null;
  voice.context = null;
  voice.recorder = null;
}

/** Stop without using what was said (Esc, or the bar closing). */
function cancelVoice() {
  voice.talking = false;
  if (voice.state === 'idle') return;
  voice.run++;
  releaseMicrophone();
  setVoiceState('idle');
}

function explain(err) {
  const name = err && err.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Windows is not letting apps use the microphone. Turn on **Settings > Privacy & security > Microphone > Let desktop apps access your microphone**.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found.';
  if (name === 'NotReadableError') return 'The microphone is in use by another program or could not be opened.';
  return `Voice input failed: ${(err && err.message) || err}`;
}

/** The recording as 16 kHz mono samples, which is what the speech model takes. */
async function toSamples(blob) {
  const decoder = new AudioContext();
  try {
    const decoded = await decoder.decodeAudioData(await blob.arrayBuffer());
    const length = Math.max(1, Math.ceil(decoded.duration * 16000));
    const offline = new OfflineAudioContext(1, length, 16000);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  } finally {
    decoder.close().catch(() => {});
  }
}

/** The sentence is over: turn it into text and put it in the bar. */
async function finishVoice() {
  if (voice.state !== 'listening') return;
  const run = voice.run;
  const recorder = voice.recorder;
  setVoiceState('transcribing');
  clearInterval(voice.timer);
  try {
    const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
    recorder.stop();
    await stopped;
    const blob = new Blob(voice.chunks, { type: recorder.mimeType });
    releaseMicrophone();
    const samples = await toSamples(blob);
    if (run !== voice.run) return;
    const result = await api.voiceTranscribe(samples);
    if (run !== voice.run) return;
    setVoiceState('idle');
    if (result && result.error) return note('Voice', result.error);
    const text = result && result.text ? result.text.trim() : '';
    if (!text) return note('Voice', 'I did not catch that. Press the shortcut and try again.');
    prompt.value = text;
    if (voice.autoSend) {
      voice.talking = voice.keepListening;
      ask();
    } else prompt.focus();
  } catch (err) {
    if (run !== voice.run) return;
    releaseMicrophone();
    setVoiceState('idle');
    note('Voice', explain(err));
  }
}

async function startVoice(options) {
  if (voice.state !== 'idle' || busy || confirmReq) return;
  const run = ++voice.run;
  voice.autoSend = !options || options.autoSend !== false;
  voice.keepListening = !options || options.keepListening !== false;
  voice.again = !!(options && options.again);
  voice.talking = false;
  closeSheets();
  prompt.value = '';
  setVoiceState('listening');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: false }, video: false });
    if (run !== voice.run) return stream.getTracks().forEach((track) => track.stop());
    voice.stream = stream;
    voice.context = new AudioContext();
    const analyser = voice.context.createAnalyser();
    analyser.fftSize = 1024;
    voice.context.createMediaStreamSource(stream).connect(analyser);
    voice.chunks = [];
    voice.recorder = new MediaRecorder(stream);
    voice.recorder.ondataavailable = (e) => { if (e.data && e.data.size) voice.chunks.push(e.data); };
    voice.recorder.start();

    // Notice speech and the silence after it from the loudness of the microphone signal.
    const buffer = new Float32Array(analyser.fftSize);
    const startedAt = Date.now();
    let floor = 0; // how loud the room is with nobody talking
    let floorFrames = 0;
    let loudFrames = 0;
    let spoke = false;
    let quietMs = 0;
    voice.timer = setInterval(() => {
      if (run !== voice.run || voice.state !== 'listening') return;
      analyser.getFloatTimeDomainData(buffer);
      let sum = 0;
      for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
      const level = Math.sqrt(sum / buffer.length);
      if (floorFrames < 6) { // the first 0.3 s measure the room
        floor += level / 6;
        floorFrames++;
      }
      const threshold = Math.max(0.015, Math.min(0.06, floor * 3));
      $('mic').style.setProperty('--level', String(Math.min(1, level / 0.12).toFixed(2)));
      const elapsed = Date.now() - startedAt;
      if (elapsed < 400) {
        // the key press that started this is still in the air
      } else if (level > threshold) {
        loudFrames++;
        quietMs = 0;
        if (loudFrames >= 5) spoke = true; // a quarter of a second of sound: a voice, not a click
      } else {
        loudFrames = 0;
        if (spoke) quietMs += TICK_MS;
      }
      if (spoke && quietMs >= SILENCE_MS) finishVoice();
      else if (!spoke && elapsed > NO_SPEECH_MS) {
        const quietly = voice.again; // after an answer, silence simply ends the conversation
        cancelVoice();
        if (!quietly) note('Voice', 'I did not hear anything. Press the shortcut and speak after "Listening…" appears.');
      } else if (elapsed > MAX_MS) finishVoice();
    }, TICK_MS);
  } catch (err) {
    if (run !== voice.run) return;
    releaseMicrophone();
    setVoiceState('idle');
    note('Voice', explain(err));
  }
}

$('mic').addEventListener('click', () => finishVoice());
// While listening, Enter sends what has been said so far and Esc cancels; other keys do nothing.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') voice.talking = false; // Esc always ends the spoken conversation
  if (voice.state === 'idle') return;
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'Escape') cancelVoice();
  else if (e.key === 'Enter') finishVoice();
}, true);

api.on('voice-start', (options) => startVoice(options));
api.on('voice-progress', (percent) => {
  voice.progress = percent;
  if (voice.state !== 'idle') syncBar();
});
api.on('hiding', cancelVoice);
// A spoken request has been answered: listen for the next one, so a conversation needs the shortcut only once.
api.on('busy', (d) => {
  if (d.busy || !voice.talking) return;
  setTimeout(() => {
    if (!voice.talking || busy || confirmReq || !document.body.classList.contains('open')) return;
    startVoice({ autoSend: voice.autoSend, keepListening: true, again: true });
  }, 300);
});
