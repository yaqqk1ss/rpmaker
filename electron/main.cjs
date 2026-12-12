const { app, BrowserWindow, ipcMain, dialog, shell, session, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const JSZip = require('jszip');
const game = require('./game.cjs');

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const PROD_URL = 'https://rpmaker.xyz';
const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const TEX_PREFIX = 'assets/minecraft/textures/';
const SOUND_PREFIX = 'assets/minecraft/sounds/';
const SOUND_CATALOG_PATHS = [
  'random/click.ogg', 'random/levelup.ogg', 'damage/hit1.ogg', 'random/orb.ogg', 'random/pop.ogg',
  'entity/player/attack/crit1.ogg', 'item/totem/use_totem.ogg', 'random/eat1.ogg', 'random/drink.ogg',
  'block/chest/open.ogg', 'block/chest/close1.ogg', 'random/anvil_use.ogg', 'note/harp.ogg',
  'mob/villager/yes1.ogg', 'mob/villager/no1.ogg', 'mob/villager/haggle1.ogg', 'mob/creeper/say1.ogg',
  'random/explode1.ogg', 'mob/zombie/say1.ogg', 'mob/enderdragon/growl1.ogg', 'music/menu/beginning_2.ogg',
];

const MANUAL_DIR = app.isPackaged ? path.join(process.resourcesPath, 'vanilla') : path.join(__dirname, '..', 'vanilla');
let CACHE_DIR;

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 1100, minHeight: 700,
    frame: false, backgroundColor: '#101217', show: false, title: 'RPMaker',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      webSecurity: true, allowRunningInsecureContent: false, devTools: !app.isPackaged,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.once('ready-to-show', () => win.show());
  win.on('maximize', () => win.webContents.send('win:maximized', true));
  win.on('unmaximize', () => win.webContents.send('win:maximized', false));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('update-target-url', (e) => e.preventDefault());
  win.webContents.on('will-navigate', (e, url) => {
    const base = DEV_URL ?? PROD_URL;
    if (new URL(url).origin === new URL(base).origin) return;
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  const base = DEV_URL ?? PROD_URL;
  win.webContents.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    win.loadURL(
      'data:text/html,' + encodeURIComponent(
        `<body style="background:#101217;color:#eee;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0">
          <div style="text-align:center"><p>Нет подключения к интернету (${desc}).</p>
          <button onclick="location.href=${JSON.stringify(base)}" style="padding:8px 16px;cursor:pointer">Повторить</button></div>
        </body>`,
      ),
    );
  });
  win.loadURL(base);
}

ipcMain.on('win:minimize', () => win?.minimize());
ipcMain.on('win:toggleMaximize', () => (win?.isMaximized() ? win.unmaximize() : win?.maximize()));
ipcMain.on('win:close', () => win?.close());
ipcMain.handle('win:isMaximized', () => !!win?.isMaximized());

const zipCache = new Map();

function listSources() {
  const out = new Map();
  const scan = (dir, kind) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory() && fs.existsSync(path.join(dir, e.name, TEX_PREFIX))) {
        if (!out.has(e.name)) out.set(e.name, { id: e.name, type: 'folder', file: path.join(dir, e.name), kind });
      } else if (/\.(jar|zip)$/i.test(e.name)) {
        const id = e.name.replace(/\.(jar|zip)$/i, '');
        if (!out.has(id)) out.set(id, { id, type: 'archive', file: path.join(dir, e.name), kind });
      }
    }
  };
  scan(CACHE_DIR, 'auto');
  scan(MANUAL_DIR, 'manual');
  return [...out.values()];
}

async function openZip(file) {
  if (!zipCache.has(file)) zipCache.set(file, JSZip.loadAsync(fs.readFileSync(file)));
  return zipCache.get(file);
}

function parsePackVersion(json) {
  const pv = json?.pack_version;
  if (pv == null) return null;
  if (typeof pv === 'number') return [pv, 0];
  if (pv.resource_major != null) return [pv.resource_major, pv.resource_minor ?? 0];
  if (pv.resource != null) return [pv.resource, 0];
  return null;
}

async function formatOf(src) {
  try {
    if (src.type === 'folder') {
      const p = path.join(src.file, 'version.json');
      return fs.existsSync(p) ? parsePackVersion(JSON.parse(fs.readFileSync(p, 'utf8'))) : null;
    }
    const f = (await openZip(src.file)).file('version.json');
    return f ? parsePackVersion(JSON.parse(await f.async('string'))) : null;
  } catch { return null; }
}

