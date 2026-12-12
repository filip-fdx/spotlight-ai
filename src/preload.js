'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['shown', 'clear', 'attach', 'links', 'hiding', 'hidden', 'open-settings', 'state', 'busy', 'status', 'step', 'answer', 'error', 'confirm', 'confirm-closed', 'voice-start', 'voice-progress', 'text-index'];

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('get-state'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  command: (name, arg) => ipcRenderer.invoke('command', name, arg),
  instant: (text) => ipcRenderer.invoke('instant', text),
  instantRun: (id) => ipcRenderer.invoke('instant-run', id),
  instantPreview: (id) => ipcRenderer.invoke('instant-preview', id),
  ask: (text, options) => ipcRenderer.send('ask', text, options),
  voiceStart: () => ipcRenderer.send('voice-start'),
  voiceTranscribe: (samples) => ipcRenderer.invoke('voice-transcribe', samples),
  dropImage: () => ipcRenderer.send('drop-image'),
  stop: () => ipcRenderer.send('stop'),
  newChat: () => ipcRenderer.send('new-chat'),
  hide: () => ipcRenderer.send('hide'),
  backdropFrozen: () => ipcRenderer.send('backdrop-frozen'),
  resize: (height) => ipcRenderer.send('resize', height),
  setModel: (model) => ipcRenderer.send('set-model', model),
  confirmReply: (id, ok) => ipcRenderer.send('confirm-reply', { id, ok }),
  on: (event, handler) => {
    if (EVENTS.includes(event)) ipcRenderer.on(event, (_e, data) => handler(data));
  },
});
