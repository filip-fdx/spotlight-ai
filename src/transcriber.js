'use strict';
/**
 * Speech to text, in a process of its own (started by voice.js, which talks to it in messages).
 *
 * It runs a Whisper model on this PC through transformers.js. Audio never leaves the machine;
 * the only network use is the one-time download of the model files from Hugging Face.
 *
 * Messages in:   { type: 'load', model, cacheDir, device }   device: 'auto' | 'gpu' | 'cpu'
 *                { type: 'transcribe', id, audio (Float32Array, 16 kHz mono), languages }
 * Messages out:  { type: 'progress', percent }   while the model downloads
 *                { type: 'ready', device } | { type: 'failed', message }
 *                { type: 'result', id, text, language, ms } | { type: 'error', id, message }
 */

let asr = null;
let loading = null;
let usedDevice = '';

async function load(model, cacheDir, device) {
  if (asr) return asr;
  if (loading) return loading;
  loading = (async () => {
    const { pipeline, env } = require('@huggingface/transformers');
    env.cacheDir = cacheDir;
    // Several files download at once; report them as one overall percentage.
    const files = new Map();
    let last = -1;
    const progress = (p) => {
      if (p.status !== 'progress' || !p.total) return;
      files.set(p.file, [p.loaded, p.total]);
      let loaded = 0;
      let total = 0;
      for (const [l, t] of files.values()) { loaded += l; total += t; }
      const percent = Math.floor((loaded / total) * 100);
      if (percent !== last) {
        last = percent;
        process.send({ type: 'progress', percent });
      }
    };
    // The graphics card (through DirectML, which works with any make) is several times faster than the
    // processor. If the model cannot be started there, the processor is used instead.
    const order = device === 'cpu' ? ['cpu'] : device === 'gpu' ? ['dml'] : ['dml', 'cpu'];
    let failure = null;
    for (const target of order) {
      try {
        const candidate = await pipeline('automatic-speech-recognition', model, { device: target, progress_callback: progress });
        // One short run now, so the first real sentence does not pay the start-up cost.
        const warmUp = candidate.model.generation_config.is_multilingual ? { language: 'en', task: 'transcribe' } : {};
        await candidate(new Float32Array(16000), warmUp);
        asr = candidate;
        usedDevice = target === 'dml' ? 'graphics card' : 'processor';
        return asr;
      } catch (err) {
        failure = err;
      }
    }
    throw failure;
  })();
  try {
    return await loading;
  } finally {
    loading = null;
  }
}

/**
 * Which of the given languages is being spoken? The library cannot tell by itself (it assumes English),
 * so ask the model directly: after the start token, the next token it predicts is the language.
 * Only the user's own languages are compared, which is more reliable than choosing among all hundred.
 */
async function detectLanguage(audio, languages) {
  const config = asr.model.generation_config;
  const candidates = languages
    .map((code) => [code, config.lang_to_id && config.lang_to_id[`<|${code}|>`]])
    .filter(([, id]) => Number.isInteger(id));
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0][0];
  const { Tensor } = require('@huggingface/transformers');
  const inputs = await asr.processor(audio);
  const start = new Tensor('int64', BigInt64Array.from([BigInt(config.decoder_start_token_id)]), [1, 1]);
  const { logits } = await asr.model({ input_features: inputs.input_features, decoder_input_ids: start });
  const scores = logits.data;
  const vocab = logits.dims[logits.dims.length - 1];
  const offset = scores.length - vocab; // the last (only) position
  let best = candidates[0];
  for (const candidate of candidates) {
    if (scores[offset + candidate[1]] > scores[offset + best[1]]) best = candidate;
  }
  return best[0];
}

/** Whisper writes things like [BLANK_AUDIO] or (music) for sounds that are not speech. */
function tidy(text) {
  return String(text || '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let loaded = null; // what was asked for: { model, cacheDir, device }

async function recognise(audio, languages) {
  const multilingual = !!asr.model.generation_config.is_multilingual;
  const language = multilingual ? (await detectLanguage(audio, languages)) || 'en' : null;
  const options = multilingual ? { language, task: 'transcribe' } : {};
  if (audio.length > 16000 * 29) Object.assign(options, { chunk_length_s: 30, stride_length_s: 5 });
  const out = await asr(audio, options);
  return { text: tidy(out.text), language };
}

process.on('message', async (message) => {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'load') {
    try {
      loaded = { model: message.model, cacheDir: message.cacheDir, device: message.device };
      await load(message.model, message.cacheDir, message.device);
      process.send({ type: 'ready', device: usedDevice });
    } catch (err) {
      process.send({ type: 'failed', message: String((err && err.message) || err) });
    }
  } else if (message.type === 'transcribe') {
    const started = Date.now();
    try {
      if (!asr) throw new Error('The speech model is not loaded.');
      const audio = message.audio instanceof Float32Array ? message.audio : new Float32Array(message.audio);
      const languages = Array.isArray(message.languages) ? message.languages.filter((x) => typeof x === 'string') : [];
      let result;
      let note = '';
      try {
        result = await recognise(audio, languages);
      } catch (err) {
        // The graphics card can refuse work when it is busy or its driver resets. Unless the user insisted
        // on it, load the model on the processor instead and do this recording again there.
        if (usedDevice !== 'graphics card' || !loaded || loaded.device === 'gpu') throw err;
        note = `the graphics card failed (${String((err && err.message) || err).slice(0, 160)}), so the processor is used from now on`;
        asr = null;
        await load(loaded.model, loaded.cacheDir, 'cpu');
        result = await recognise(audio, languages);
      }
      process.send({ type: 'result', id: message.id, ...result, device: usedDevice, note, ms: Date.now() - started });
    } catch (err) {
      process.send({ type: 'error', id: message.id, message: String((err && err.message) || err) });
    }
  }
});

// The app that started this process has gone: stop too.
process.on('disconnect', () => process.exit(0));