let manifestPromise;
function getManifest() {
  if (!manifestPromise) {
    manifestPromise = (async () => {
      const cached = path.join(CACHE_DIR, 'manifest.json');
      try {
        const res = await fetch(MANIFEST_URL);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await res.json();
        fs.writeFileSync(cached, JSON.stringify(json));
        return json;
      } catch (e) {
        manifestPromise = undefined;
        if (fs.existsSync(cached)) return JSON.parse(fs.readFileSync(cached, 'utf8'));
        throw e;
      }
    })();
  }
  return manifestPromise;
}

ipcMain.handle('vanilla:releases', async () => {
  try {
    const m = await getManifest();
    return m.versions
      .filter((v) => v.type === 'release' && v.releaseTime >= '2013-07-01')
      .map((v) => ({ id: v.id, releaseTime: v.releaseTime }));
  } catch { return null; }
});

const downloads = new Map();

async function downloadVersion(id) {
  const send = (p) => win?.webContents.send('vanilla:progress', { id, ...p });
  const manifest = await getManifest();
  const entry = manifest.versions.find((v) => v.id === id);
  if (!entry) throw new Error('unknown-version');
  const meta = await (await fetch(entry.url)).json();
  const client = meta.downloads?.client;
  if (!client) throw new Error('no-client');

  send({ stage: 'download', received: 0, total: client.size });
  const res = await fetch(client.url);
  if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0, lastSent = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (received - lastSent > 256 * 1024) { lastSent = received; send({ stage: 'download', received, total: client.size }); }
  }
  const jar = Buffer.concat(chunks);
  if (crypto.createHash('sha1').update(jar).digest('hex') !== client.sha1) throw new Error('checksum');

  send({ stage: 'extract', received, total: client.size });
  const src = await JSZip.loadAsync(jar);
  const out = new JSZip();
  for (const [name, f] of Object.entries(src.files)) {
    if (f.dir) continue;
    if ((name.startsWith(TEX_PREFIX) && /\.(png|mcmeta)$/.test(name)) || name === 'version.json') {
      out.file(name, await f.async('nodebuffer'));
    }
  }

  try {
    send({ stage: 'extract', received, total: client.size });
    const assetIndex = await (await fetch(meta.assetIndex.url)).json();
    for (const rel of SOUND_CATALOG_PATHS) {
      const obj = assetIndex.objects?.['minecraft/sounds/' + rel];
      if (!obj?.hash) continue;
      const r = await fetch(`https://resources.download.minecraft.net/${obj.hash.slice(0, 2)}/${obj.hash}`);
      if (!r.ok) continue;
      out.file(SOUND_PREFIX + rel, Buffer.from(await r.arrayBuffer()));
    }
  } catch { }

  const bytes = await out.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
  const target = path.join(CACHE_DIR, `${id}.zip`);
  fs.writeFileSync(target + '.part', bytes);
  fs.renameSync(target + '.part', target);
  send({ stage: 'done', received, total: client.size });
}

async function hasSounds(src) {
  try {
    if (src.type === 'folder') return fs.existsSync(path.join(src.file, SOUND_PREFIX));
    const zip = await openZip(src.file);
    return Object.keys(zip.files).some((n) => n.startsWith(SOUND_PREFIX) && n.endsWith('.ogg'));
  } catch { return false; }
}

ipcMain.handle('vanilla:ensure', async (_e, id) => {
  let src = listSources().find((s) => s.id === id);
  if (src && src.kind === 'auto' && !(await hasSounds(src))) {
    zipCache.delete(src.file);
    try { fs.unlinkSync(src.file); } catch { }
    src = null;
  }
  if (!src) {
    if (!downloads.has(id)) downloads.set(id, downloadVersion(id).finally(() => downloads.delete(id)));
    try { await downloads.get(id); } catch (e) {
      win?.webContents.send('vanilla:progress', { id, stage: 'error' });
      return { ok: false, error: String(e.message || e) };
    }
    src = listSources().find((s) => s.id === id);
  }
  return src ? { ok: true, format: await formatOf(src) } : { ok: false, error: 'missing' };
});

