'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lutrepHost', {
  status: () => ipcRenderer.invoke('resolve:status'),
  grabFrame: () => ipcRenderer.invoke('resolve:grabFrame'),
  applyLut: (cube, label) => ipcRenderer.invoke('resolve:applyLut', cube, label),
  saveCube: (cube, name) => ipcRenderer.invoke('file:saveCube', cube, name),
  revealLuts: () => ipcRenderer.invoke('file:revealLuts'),
  checkUpdate: () => ipcRenderer.invoke('app:checkUpdate'),
  openDownloadPage: () => ipcRenderer.invoke('app:openDownloadPage'),
});
