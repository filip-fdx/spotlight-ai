'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['tb-show', 'tb-hide', 'tb-start', 'tb-text', 'tb-error'];

contextBridge.exposeInMainWorld('tb', {
  act: (kind) => ipcRenderer.send('tb-act', kind),
  close: () => ipcRenderer.send('tb-close'),
  copy: () => ipcRenderer.send('tb-copy'),
  ask: (question) => ipcRenderer.send('tb-ask', question),
  resize: (height) => ipcRenderer.send('tb-resize', height),
  on: (event, handler) => {
    if (EVENTS.includes(event)) ipcRenderer.on(event, (_e, data) => handler(data));
  },
});
