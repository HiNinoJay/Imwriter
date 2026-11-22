const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ImwriterDesktop', Object.freeze({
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
