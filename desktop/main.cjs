const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

let dataFolder = null;

async function loadDataFolder() {
  const currentSettings = path.join(app.getPath('userData'), 'storage.json');
  const oldSettings = path.join(app.getPath('appData'), 'iamwriter', 'storage.json');
  try {
    const saved = JSON.parse(await fs.readFile(currentSettings, 'utf8'));
    dataFolder = typeof saved.folder === 'string' ? saved.folder : null;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('Unable to load Imwriter data folder preference', error);
      return;
    }
    try {
      const saved = JSON.parse(await fs.readFile(oldSettings, 'utf8'));
      if (typeof saved.folder === 'string') await saveDataFolder(saved.folder);
    } catch (legacyError) {
      if (legacyError.code !== 'ENOENT') console.error('Unable to migrate previous data folder preference', legacyError);
    }
  }
}

async function saveDataFolder(folder) {
  dataFolder = folder;
  const settingsFile = path.join(app.getPath('userData'), 'storage.json');
  await fs.mkdir(path.dirname(settingsFile), { recursive: true });
  await fs.writeFile(settingsFile, JSON.stringify({ folder }), 'utf8');
}

ipcMain.handle('window:is-full-screen', event => Boolean(BrowserWindow.fromWebContents(event.sender)?.isFullScreen()));
ipcMain.handle('storage:get-folder', () => dataFolder);
ipcMain.handle('storage:choose-folder', async () => {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
  if (result.canceled || !result.filePaths[0]) return null;
  await saveDataFolder(result.filePaths[0]);
  return result.filePaths[0];
});
ipcMain.handle('storage:read', async () => {
  if (!dataFolder) throw new Error('请先选择数据文件夹。');
  const currentFile = path.join(dataFolder, 'imwriter-data.json');
  try {
    return await fs.readFile(currentFile, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    try {
      const legacyContents = await fs.readFile(path.join(dataFolder, 'iamwriter-data.json'), 'utf8');
      await fs.writeFile(currentFile, legacyContents, 'utf8');
      return legacyContents;
    } catch (legacyError) {
      if (legacyError.code === 'ENOENT') return null;
      throw legacyError;
    }
  }
});
ipcMain.handle('storage:write', async (_event, contents) => {
  if (!dataFolder) throw new Error('请先选择数据文件夹。');
  if (typeof contents !== 'string') throw new Error('写入内容格式不正确。');
  const target = path.join(dataFolder, 'imwriter-data.json');
  const temporary = `${target}.tmp`;
  await fs.writeFile(temporary, contents, 'utf8');
  await fs.rename(temporary, target);
});

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 640,
    title: '',
    backgroundColor: '#eeebe3',
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 16, y: 10 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  const sendFullScreenState = () => window.webContents.send('window:full-screen-changed', window.isFullScreen());
  window.on('enter-full-screen', sendFullScreenState);
  window.on('leave-full-screen', sendFullScreenState);
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (['https:', 'http:'].includes(new URL(url).protocol)) shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== window.webContents.getURL() && ['https:', 'http:'].includes(new URL(url).protocol)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });
  window.loadFile(path.join(__dirname, '..', 'index.html'));
}

app.whenReady().then(async () => {
  await loadDataFolder();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
