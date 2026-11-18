const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

let dataFolder = null;

async function loadDataFolder() {
  try {
    const saved = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'storage.json'), 'utf8'));
    dataFolder = typeof saved.folder === 'string' ? saved.folder : null;
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Unable to load data folder preference', error);
  }
}

async function saveDataFolder(folder) {
  dataFolder = folder;
  const settingsFile = path.join(app.getPath('userData'), 'storage.json');
  await fs.mkdir(path.dirname(settingsFile), { recursive: true });
  await fs.writeFile(settingsFile, JSON.stringify({ folder }), 'utf8');
}

ipcMain.handle('storage:get-folder', () => dataFolder);
ipcMain.handle('storage:choose-folder', async () => {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
  if (result.canceled || !result.filePaths[0]) return null;
  await saveDataFolder(result.filePaths[0]);
  return result.filePaths[0];
});
ipcMain.handle('storage:read', async () => {
  if (!dataFolder) throw new Error('请先选择数据文件夹。');
  try {
    return await fs.readFile(path.join(dataFolder, 'iamwriter-data.json'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
});
ipcMain.handle('storage:write', async (_event, contents) => {
  if (!dataFolder) throw new Error('请先选择数据文件夹。');
  if (typeof contents !== 'string') throw new Error('写入内容格式不正确。');
  const target = path.join(dataFolder, 'iamwriter-data.json');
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
    title: 'iamwriter',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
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
