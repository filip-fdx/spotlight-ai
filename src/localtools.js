'use strict';
/**
 * Tools implemented by this app itself rather than Desktop Commander.
 *
 * open_app exists because small models are bad at guessing how to start a
 * program from PowerShell: they try `Start-Process "Visual Studio Code"`, it
 * fails, and they conclude the app is not installed. Here the app is looked up
 * by name in the Start menu (classic and Store apps alike) and launched from there.
 */
const { execFile } = require('child_process');

const SPECS = [
  {
    type: 'function',
    function: {
      name: 'open_app',
      description: 'Open an installed application by its name, for example "Visual Studio Code", "Chrome" or "Spotify". Always use this to start apps. It finds the app in the Start menu, so no path is needed.',
      parameters: {
        type: 'object',
        properties: { name: { type: 'string', description: 'The app name as a person would say it.' } },
        required: ['name'],
      },
    },
  },
];

const ALIASES = {
  'vs code': 'visual studio code', vscode: 'visual studio code', code: 'visual studio code',
  chrome: 'google chrome', edge: 'microsoft edge', explorer: 'file explorer', 'file manager': 'file explorer',
  files: 'file explorer', calc: 'calculator', cmd: 'command prompt', 'task manager': 'task manager',
  paint: 'paint', word: 'word', excel: 'excel', powerpoint: 'powerpoint', settings: 'settings',
};
const NOISE = /\b(uninstall|readme|help|website|documentation|release notes|license|manual)\b/;

function powershell(script, timeout = 20000) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

let cache = null;
async function startApps(refresh) {
  if (!cache || refresh) {
    const out = await powershell('[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress');
    cache = [].concat(JSON.parse(out.trim() || '[]')).filter((a) => a && a.Name && a.AppID);
  }
  return cache;
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim();

function score(query, name) {
  const n = norm(name);
  if (!n || !query) return 0;
  let s = 0;
  if (n === query) s = 100;
  else if (n.startsWith(query + ' ')) s = 85;
  else if (query.split(' ').every((w) => n.split(' ').includes(w))) s = 75;
  else if (n.includes(query)) s = 60;
  else if (n.length > 3 && query.includes(n)) s = 50;
  else if (query.split(' ').filter((w) => w.length > 2).some((w) => n.split(' ').includes(w))) s = 25;
  if (s && NOISE.test(n)) s -= 40;
  return s - Math.min(n.length, 60) / 100; // prefer the shorter, more exact name
}

/** Best Start-menu match for a spoken app name, or null. */
function findApp(apps, name) {
  let query = norm(name).replace(/^(the|open|launch|start) /, '').replace(/ (app|application|program)$/, '');
  query = ALIASES[query] || query;
  const ranked = apps.map((a) => ({ app: a, s: score(query, a.Name) })).sort((a, b) => b.s - a.s);
  return { best: ranked[0] && ranked[0].s >= 50 ? ranked[0].app : null, near: ranked.filter((r) => r.s > 0).slice(0, 5).map((r) => r.app.Name) };
}

async function openApp(args) {
  const name = String(args.name || '').trim();
  if (!name) return { text: 'ERROR: give the app name.', isError: true };
  let found = findApp(await startApps(false), name);
  if (!found.best) found = findApp(await startApps(true), name); // maybe installed since we last looked
  if (!found.best) {
    const hint = found.near.length ? ` Similar installed apps: ${found.near.join(', ')}. If one of those is meant, call open_app again with that exact name.` : '';
    return { text: `No installed app is called "${name}".${hint}`, isError: true };
  }
  // explorer.exe hands the launch to the shell and always exits non-zero, so its result is ignored.
  await new Promise((resolve) => execFile('explorer.exe', [`shell:AppsFolder\\${found.best.AppID}`], { windowsHide: true }, () => resolve()));
  return { text: `Opened ${found.best.Name}.`, isError: false };
}

const HANDLERS = { open_app: openApp };

const AVAILABLE = {}; // tool name -> function saying whether the tool is offered right now

/**
 * Add a tool implemented elsewhere (the main process adds several).
 * `available` can switch it off, for example web search when no search key is set.
 */
function register(spec, handler, available) {
  SPECS.push(spec);
  HANDLERS[spec.function.name] = handler;
  if (available) AVAILABLE[spec.function.name] = available;
}

const offered = (name) => name in HANDLERS && (!AVAILABLE[name] || AVAILABLE[name]());

module.exports = {
  get specs() { return SPECS.filter((s) => offered(s.function.name)); },
  register,
  has: offered,
  call: (name, args, signal) => HANDLERS[name](args || {}, signal),
  findApp,
  startApps,
};
