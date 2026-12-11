'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snip', {
  onImage: (handler) => ipcRenderer.on('snip-image', (_e, url) => handler(url)),
  ready: () => ipcRenderer.send('snip-ready'),
  done: (rect) => ipcRenderer.send('snip-done', rect),
  cancel: () => ipcRenderer.send('snip-cancel'),
});
