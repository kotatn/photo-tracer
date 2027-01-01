'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  boot: () => ipcRenderer.invoke('boot'),
  settings: (patch) => ipcRenderer.invoke('settings', patch),
  pickFiles: () => ipcRenderer.invoke('pick-files'),
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  addDropped: (list) => ipcRenderer.invoke('add-paths', list.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
  link: (text) => ipcRenderer.invoke('link', text),
  lookUp: (text) => ipcRenderer.invoke('look-up', text),
  openPost: (text) => ipcRenderer.invoke('open-post', text),
  copy: (text) => ipcRenderer.invoke('copy', text),
  forget: (ids) => ipcRenderer.invoke('forget', ids),
  preview: (id, size) => ipcRenderer.invoke('preview', id, size),
  embedded: (id, tag) => ipcRenderer.invoke('embedded', id, tag),
  analyze: (ids) => ipcRenderer.invoke('analyze', ids),
  related: (id) => ipcRenderer.invoke('related', id),
  clean: (id) => ipcRenderer.invoke('clean', id),
  report: (id) => ipcRenderer.invoke('report', id),
  map: (id) => ipcRenderer.invoke('map', id),
  onProgress: (fn) => ipcRenderer.on('progress', (_e, data) => fn(data)),
  onResults: (fn) => ipcRenderer.on('results', (_e, data) => fn(data)),
});
