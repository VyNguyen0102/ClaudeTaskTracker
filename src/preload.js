'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  call: async (name, ...args) => { const r = await ipcRenderer.invoke('call', name, args); if (r.error) throw new Error(r.error); return r.value; },
  onChanged: (f) => ipcRenderer.on('changed', () => f()),
  onActivity: (f) => ipcRenderer.on('activity', (_, a) => f(a)),
  mac: process.platform === 'darwin',
});
