const {app, BrowserWindow, ipcMain} = require('electron');
const fs = require('fs');
const path = require('path');

// Portable mode: save inside "<exe-folder>/IPKbizpro-Data" when writable,
// otherwise fall back to "<AppData>/IPKbizpro/IPKbizpro-Data".
function resolveDataDir() {
  const exeDir = process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(app.getPath('exe'));
  const portableDir = path.join(exeDir, 'IPKbizpro-Data');
  try {
    fs.mkdirSync(portableDir, {recursive: true});
    const probe = path.join(portableDir, '.write-test');
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    return portableDir;
  } catch {
    const userDir = path.join(app.getPath('userData'), 'IPKbizpro-Data');
    fs.mkdirSync(userDir, {recursive: true});
    return userDir;
  }
}

const DATA_DIR = resolveDataDir();

function safeDataPath(filename) {
  const safeName = path.basename(String(filename || 'IPKbizpro_LiveData.json'));
  const target = path.resolve(DATA_DIR, safeName);
  if (!target.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid data file path.');
  }
  return target;
}

ipcMain.handle('ipk:folder-label', () => DATA_DIR);

ipcMain.handle('ipk:write-data', (_event, filename, content) => {
  try {
    const target = safeDataPath(filename);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, String(content || ''), 'utf8');
    fs.renameSync(tmp, target);
    return {ok: true, path: target};
  } catch (err) {
    return {ok: false, error: err instanceof Error ? err.message : 'Write failed'};
  }
});

ipcMain.handle('ipk:read-data', (_event, filename) => {
  try {
    const target = safeDataPath(filename);
    if (!fs.existsSync(target)) {
      return {ok: true, content: null};
    }
    return {ok: true, content: fs.readFileSync(target, 'utf8')};
  } catch (err) {
    return {ok: false, content: null, error: err instanceof Error ? err.message : 'Read failed'};
  }
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: 'IPKbizpro — Israr Business',
    icon: path.join(
      __dirname,
      '..',
      'public',
      process.platform === 'win32' ? 'icon.ico' : 'pwa-512x512.png',
    ),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Set APP_URL in env to connect to your live server for multi-device sync & AI routes.
  const remoteUrl = process.env.IPK_APP_URL || process.env.APP_URL;
  if (remoteUrl && /^https?:\/\//i.test(remoteUrl)) {
    win.loadURL(remoteUrl);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
