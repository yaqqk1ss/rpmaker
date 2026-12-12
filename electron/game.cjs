const path = require('node:path');
const fs = require('node:fs');

const MARKER = '.rpmaker.json';
const MAX_PATH = 240;

function defaultDir(appData) {
  return path.join(appData, '.minecraft', 'resourcepacks');
}

function readConfig(userData) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(userData, 'game.json'), 'utf8'));
    return typeof raw?.dir === 'string' && raw.dir ? raw.dir : null;
  } catch { return null; }
}

function writeConfig(userData, dir) {
  const file = path.join(userData, 'game.json');
  if (!dir) { try { fs.unlinkSync(file); } catch { } return; }
  fs.writeFileSync(file, JSON.stringify({ dir }));
}

function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function resolveDir(userData, appData) {
  const custom = readConfig(userData);
  const def = defaultDir(appData);
  if (custom) return { dir: custom, isDefault: false, exists: isDir(custom) };
  const mc = path.dirname(def);
  if (isDir(def)) return { dir: def, isDefault: true, exists: true };
  return { dir: def, isDefault: true, exists: isDir(mc) };
}

function safeRel(rel) {
  if (typeof rel !== 'string' || !rel || rel.length > MAX_PATH) return null;
  if (/[\\:*?"<>|\0]/.test(rel) || rel.startsWith('/') || rel.endsWith('/')) return null;
  const parts = rel.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..' || p.trim() !== p)) return null;
  return parts.join('/');
}

function safeName(name) {
  const cleaned = String(name ?? '').replace(/[\\/:*?"<>|\0]+/g, '').replace(/[. ]+$/g, '').trim().slice(0, 60);
  return cleaned || 'RPMaker pack';
}

function readMarker(folder) {
  try { return JSON.parse(fs.readFileSync(path.join(folder, MARKER), 'utf8')); } catch { return null; }
}

function findFolder(base, packId) {
  let entries = [];
  try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const folder = path.join(base, e.name);
    const m = readMarker(folder);
    if (m && m.packId === packId) return { name: e.name, folder, marker: m };
  }
  return null;
}

function freeName(base, wanted) {
  if (!fs.existsSync(path.join(base, wanted))) return wanted;
  const tagged = `${wanted} (RPMaker)`;
  if (!fs.existsSync(path.join(base, tagged))) return tagged;
  for (let i = 2; i < 100; i++) {
    const n = `${wanted} (RPMaker ${i})`;
    if (!fs.existsSync(path.join(base, n))) return n;
  }
  return `${wanted} (RPMaker ${Date.now()})`;
}

function inside(root, target) {
  const r = path.resolve(root) + path.sep;
  return path.resolve(target).startsWith(r);
}

function writeFileAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.rpmtmp';
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch {
    try { fs.unlinkSync(tmp); } catch { }
    fs.writeFileSync(file, data);
  }
}

function pruneEmpty(root, file) {
  let dir = path.dirname(file);
  while (inside(root, dir)) {
    try { fs.rmdirSync(dir); } catch { return; }
    dir = path.dirname(dir);
  }
}

function install(cfg, req) {
  if (!cfg.exists) return { ok: false, error: 'noDir' };
  if (!req || typeof req.packId !== 'string' || !req.packId || req.packId.length > 100) return { ok: false, error: 'invalid' };
  const mode = req.mode === 'delta' ? 'delta' : 'full';
  const files = Array.isArray(req.files) ? req.files : [];
  const remove = Array.isArray(req.remove) ? req.remove : [];
  const writes = [];
  for (const f of files) {
    const rel = safeRel(f?.path);
    if (!rel || !(f.data instanceof Uint8Array || typeof f.data === 'string')) return { ok: false, error: 'invalid' };
    writes.push([rel, Buffer.from(f.data)]);
  }
  const removals = [];
  for (const r of remove) {
    const rel = safeRel(r);
    if (!rel) return { ok: false, error: 'invalid' };
    removals.push(rel);
  }

  fs.mkdirSync(cfg.dir, { recursive: true });
  let found = findFolder(cfg.dir, req.packId);
  if (!found) {
    if (mode === 'delta') return { ok: false, error: 'notInstalled' };
    const name = freeName(cfg.dir, safeName(req.name));
    const folder = path.join(cfg.dir, name);
    fs.mkdirSync(folder, { recursive: true });
    found = { name, folder, marker: { packId: req.packId, files: [] } };
  }
  const { folder } = found;
  const known = new Set(Array.isArray(found.marker.files) ? found.marker.files : []);

  try {
    const written = new Set();
    for (const [rel, data] of writes) {
      const target = path.join(folder, ...rel.split('/'));
      if (!inside(folder, target)) return { ok: false, error: 'invalid' };
      writeFileAtomic(target, data);
      written.add(rel);
      known.add(rel);
    }
    let removed = 0;
    const drop = mode === 'full' ? [...known].filter((k) => !written.has(k)) : removals;
    for (const rel of drop) {
      if (written.has(rel)) continue;
      const target = path.join(folder, ...rel.split('/'));
      if (!inside(folder, target)) continue;
      if (known.has(rel) || mode === 'delta') {
        try { fs.unlinkSync(target); removed++; } catch { }
        pruneEmpty(folder, target);
      }
      known.delete(rel);
    }
    fs.writeFileSync(path.join(folder, MARKER), JSON.stringify({ packId: req.packId, name: safeName(req.name), updatedAt: Date.now(), files: [...known] }));
    return { ok: true, folder: found.name, path: folder, written: writes.length, removed };
  } catch (e) {
    return { ok: false, error: 'write', detail: String(e && e.message || e) };
  }
}

module.exports = { MARKER, defaultDir, readConfig, writeConfig, resolveDir, install, findFolder, safeRel, safeName };
