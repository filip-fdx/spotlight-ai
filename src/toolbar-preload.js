'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['tb-show', 'tb-hide', 'tb-start', 'tb-text', 'tb-error', 'tb-note'];

contextBridge.exposeInMainWorld('tb', {
  act: (kind) => ipcRenderer.send('tb-act', kind),
  close: () => ipcRenderer.send('tb-close'),
  backdropFrozen: () => ipcRenderer.send('backdrop-frozen'),
  copy: () => ipcRenderer.send('tb-copy'),
  replace: () => ipcRenderer.send('tb-replace'),
  rewrite: (instruction, label) => ipcRenderer.send('tb-rewrite', instruction, label),
  ask: (question) => ipcRenderer.send('tb-ask', question),
  resize: (height) => ipcRenderer.send('tb-resize', height),
  on: (event, handler) => {
    if (EVENTS.includes(event)) ipcRenderer.on(event, (_e, data) => handler(data));
  },
});