ipcMain.handle('vanilla:versions', () => listSources().map(({ id, kind }) => ({ id, kind })));

function walk(dir, base, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, base, acc);
    else if (e.name.endsWith('.png')) acc.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return acc;
}

ipcMain.handle('vanilla:list', async (_e, version) => {
  const src = listSources().find((s) => s.id === version);
  if (!src) return [];
  if (src.type === 'folder') {
    const base = path.join(src.file, TEX_PREFIX);
    return walk(base, base, []);
  }
  const zip = await openZip(src.file);
  return Object.keys(zip.files).filter((n) => n.startsWith(TEX_PREFIX) && n.endsWith('.png')).map((n) => n.slice(TEX_PREFIX.length));
});

ipcMain.handle('vanilla:read', async (_e, version, rel) => {
  if (typeof rel !== 'string' || rel.includes('..')) return null;
  const src = listSources().find((s) => s.id === version);
  if (!src) return null;
  let data;
  if (src.type === 'folder') {
    const p = path.join(src.file, TEX_PREFIX, rel);
    if (!fs.existsSync(p)) return null;
    data = fs.readFileSync(p);
  } else {
    const f = (await openZip(src.file)).file(TEX_PREFIX + rel);
    if (!f) return null;
    data = await f.async('nodebuffer');
  }
  return 'data:image/png;base64,' + data.toString('base64');
});

ipcMain.handle('vanilla:readSound', async (_e, version, rel) => {
  if (typeof rel !== 'string' || rel.includes('..')) return null;
  const src = listSources().find((s) => s.id === version);
  if (!src) return null;
  let data;
  if (src.type === 'folder') {
    const p = path.join(src.file, SOUND_PREFIX, rel);
    if (!fs.existsSync(p)) return null;
    data = fs.readFileSync(p);
  } else {
    const f = (await openZip(src.file)).file(SOUND_PREFIX + rel);
    if (!f) return null;
    data = await f.async('nodebuffer');
  }
  return 'data:audio/ogg;base64,' + data.toString('base64');
});

ipcMain.handle('vanilla:openFolder', () => shell.openPath(CACHE_DIR));

ipcMain.handle('file:saveZip', async (_e, name, bytes, title) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: title || 'Export', defaultPath: `${name}.zip`,
    filters: [{ name: 'Resource pack', extensions: ['zip'] }],
  });
  if (canceled || !filePath) return null;
  fs.writeFileSync(filePath, Buffer.from(bytes));
  shell.showItemInFolder(filePath);
  return filePath;
});

function trusted(e) {
  try { return new URL(e.senderFrame.url).origin === new URL(DEV_URL ?? PROD_URL).origin; } catch { return false; }
}

const gameConfig = () => game.resolveDir(app.getPath('userData'), app.getPath('appData'));

ipcMain.handle('game:config', (e) => (trusted(e) ? gameConfig() : null));

ipcMain.handle('game:pickDir', async (e) => {
  if (!trusted(e)) return null;
  const cur = gameConfig();
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    properties: ['openDirectory'], defaultPath: cur.exists ? cur.dir : app.getPath('appData'),
  });
  if (canceled || !filePaths[0]) return null;
  game.writeConfig(app.getPath('userData'), filePaths[0]);
  return gameConfig();
});

ipcMain.handle('game:resetDir', (e) => {
  if (!trusted(e)) return null;
  game.writeConfig(app.getPath('userData'), null);
  return gameConfig();
});

ipcMain.handle('game:install', (e, req) => (trusted(e) ? game.install(gameConfig(), req) : { ok: false, error: 'denied' }));

ipcMain.handle('game:openFolder', async (e, packId) => {
  if (!trusted(e)) return false;
  const cfg = gameConfig();
  const found = cfg.exists && typeof packId === 'string' ? game.findFolder(cfg.dir, packId) : null;
  const target = found ? found.folder : cfg.exists ? cfg.dir : null;
  if (!target) return false;
  return (await shell.openPath(target)) === '';
});

app.whenReady().then(() => {
  CACHE_DIR = path.join(app.getPath('userData'), 'vanilla-cache');
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'clipboard-sanitized-write'));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'clipboard-sanitized-write');
  if (app.isPackaged) Menu.setApplicationMenu(null);
  createWindow();
});
app.on('window-all-closed', () => app.quit());
