const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('iamwriterDesktop', Object.freeze({
  getFolder: () => ipcRenderer.invoke('storage:get-folder'),
  chooseFolder: () => ipcRenderer.invoke('storage:choose-folder'),
  readData: () => ipcRenderer.invoke('storage:read'),
  writeData: contents => ipcRenderer.invoke('storage:write', contents)
}));
