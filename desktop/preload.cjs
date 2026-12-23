const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ImwriterDesktop', Object.freeze({
  openPdf: bytes => ipcRenderer.invoke('pdf:open', bytes),
  chooseMarkdown: () => ipcRenderer.invoke('markdown:choose'),
  readMarkdown: file => ipcRenderer.invoke('markdown:read', file),
  saveWord: (name, bytes) => ipcRenderer.invoke('markdown:save-word', name, bytes),
  testNotification: () => ipcRenderer.invoke('notification:test'),
  showNotification: (title, body) => ipcRenderer.invoke('notification:show', title, body),
  hasMailCredential: () => ipcRenderer.invoke('mail:has-credential'),
  saveMailCredential: password => ipcRenderer.invoke('mail:save-credential', password),
  testMail: (config, password) => ipcRenderer.invoke('mail:test', config, password),
  getFolder: () => ipcRenderer.invoke('storage:get-folder'),
  chooseFolder: () => ipcRenderer.invoke('storage:choose-folder'),
  readData: () => ipcRenderer.invoke('storage:read'),
  writeData: contents => ipcRenderer.invoke('storage:write', contents),
  isFullScreen: () => ipcRenderer.invoke('window:is-full-screen'),
  onFullScreenChange: callback => {
    const listener = (_event, value) => callback(Boolean(value));
    ipcRenderer.on('window:full-screen-changed', listener);
    return () => ipcRenderer.removeListener('window:full-screen-changed', listener);
  }
}));
