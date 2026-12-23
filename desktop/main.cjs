const { app, BrowserWindow, dialog, ipcMain, shell, safeStorage, Notification } = require('electron');
const { sendTestMail } = require('./mail.cjs');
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

function mailSecretPath() { return path.join(app.getPath('userData'), 'mail-credential.bin'); }

async function readMailSecret() {
  try {
    const encrypted = await fs.readFile(mailSecretPath());
    if (!safeStorage.isEncryptionAvailable()) return '';
    return safeStorage.decryptString(encrypted);
  } catch { return ''; }
}

ipcMain.handle('mail:has-credential', async () => Boolean(await readMailSecret()));
ipcMain.handle('mail:save-credential', async (_event, password) => {
  if (typeof password !== 'string' || !password || password.length > 1024) throw new Error('授权码格式不正确。');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('系统无法安全保存授权码，请检查系统钥匙串。');
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await fs.writeFile(mailSecretPath(), safeStorage.encryptString(password), { mode: 0o600 });
});
ipcMain.handle('mail:test', async (_event, config, password) => {
  const credential = typeof password === 'string' && password ? password : await readMailSecret();
  await sendTestMail(config, credential);
});

ipcMain.handle('notification:test', () => {
  if (!Notification.isSupported()) throw new Error('当前系统不支持桌面通知。');
  const notification = new Notification({
    title: 'Imwriter',
    body: '这是一条来自 Imwriter 的测试通知。'
  });
  notification.show();
});

ipcMain.handle('notification:show', (_event, title, body) => {
  if (!Notification.isSupported()) throw new Error('当前系统不支持桌面通知。');
  new Notification({
    title: String(title || 'Imwriter').slice(0, 100),
    body: String(body || '').slice(0, 500)
  }).show();
});

async function readMarkdownFile(file) {
  if (typeof file !== 'string' || !/\.(md|markdown)$/i.test(file)) throw new Error('请选择 Markdown 文件。');
  return { name: path.basename(file), path: file, text: await fs.readFile(file, 'utf8') };
}

ipcMain.handle('markdown:choose', async event => {
  const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    properties: ['openFile'], filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }]
  });
  return result.canceled || !result.filePaths[0] ? null : readMarkdownFile(result.filePaths[0]);
});
ipcMain.handle('markdown:read', (_event, file) => readMarkdownFile(file));
ipcMain.handle('markdown:save-word', async (event, name, bytes) => {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > 100 * 1024 * 1024) throw new Error('Word 文件格式不正确。');
  const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
    defaultPath: path.basename(String(name || '稿件.docx')),
    filters: [{ name: 'Word 文档', extensions: ['docx'] }]
  });
  if (result.canceled || !result.filePath) return false;
  await fs.writeFile(result.filePath, Buffer.from(bytes));
  return true;
});

ipcMain.handle('pdf:open', async (_event, bytes) => {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > 100 * 1024 * 1024 ||
      Buffer.from(bytes.subarray(0, 5)).toString() !== '%PDF-') throw new Error('PDF 文件格式不正确。');
  const http = require('node:http');
  const { randomUUID } = require('node:crypto');
  const route = '/' + randomUUID() + '.pdf';
  const pdf = Buffer.from(bytes);
  const server = http.createServer((request, response) => {
    if (request.url !== route || !['GET', 'HEAD'].includes(request.method)) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': pdf.length, 'Content-Disposition': 'inline', 'Cache-Control': 'no-store' });
    response.end(request.method === 'HEAD' ? undefined : pdf);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const timeout = setTimeout(() => server.close(), 15 * 60 * 1000);
  timeout.unref();
  try { await shell.openExternal('http://127.0.0.1:' + server.address().port + route); }
  catch (error) { clearTimeout(timeout); server.close(); throw error; }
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
