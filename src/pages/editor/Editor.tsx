import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft, Brush, Eraser, PaintBucket, Pipette, Slash, Square, SunMoon, Undo2, Redo2, Grid3x3,
  FlipHorizontal2, ZoomIn, ZoomOut, Plus, Search, Trash2, Eye, RotateCcw, Upload, Maximize2, Download,
  Loader2, Check, Crown, Palette as PaletteIcon, Settings2, Layers, Music2, Move, Replace, ArrowRight, BoxSelect, Film, Gamepad2,
} from 'lucide-react';
import { exportPack, fingerprint, getPack, isUnchangedCopy, TextureEntry, usePack, usePacks } from '../../lib/packs';
import { useCollab } from '../../lib/collab';
import { useGame } from '../../lib/game';
import { applyPlan, Applied, Choice, Plan } from '../../lib/migrate';
import { GameModal } from './GameModal';
import { MigrateModal } from './MigrateModal';
import { Recolor, recolorPixels } from '../../lib/recolor';
import {
  AnimMeta, animEntry, convertAnimations, DEFAULT_FRAMETIME, framesOf, MAX_FRAMES, plainEntry, recoloredEntry, splitFrames, withFrame,
} from '../../lib/anim';
import { useAuth } from '../../lib/auth';
import {
  BaseCatalog, categoryOf, clonePixels, getCatalog, loadPixels, matchesQuery, Pixels, prettyName, readBase, useVanillaProgress,
} from '../../lib/textures';
import { useVersions } from '../../lib/versions';
import { useT } from '../../i18n';
import { compositeLayers, matchColor, MAX_BRUSH_SIZE, MIN_ZOOM, rgbaCss, Tool, useEditor } from './store';
import { PixelCanvas } from './PixelCanvas';
import { Palette } from './Palette';
import { Preview } from './Preview';
import { LayersPanel } from './LayersPanel';
import { PackPanel } from './PackPanel';
import { RecolorModal } from './RecolorModal';
import { InventoryAnimModal } from './InventoryAnimModal';
import { INV_TEXTURE, inventoryTextureFor, InvAnimMeta, withInvAnim, withoutInvAnim } from '../../lib/invAnim';
import { AnimBar } from './AnimBar';
import { SoundsPanel } from './SoundsPanel';
import { AddTextureModal, LazyThumb } from './AddTextureModal';
import { PublicSwitch } from './PublicSwitch';
import { CollabBanner, CollabBar, CollabNotice, LeaveButton, LockBadge } from './CollabUI';
import { UpgradeModal } from '../../components/UpgradeModal';
import { Modal } from '../../components/Modal';
import { toast } from '../../components/Toast';
import { LogoMark } from '../../components/Logo';
import './Editor.css';

const TOOLS: { id: Tool; icon: typeof Brush; key: string; code: string }[] = [
  { id: 'pencil', icon: Brush, key: 'B', code: 'KeyB' },
  { id: 'eraser', icon: Eraser, key: 'E', code: 'KeyE' },
  { id: 'fill', icon: PaintBucket, key: 'G', code: 'KeyG' },
  { id: 'picker', icon: Pipette, key: 'I', code: 'KeyI' },
  { id: 'line', icon: Slash, key: 'L', code: 'KeyL' },
  { id: 'rect', icon: Square, key: 'U', code: 'KeyU' },
  { id: 'shade', icon: SunMoon, key: 'S', code: 'KeyS' },
  { id: 'replace', icon: Replace, key: 'R', code: 'KeyR' },
  { id: 'select', icon: BoxSelect, key: 'V', code: 'KeyV' },
];

function isTyping(el: EventTarget | null): boolean {
  const t = el as HTMLElement | null;
  if (!t || !t.closest) return false;
  if (t.closest('[role=dialog], textarea, select, [contenteditable=""], [contenteditable=true]')) return true;
  const inp = t.closest('input') as HTMLInputElement | null;
  return !!inp && !['color', 'range', 'checkbox', 'radio', 'button', 'file'].includes(inp.type);
}

const QUICK = ['block/stone.png', 'block/dirt.png', 'block/oak_planks.png', 'block/diamond_ore.png', 'item/diamond.png', 'item/iron_sword.png', 'item/apple.png', 'block/bricks.png', 'block/grass_block_side.png'];

export function Editor({ packId }: { packId?: string }) {
  const t = useT();
  const params = useParams();
  const id = packId ?? params.id;
  const navigate = useNavigate();
  const user = useAuth((s) => s.user)!;
  const guest = useCollab((s) => s.role === 'guest');
  const hostName = useCollab((s) => s.members[s.hostId ?? '']?.name ?? '');
  const pack = usePack(id);
  const loaded = usePacks((s) => s.loaded);
  const { setTexture, removeTexture } = usePacks();

  const ed = useEditor(useShallow((s) => ({
    tool: s.tool, size: s.size, mirror: s.mirror, grid: s.grid, fillShapes: s.fillShapes, zoom: s.zoom, moveActive: s.moveActive,
    path: s.path, pixels: s.pixels, original: s.original,
    undoLen: s.undoStack.length, redoLen: s.redoStack.length, set: s.set, undo: s.undo, redo: s.redo,
  })));
  const [catalog, setCatalog] = useState<BaseCatalog | null>(null);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [tab, setTab] = useState<'paint' | 'pack' | 'sounds'>('paint');
  const [showOriginal, setShowOriginal] = useState(false);
  const [saved, setSaved] = useState<'saved' | 'saving'>('saved');
  const [exporting, setExporting] = useState(false);
  const [upgrade, setUpgrade] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [recoloring, setRecoloring] = useState(false);
  const [invOpen, setInvOpen] = useState(false);
  const [gameOpen, setGameOpen] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [migrateUndo, setMigrateUndo] = useState<{ prevVersion: string; moved: Applied['moved']; dropped: TextureEntry[]; wasCopy: boolean } | null>(null);
  const liveHere = useGame((s) => s.liveId !== null && s.liveId === id);
  const [recolorUndo, setRecolorUndo] = useState<{ before: TextureEntry[]; afterPx: Record<string, string> } | null>(null);
  const [confirmAnimOff, setConfirmAnimOff] = useState(false);
  const [animReady, setAnimReady] = useState(false);
  const pngRef = useRef<HTMLInputElement>(null);
  const saveTimer = useRef<number>(undefined);
  const savePending = useRef(false);
  const animRef = useRef<{ path: string; frames: Pixels[]; meta: AnimMeta; cur: number } | null>(null);
  const [, bump] = useReducer((n: number) => n + 1, 0);

  useEffect(() => { useVersions.getState().load(); }, []);
  useEffect(() => {
    if (!pack) return;
    let alive = true;
    setCatalog(null);
    getCatalog(pack.version).then((c) => {
      if (!alive) return;
      setCatalog(c);
      if (c.error && c.kind === 'vanilla') toast(t('vanilla.fallback', { v: c.version }), 'info');
      else if (c.error) toast(t('vanilla.failed', { v: pack.version }), 'err');
    });
    return () => { alive = false; };
  }, [pack?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const progress = useVanillaProgress((s) => (pack ? s.byId[pack.version] : undefined));

  useEffect(() => { if (loaded && !pack && !packId) navigate('/profile', { replace: true }); }, [loaded, pack, packId, navigate]);
  useEffect(() => {
    if (pack?.locked) { toast(t('editor.locked'), 'info'); navigate('/profile', { replace: true }); }
  }, [pack?.locked]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = useCallback(() => {
    const { pixels, layers, path } = useEditor.getState();
    if (!pixels || !path || !id) return;
    const flat = layers.length > 1 ? compositeLayers(layers) : pixels;
    const a = animRef.current;
    if (a && a.path === path) {
      a.frames = withFrame(a.frames, a.cur, flat);
      setTexture(id, animEntry(path, a.frames, a.meta));
    } else {
      setTexture(id, plainEntry(path, flat));
    }
  }, [id, setTexture]);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  const flushSave = useCallback(() => {
    clearTimeout(saveTimer.current);
    savePending.current = false;
    setSaved('saved');
    commit();
  }, [commit]);

  const openTexture = useCallback(async (path: string) => {
    const committed = useEditor.getState().commitFloating();
    if (committed || savePending.current) flushSave();
    const p = getPack(id);
    const entry = p?.textures[path];
    if (!entry) return;
    const prev = useEditor.getState().path;
    if (prev && prev !== path) useCollab.getState().release(prev);
    useCollab.getState().setPath(path);
    const frames = await framesOf(entry).catch(() => null);
    if (frames && entry.anim) {
      animRef.current = { path, frames, meta: { frametime: entry.anim.frametime, interpolate: entry.anim.interpolate }, cur: 0 };
      useEditor.getState().open(path, clonePixels(frames[0]), null, `${path}#0`);
      setShowOriginal(false);
      bump();
      return;
    }
    const [pixels, orig] = await Promise.all([
      loadPixels(entry.data),
      catalog ? readBase(catalog, path).then((d) => (d ? loadPixels(d) : null)) : Promise.resolve(null),
    ]);
    animRef.current = null;
    useEditor.getState().open(path, pixels, orig);
    setShowOriginal(false);
    bump();
  }, [id, catalog, flushSave]);
  const openRef = useRef(openTexture);
  openRef.current = openTexture;
  const reopenRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    if (!pack || pack.locked || animReady) return;
    if (guest) { setAnimReady(true); return; }
    const packId = pack.id;
    convertAnimations(pack.textures, pack.extra ?? {})
      .then((res) => {
        if (!res.entries.length) return;
        usePacks.getState().setTextures(packId, res.entries);
        usePacks.getState().patch(packId, { extra: res.extra });
      })
      .catch(() => {})
      .finally(() => setAnimReady(true));
  }, [pack?.id, pack?.locked, animReady]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!animReady) return;
    const first = pack && Object.keys(pack.textures).sort()[0];
    if (first && !useEditor.getState().path) openTexture(first);
  }, [pack?.id, catalog, animReady]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    clearTimeout(saveTimer.current);
    if (savePending.current) commitRef.current();
    useEditor.getState().close();
    useGame.getState().stopLive();
    useCollab.getState().setPath(null);
  }, []);

  const save = useCallback(() => {
    const cur = useEditor.getState().path;
    const co = useCollab.getState();
    if (cur && !co.canCommit(cur)) {
      const holder = co.members[co.locks[cur]?.by ?? '']?.name ?? '';
      toast(holder ? t('collab.busy', { name: holder }) : t('collab.offline'), 'err');
      void reopenRef.current();
      return;
    }
    setSaved('saving');
    clearTimeout(saveTimer.current);
    savePending.current = true;
    saveTimer.current = window.setTimeout(() => {
      savePending.current = false;
      commit();
      setSaved('saved');
      bump();
    }, 300);
  }, [commit]);

  useEffect(() => {
    useEditor.setState({ onCommit: save });
    return () => useEditor.setState({ onCommit: null });
  }, [save]);

  async function addTextures(paths: string[]) {
    if (!catalog || !id) return;
    let added = 0;
    for (const p of paths) {
      const data = await readBase(catalog, p);
      if (data) { setTexture(id, { path: p, data, updatedAt: Date.now() }); added++; }
    }
    setAdding(false);
    if (added) {
      toast(t('editor.added', { n: added }));
      await new Promise((r) => setTimeout(r, 0));
      openTexture(paths[0]);
    }
  }

  function openFrame(k: number, structural: boolean) {
    const a = animRef.current;
    if (!a) return;
    a.cur = k;
    if (structural) {
      const histories = Object.fromEntries(Object.entries(useEditor.getState().histories).filter(([key]) => !key.startsWith(`${a.path}#`)));
      useEditor.setState({ histories, undoStack: [], redoStack: [] });
    }
    useEditor.getState().open(a.path, clonePixels(a.frames[k]), null, `${a.path}#${k}`);
    bump();
  }

  function selectFrame(k: number) {
    const a = animRef.current;
    if (!a || k === a.cur) return;
    useEditor.getState().commitFloating();
    flushSave();
    openFrame(k, false);
  }

  function addFrame() {
    const a = animRef.current;
    if (!a) return;
    useEditor.getState().commitFloating();
    flushSave();
    const max = user.plan === 'pro' ? MAX_FRAMES.pro : MAX_FRAMES.free;
    if (a.frames.length >= max) {
      if (user.plan === 'pro') toast(t('editor.anim.limitPro', { n: max }), 'info');
      else setUpgrade(t('editor.anim.limitFree', { n: max, max: MAX_FRAMES.pro }));
      return;
    }
    const at = a.cur + 1;
    a.frames = [...a.frames.slice(0, at), clonePixels(a.frames[a.cur]), ...a.frames.slice(at)];
    openFrame(at, true);
    commit();
  }

  function deleteFrame() {
    const a = animRef.current;
    if (!a || a.frames.length < 2) return;
    useEditor.getState().commitFloating();
    flushSave();
    a.frames = a.frames.filter((_, i) => i !== a.cur);
    openFrame(Math.min(a.cur, a.frames.length - 1), true);
    commit();
  }

  function moveFrame(dir: -1 | 1) {
    const a = animRef.current;
    if (!a) return;
    const to = a.cur + dir;
    if (to < 0 || to >= a.frames.length) return;
    useEditor.getState().commitFloating();
    flushSave();
    const next = [...a.frames];
    [next[a.cur], next[to]] = [next[to], next[a.cur]];
    a.frames = next;
    openFrame(to, true);
    commit();
  }

  function changeMeta(patch: Partial<AnimMeta>) {
    const a = animRef.current;
    if (!a) return;
    a.meta = { ...a.meta, ...patch };
    bump();
    save();
  }

  function enableAnim() {
    const cur = useEditor.getState();
    if (!cur.pixels || !cur.path || animRef.current?.path === cur.path) return;
    cur.commitFloating();
    flushSave();
    const flat = cur.layers.length > 1 ? compositeLayers(cur.layers) : cur.pixels;
    const frames = flat.h > flat.w && flat.h % flat.w === 0 ? splitFrames(flat, flat.w, flat.w) : [clonePixels(flat)];
    animRef.current = { path: cur.path, frames, meta: { frametime: DEFAULT_FRAMETIME, interpolate: false }, cur: 0 };
    openFrame(0, true);
    commit();
    toast(t('editor.anim.enabled', { n: frames.length }));
  }

  async function disableAnim() {
    const a = animRef.current;
    if (!a || !id) return;
    useEditor.getState().commitFloating();
    flushSave();
    setConfirmAnimOff(false);
    const first = a.frames[0];
    const path = a.path;
    animRef.current = null;
    setTexture(id, plainEntry(path, first));
    useEditor.setState({ histories: Object.fromEntries(Object.entries(useEditor.getState().histories).filter(([key]) => !key.startsWith(`${path}#`))), undoStack: [], redoStack: [] });
    await openTexture(path);
  }

  function askDisableAnim() {
    if ((animRef.current?.frames.length ?? 0) > 1) setConfirmAnimOff(true);
    else disableAnim();
  }

  async function doRemove(path: string) {
    if (!id) return;
    removeTexture(id, path);
    if (animRef.current?.path === path) animRef.current = null;
    if (ed.path === path) useEditor.getState().close();
    setConfirmRemove(null);
    toast(t('editor.removed'), 'info');
  }

  async function doExport() {
    if (!pack) return;
    setExporting(true);
    try {
      const where = await exportPack(getPack(pack.id)!, t('editor.export'));
      if (where) toast(t('editor.exported'));
    } catch { toast(t('editor.exportFail'), 'err'); }
    finally { setExporting(false); }
  }

  async function reopenCurrent() {
    const cur = useEditor.getState().path;
    useEditor.setState({ histories: {}, undoStack: [], redoStack: [] });
    if (cur) await openTexture(cur);
  }
  reopenRef.current = reopenCurrent;

  const remoteRev = useCollab((s) => s.remoteRev);
  useEffect(() => {
    if (!remoteRev) return;
    const { remotePaths } = useCollab.getState();
    const cur = useEditor.getState().path;
    useEditor.getState().dropHistories(remotePaths);
    if (!cur || !(remotePaths.includes('*') || remotePaths.includes(cur))) return;
    if (savePending.current && useCollab.getState().locks[cur]?.by === user.id) return;
    void openRef.current(cur);
  }, [remoteRev]); // eslint-disable-line react-hooks/exhaustive-deps

  async function doRecolor(paths: string[], recolor: Recolor) {
    if (!id) return;
    useEditor.getState().commitFloating();
    flushSave();
    const current = getPack(id);
    if (!current) return;
    const before: TextureEntry[] = [];
    const after: TextureEntry[] = [];
    try {
      for (let i = 0; i < paths.length; i++) {
        const entry = current.textures[paths[i]];
        if (!entry) continue;
        const px = recolorPixels(await loadPixels(entry.data), recolor);
        before.push(entry);
        after.push(recoloredEntry(entry, px));
        if (i % 20 === 19) await new Promise((r) => setTimeout(r, 0));
      }
    } catch { toast(t('editor.recolor.failed'), 'err'); return; }
    usePacks.getState().setTextures(id, after);
    setRecolorUndo({ before, afterPx: Object.fromEntries(after.map((e) => [e.path, e.px!])) });
    setRecoloring(false);
    await reopenCurrent();
    toast(t('editor.recolor.done', { n: after.length }));
  }

  async function doInvApply(frames: string[], meta: InvAnimMeta) {
    if (!id) return;
    useEditor.getState().commitFloating();
    flushSave();
    const current = getPack(id);
    if (!current) return;
    try {
      const tex = await inventoryTextureFor(current);
      if (tex) usePacks.getState().setTexture(id, tex);
      usePacks.getState().patch(id, { extra: withInvAnim(current.extra, frames, meta) });
    } catch { toast(t('editor.invAnim.failed'), 'err'); return; }
    setInvOpen(false);
    if (useEditor.getState().path === INV_TEXTURE) await reopenCurrent();
    toast(t('editor.invAnim.done', { n: meta.frames }));
  }

  function rehash(current: { origin?: { id: string; author: string; name: string; hash: string }; icon?: string }, textures: Record<string, TextureEntry>, wasCopy: boolean) {
    return wasCopy && current.origin ? { ...current.origin, hash: fingerprint({ textures, icon: current.icon }) } : current.origin;
  }

  async function doMigrate(to: string, _plan: Plan, choices: Record<string, Choice>) {
    if (!id) return;
    useEditor.getState().commitFloating();
    flushSave();
    const current = getPack(id);
    if (!current) return;
    const applied = applyPlan(current.textures, choices);
    const wasCopy = isUnchangedCopy(current);
    usePacks.getState().patch(id, { version: to, textures: applied.textures, origin: rehash(current, applied.textures, wasCopy) });
    setMigrateUndo({ prevVersion: current.version, moved: applied.moved, dropped: applied.dropped, wasCopy });
    setMigrating(false);
    animRef.current = null;
    useEditor.getState().close();
    toast(t('editor.migrate.done', { v: to, moved: applied.moved.length, dropped: applied.dropped.length }));
  }

  function undoMigrate() {
    if (!id || !migrateUndo) return;
    useEditor.getState().commitFloating();
    flushSave();
    const current = getPack(id);
    if (!current) return;
    const textures = { ...current.textures };
    let restored = 0, skipped = 0;
    for (const m of migrateUndo.moved) {
      const now = textures[m.to];
      if (!now || now.data !== m.entry.data || textures[m.from]) { skipped++; continue; }
      delete textures[m.to];
      textures[m.from] = { ...m.entry, updatedAt: Date.now() };
      restored++;
    }
    for (const e of migrateUndo.dropped) if (!textures[e.path]) { textures[e.path] = { ...e, updatedAt: Date.now() }; restored++; }
    usePacks.getState().patch(id, { version: migrateUndo.prevVersion, textures, origin: rehash(current, textures, migrateUndo.wasCopy) });
    setMigrateUndo(null);
    animRef.current = null;
    useEditor.getState().close();
    toast(skipped ? t('editor.migrate.undoneSkipped', { v: migrateUndo.prevVersion, n: restored, m: skipped }) : t('editor.migrate.undone', { v: migrateUndo.prevVersion }), 'info');
  }

  function doInvRemove() {
    if (!id) return;
    const current = getPack(id);
    usePacks.getState().patch(id, { extra: withoutInvAnim(current?.extra) });
    toast(t('editor.invAnim.removed'), 'info');
  }

  async function undoRecolor() {
    if (!id || !recolorUndo) return;
    useEditor.getState().commitFloating();
    flushSave();
    const current = getPack(id);
    if (!current) return;
    const restore = recolorUndo.before.filter((e) => current.textures[e.path]?.px === recolorUndo.afterPx[e.path]);
    const skipped = recolorUndo.before.length - restore.length;
    if (restore.length) usePacks.getState().setTextures(id, restore.map((e) => ({ ...e, updatedAt: Date.now() })));
    setRecolorUndo(null);
    await reopenCurrent();
    toast(skipped ? t('editor.recolor.undoneSkipped', { n: restore.length, m: skipped }) : t('editor.recolor.undone', { n: restore.length }), 'info');
  }

  function resetToOriginal() {
    if (!ed.original) return;
    useEditor.getState().replace(clonePixels(ed.original));
    save();
    toast(t('editor.resetDone'), 'info');
  }

  async function loadPng(f?: File) {
    if (!f) return;
    const url = await new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result as string); fr.readAsDataURL(f); });
    useEditor.getState().replace(await loadPixels(url));
    save();
    toast(t('editor.pngLoaded'));
  }

  function doUpscale() {
    if (user.plan !== 'pro') { setUpgrade(t('editor.hdPro')); return; }
    const p = useEditor.getState().pixels;
    if (!p) return;
    if (p.w >= 64) { toast(t('editor.hdMax'), 'info'); return; }
    useEditor.getState().upscaleAll(2);
    save();
    toast(t('editor.hdDone', { w: p.w * 2, h: p.h * 2 }));
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const s = useEditor.getState();
      const c = e.code;
      if (e.ctrlKey || e.metaKey) {
        if (c === 'KeyZ' && !e.shiftKey) { e.preventDefault(); if (s.undo()) save(); }
        else if (c === 'KeyY' || (c === 'KeyZ' && e.shiftKey)) { e.preventDefault(); if (s.redo()) save(); }
        else if (c === 'KeyS') { e.preventDefault(); toast(t('editor.autosave'), 'info'); }
        else if (c === 'KeyE') { e.preventDefault(); doExport(); }
        else if (c === 'KeyT') { e.preventDefault(); if (!e.repeat) s.set({ moveActive: !s.moveActive }); }
        else if (c === 'KeyC') { if (s.selection) { e.preventDefault(); if (s.copySelection()) toast(t('editor.copied'), 'info'); } }
        else if (c === 'KeyX') { if (s.selection) { e.preventDefault(); if (s.cutSelection()) { toast(t('editor.copied'), 'info'); save(); } } }
        else if (c === 'KeyV') { if (s.clipboard && s.pixels) { e.preventDefault(); s.pasteClipboard(); } }
        else if (c === 'KeyA') { if (s.pixels) { e.preventDefault(); s.selectAll(); } }
        return;
      }
      if (e.altKey) return;
      const tool = TOOLS.find((x) => x.code === c);
      if (tool) { s.set({ tool: tool.id, moveActive: false }); return; }
      if (c === 'KeyX') { if (!e.repeat) s.set({ primary: s.secondary, secondary: s.primary }); }
      else if (c === 'KeyM') { if (!e.repeat) s.set({ mirror: !s.mirror }); }
      else if (c === 'KeyT') { if (!e.repeat) s.set({ grid: !s.grid }); }
      else if (c === 'Escape') { s.set({ moveActive: false }); s.clearSelection(); }
      else if (c === 'Enter' || c === 'NumpadEnter') { if (s.selection) s.clearSelection(); }
      else if (c === 'Delete' || c === 'Backspace') { if (s.selection && s.cutSelection()) save(); }
      else if (c === 'Equal' || c === 'NumpadAdd') s.set({ zoom: s.zoom >= 1 ? Math.min(64, s.zoom + 2) : Math.min(1, s.zoom * 2) });
      else if (c === 'Minus' || c === 'NumpadSubtract') s.set({ zoom: s.zoom > 2 ? s.zoom - 2 : Math.max(MIN_ZOOM, s.zoom / 2) });
      else if (c === 'BracketLeft') s.set({ size: Math.max(1, s.size - 1) });
      else if (c === 'BracketRight') s.set({ size: Math.min(MAX_BRUSH_SIZE, s.size + 1) });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const entries = useMemo(() => Object.values(pack?.textures ?? {}).sort((a, b) => a.path.localeCompare(b.path)), [pack?.textures]);
  const cats = useMemo(() => Array.from(new Set(entries.map((e) => categoryOf(e.path)))), [entries]);
  const shown = entries.filter((e) => (filter === 'all' || categoryOf(e.path) === filter) && (!q || matchesQuery(e.path, q)));
  const inPack = useMemo(() => new Set(entries.map((e) => e.path)), [entries]);
  const quick = catalog ? QUICK.filter((p) => catalog.paths.includes(p) && !inPack.has(p)).slice(0, 6) : [];

  if (!pack || pack.locked) return null;
  const catLabel = (c: string) => { const l = t(`categories.${c}`); return l.startsWith('categories.') ? c : l; };

  return (
    <div className="editor">
      <header className="ed-top">
        {guest
          ? <LeaveButton before={flushSave} onLeft={() => navigate('/profile')} />
          : <button className="btn btn-ghost btn-sm" onClick={() => navigate('/profile')}><ArrowLeft /> {t('editor.back')}</button>}
        <div className="ed-title">
          <LogoMark size={22} />
          <b className="h-pixel">{pack.name || t('common.untitled')}</b>
          <span className="chip">Java {pack.version}</span>
          <AnimatePresence mode="wait">
            <motion.span key={saved} className="ed-saved faint" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              {saved === 'saving' ? <><Loader2 className="spin" /> {t('editor.saving')}</> : <><Check /> {t('editor.saved')}</>}
            </motion.span>
          </AnimatePresence>
          {!guest && <PublicSwitch pack={pack} onNeedPro={() => setUpgrade(t('editor.publish.blockPro'))} />}
          {guest && <span className="chip">{t('collab.guestOf', { name: hostName })}</span>}
        </div>
        <div className="ed-top-actions">
          <button className="btn btn-ghost btn-icon btn-sm" title={t('editor.undo')} aria-label={t('editor.undo')} disabled={!ed.undoLen}
            onClick={() => ed.undo() && save()}><Undo2 /></button>
          <button className="btn btn-ghost btn-icon btn-sm" title={t('editor.redo')} aria-label={t('editor.redo')} disabled={!ed.redoLen}
            onClick={() => ed.redo() && save()}><Redo2 /></button>
          <CollabBar pack={pack} onNeedPro={() => setUpgrade(t('collab.pro'))} />
          {!guest && (
            <>
              <button className={`btn btn-ghost btn-sm ed-game ${liveHere ? 'live' : ''}`} onClick={() => setGameOpen(true)} title={t('editor.game.tip')}>
                <Gamepad2 /> {t('editor.game.button')}
              </button>
              <button className="btn btn-primary btn-sm" onClick={doExport} disabled={exporting}>
                {exporting ? <Loader2 className="spin" /> : <Download />} {t('editor.export')}
              </button>
            </>
          )}
        </div>
      </header>
      <CollabBanner />

      <div className="ed-body">
        <aside className="ed-left">
          <div className="ed-left-head">
            <h3 className="h-pixel">{t('editor.textures')} <i className="faint">{entries.length}</i></h3>
            <button className="btn btn-primary btn-sm" onClick={() => setAdding(true)} disabled={!catalog}><Plus /> {t('common.add')}</button>
          </div>
          <div className="input-icon ed-search">
            <Search />
            <input className="input" placeholder={t('editor.findInPack')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('editor.findInPack')} />
          </div>
          {cats.length > 1 && (
            <div className="ed-cats">
              {['all', ...cats].map((c) => (
                <button key={c} className={filter === c ? 'on' : ''} onClick={() => setFilter(c)}>
                  {c === 'all' ? t('editor.all') : catLabel(c)}
                </button>
              ))}
            </div>
          )}
          <ul className="ed-list">
            <AnimatePresence initial={false}>
              {shown.map((e) => (
                <motion.li key={e.path} layout initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, height: 0 }}>
                  <button className={`ed-item ${ed.path === e.path ? 'on' : ''}`} onClick={() => openTexture(e.path)}>
                    <span className="ed-item-thumb checker"><img src={e.thumb ?? e.data} alt="" draggable={false} /></span>
                    <span className="ed-item-text"><b>{prettyName(e.path)}</b><i>{e.path.replace(/\.png$/, '')}</i></span>
                    <LockBadge path={e.path} />
                  </button>
                  {!guest && <button className="ed-item-del" aria-label={t('editor.removeAria', { name: prettyName(e.path) })} title={t('editor.removeTip')} onClick={() => setConfirmRemove(e.path)}><Trash2 /></button>}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          {!entries.length && (
            <div className="ed-left-empty">
              <Layers />
              <p className="muted">{t('editor.emptyLeft')}</p>
            </div>
          )}
        </aside>

        <section className="ed-center">
          {ed.pixels ? (
            <>
              <div className="ed-tools" role="toolbar" aria-label={t('editor.tools')}>
                {TOOLS.map((tl) => (
                  <button key={tl.id} className={`ed-tool ${!ed.moveActive && ed.tool === tl.id ? 'on' : ''}`} onClick={() => ed.set({ tool: tl.id, moveActive: false })}
                    aria-label={t(`editor.toolNames.${tl.id}`)} aria-pressed={!ed.moveActive && ed.tool === tl.id}>
                    {!ed.moveActive && ed.tool === tl.id && <motion.span layoutId="tool-bg" className="ed-tool-bg" transition={{ type: 'spring', stiffness: 520, damping: 36 }} />}
                    <tl.icon />
                    <span className="ed-tip">{t(`editor.toolNames.${tl.id}`)} <span className="kbd">{tl.key}</span></span>
                  </button>
                ))}
                <button className={`ed-tool ${ed.moveActive ? 'on' : ''}`} onClick={() => ed.set({ moveActive: !ed.moveActive })}
                  aria-label={t('editor.move')} aria-pressed={ed.moveActive}>
                  {ed.moveActive && <motion.span layoutId="tool-bg" className="ed-tool-bg" transition={{ type: 'spring', stiffness: 520, damping: 36 }} />}
                  <Move />
                  <span className="ed-tip">{t('editor.move')} <span className="kbd">Ctrl+T</span></span>
                </button>
              </div>

              <div className="ed-options">
                {(ed.tool === 'pencil' || ed.tool === 'eraser' || ed.tool === 'shade' || ed.tool === 'line' || ed.tool === 'rect') && (
                  <div className="ed-opt">
                    <span className="faint">{t('editor.size')}</span>
                    {[1, 2, 3, 4].map((n) => (
                      <button key={n} className={`ed-size ${ed.size === n ? 'on' : ''}`} onClick={() => ed.set({ size: n })} aria-label={t('editor.sizeN', { n })}>
                        <i style={{ width: 3 + n * 3, height: 3 + n * 3 }} />
                      </button>
                    ))}
                    <input
                      className="input input-sm ed-size-custom" type="number" min={1} max={MAX_BRUSH_SIZE} value={ed.size}
                      aria-label={t('editor.sizeCustom')}
                      onChange={(e) => {
                        const n = Math.round(+e.target.value);
                        if (Number.isFinite(n)) ed.set({ size: Math.max(1, Math.min(MAX_BRUSH_SIZE, n)) });
                      }}
                    />
                  </div>
                )}
                {ed.tool === 'rect' && (
                  <label className="ed-opt ed-check">
                    <input type="checkbox" checked={ed.fillShapes} onChange={(e) => ed.set({ fillShapes: e.target.checked })} /> {t('editor.filled')}
                  </label>
                )}
                {ed.tool === 'replace' && <ReplaceOptions onApplied={save} />}
                {ed.tool === 'select' && !ed.moveActive && <span className="faint ed-hint">{t('editor.selectHint')}</span>}
                <button className={`ed-chipbtn ${ed.mirror ? 'on' : ''}`} onClick={() => ed.set({ mirror: !ed.mirror })} aria-pressed={ed.mirror} title={t('editor.mirrorTip')}>
                  <FlipHorizontal2 /> {t('editor.mirror')}
                </button>
                <button className={`ed-chipbtn ${ed.grid ? 'on' : ''}`} onClick={() => ed.set({ grid: !ed.grid })} aria-pressed={ed.grid} title={t('editor.gridTip')}>
                  <Grid3x3 /> {t('editor.grid')}
                </button>
                <span className="grow" />
                <div className="ed-opt">
                  <button className="ed-chipbtn" onClick={() => ed.set({ zoom: ed.zoom > 2 ? ed.zoom - 2 : Math.max(MIN_ZOOM, ed.zoom / 2) })} aria-label={t('editor.zoomOut')}><ZoomOut /></button>
                  <span className="ed-zoom">{Math.round(ed.zoom * 100 / 16)}%</span>
                  <button className="ed-chipbtn" onClick={() => ed.set({ zoom: ed.zoom >= 1 ? Math.min(64, ed.zoom + 2) : Math.min(1, ed.zoom * 2) })} aria-label={t('editor.zoomIn')}><ZoomIn /></button>
                </div>
              </div>

              <CollabNotice path={ed.path} />
              <PixelCanvas showOriginal={showOriginal} onStrokeEnd={save} />

              {animRef.current && animRef.current.path === ed.path && (
                <AnimBar frames={animRef.current.frames} cur={animRef.current.cur} meta={animRef.current.meta} onSelect={selectFrame} onAdd={addFrame}
                  onDelete={deleteFrame} onMove={moveFrame} onMeta={changeMeta} onOff={askDisableAnim} />
              )}

              <div className="ed-bottom">
                <span className="ed-path">
                  <b className="h-pixel">{prettyName(ed.path!)}</b>
                  <i className="faint">{ed.pixels.w}×{ed.pixels.h}</i>
                </span>
                <span className="grow" />
                {ed.original && (
                  <>
                    <button className="btn btn-ghost btn-sm" onPointerDown={() => setShowOriginal(true)} onPointerUp={() => setShowOriginal(false)}
                      onPointerLeave={() => setShowOriginal(false)} title={t('editor.holdToCompare')}>
                      <Eye /> {t('editor.original')}
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={resetToOriginal}><RotateCcw /> {t('editor.reset')}</button>
                  </>
                )}
                {!(animRef.current && animRef.current.path === ed.path) && (
                  <button className="btn btn-ghost btn-sm" onClick={enableAnim} title={t('editor.anim.enableTip')}><Film /> {t('editor.anim.enable')}</button>
                )}
                <button className="btn btn-ghost btn-sm" onClick={() => pngRef.current?.click()}><Upload /> {t('editor.png')}</button>
                <button className="btn btn-ghost btn-sm" onClick={doUpscale} title={t('editor.hdTip')}>
                  <Maximize2 /> {t('editor.hd')} {user.plan !== 'pro' && <Crown className="gold-ico" />}
                </button>
                <input ref={pngRef} type="file" accept="image/png" hidden onChange={(e) => { loadPng(e.target.files?.[0]); e.target.value = ''; }} />
              </div>
            </>
          ) : (
            <div className="ed-empty">
              <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="ed-empty-inner">
                {!catalog && <DownloadProgress version={pack.version} progress={progress} />}
                <LogoMark size={64} />
                <h2 className="h-pixel">{entries.length ? t('editor.emptyTitleSome') : t('editor.emptyTitleNone')}</h2>
                <p className="muted">
                  {entries.length ? t('editor.emptyTextSome') : t('editor.emptyTextNone')}
                </p>
                {quick.length > 0 && catalog && (
                  <div className="ed-quick">
                    {quick.map((p) => (
                      <button key={p} className="ed-quick-item" onClick={() => addTextures([p])}>
                        <LazyThumb cat={catalog} path={p} />
                        <span>{prettyName(p)}</span>
                      </button>
                    ))}
                  </div>
                )}
                <button className="btn btn-primary btn-lg" onClick={() => setAdding(true)} disabled={!catalog}><Plus /> {t('editor.chooseAll')}</button>
              </motion.div>
            </div>
          )}
        </section>

        <aside className="ed-right">
          {!guest && <div className="ed-tabs" role="tablist">
            {([['paint', t('editor.colors'), PaletteIcon], ['pack', t('editor.pack'), Settings2], ['sounds', t('editor.soundsTab'), Music2]] as const).map(([k, label, I]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {tab === k && <motion.span layoutId="ed-tab" className="ed-tab-bg" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                <I /> <span>{label}</span>
              </button>
            ))}
          </div>}
          <AnimatePresence mode="wait">
            <motion.div key={guest ? 'paint' : tab} className="ed-right-body" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.16 }}>
              {tab === 'paint' || guest ? (<><Preview textures={pack.textures} catalog={catalog} /><LayersPanel onChange={save} onNeedPro={() => setUpgrade(t('editor.layers.pro'))} /><Palette /></>)
                : tab === 'pack' ? (
                  <PackPanel pack={pack} onExport={doExport} exporting={exporting} onRecolor={() => setRecoloring(true)}
                    canUndoRecolor={!!recolorUndo} onUndoRecolor={undoRecolor} onInvAnim={() => setInvOpen(true)}
                    onMigrate={() => setMigrating(true)} canUndoMigrate={!!migrateUndo} onUndoMigrate={undoMigrate} />
                )
                  : <SoundsPanel pack={pack} onNeedPro={() => setUpgrade(t('editor.sounds.pro'))} />}
            </motion.div>
          </AnimatePresence>
        </aside>
      </div>

      <AddTextureModal open={adding} onClose={() => setAdding(false)} catalog={catalog} inPack={inPack} onAdd={addTextures} />
      <RecolorModal open={recoloring} pack={pack} pro={user.plan === 'pro'} onClose={() => setRecoloring(false)}
        onNeedPro={() => { setRecoloring(false); setUpgrade(t('editor.recolor.pro')); }} onApply={doRecolor} />
      <MigrateModal open={migrating} pack={pack} pro={user.plan === 'pro'} onClose={() => setMigrating(false)}
        onNeedPro={() => setUpgrade(t('editor.migrate.pro'))} onApply={doMigrate} />
      <GameModal open={gameOpen} pack={pack} pro={user.plan === 'pro'} onClose={() => setGameOpen(false)}
        onNeedPro={() => { setGameOpen(false); setUpgrade(t('editor.game.pro')); }} />
      <InventoryAnimModal open={invOpen} pack={pack} pro={user.plan === 'pro'} onClose={() => setInvOpen(false)} onApply={doInvApply} onRemove={doInvRemove} />
      <UpgradeModal open={upgrade !== null} reason={upgrade ?? undefined} onClose={() => setUpgrade(null)} />
      <Modal open={confirmAnimOff} onClose={() => setConfirmAnimOff(false)} title={t('editor.anim.offTitle')} width={420}>
        <p className="muted" style={{ marginTop: 0 }}>{t('editor.anim.offText', { n: Math.max(0, (animRef.current?.frames.length ?? 1) - 1) })}</p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 24 }}>
          <button className="btn btn-ghost" onClick={() => setConfirmAnimOff(false)}>{t('common.cancel')}</button>
          <button className="btn btn-danger" onClick={disableAnim}><Trash2 /> {t('editor.anim.offBtn')}</button>
        </div>
      </Modal>
      <Modal open={!!confirmRemove} onClose={() => setConfirmRemove(null)} title={t('editor.removeTitle')} width={420}>
        <p className="muted" style={{ marginTop: 0 }}>
          {t('editor.removeText', { name: confirmRemove ? prettyName(confirmRemove) : '' })}
        </p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 24 }}>
          <button className="btn btn-ghost" onClick={() => setConfirmRemove(null)}>{t('common.cancel')}</button>
          <button className="btn btn-danger" onClick={() => doRemove(confirmRemove!)}><Trash2 /> {t('editor.removeBtn')}</button>
        </div>
      </Modal>
    </div>
  );
}

function ReplaceOptions({ onApplied }: { onApplied(): void }) {
  const t = useT();
  const from = useEditor((s) => s.replaceFrom);
  const to = useEditor((s) => s.primary);
  const tol = useEditor((s) => s.replaceTol);
  const keep = useEditor((s) => s.replaceKeepShade);
  const pixels = useEditor((s) => s.pixels);
  const rev = useEditor((s) => s.rev);
  const set = useEditor((s) => s.set);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const count = useMemo(() => (pixels && from ? matchColor(pixels, from, tol).length : 0), [pixels, from, tol, rev]);
  const apply = () => {
    const n = useEditor.getState().applyReplace(to);
    if (!n) return;
    set({ replaceFrom: null });
    onApplied();
    toast(t('editor.replace.done', { n }));
  };
  return (
    <div className="ed-opt ed-replace">
      <span className="faint">{t('editor.replace.from')}</span>
      <i className={`ed-rswatch checker ${from ? '' : 'empty'}`} title={t('editor.replace.fromTip')}><b style={{ background: from ? rgbaCss(from) : 'transparent' }} /></i>
      <ArrowRight className="ed-rarrow" />
      <i className="ed-rswatch checker" title={t('editor.replace.toTip')}><b style={{ background: rgbaCss(to) }} /></i>
      <label className="ed-rtol" title={t('editor.replace.tolTip')}>
        <span className="faint">{t('editor.replace.tol', { p: tol })}</span>
        <input type="range" className="range" min={0} max={60} value={tol} onChange={(e) => set({ replaceTol: +e.target.value })} aria-label={t('editor.replace.tolAria')} />
      </label>
      <label className="ed-check">
        <input type="checkbox" checked={keep} onChange={(e) => set({ replaceKeepShade: e.target.checked })} /> {t('editor.replace.keep')}
      </label>
      <button className="btn btn-primary btn-sm" disabled={!from || !count} onClick={apply}>
        <Replace /> {from ? t('editor.replace.apply', { n: count }) : t('editor.replace.pick')}
      </button>
    </div>
  );
}

function DownloadProgress({ version, progress }: { version: string; progress?: { stage: string; received?: number; total?: number } }) {
  const t = useT();
  const pct = progress?.total ? Math.round(((progress.received ?? 0) / progress.total) * 100) : 0;
  return (
    <div className="dl-progress" role="status" aria-live="polite">
      <span>
        <Loader2 className="spin" />
        {progress?.stage === 'extract' ? t('vanilla.extracting', { v: version }) : t('vanilla.downloading', { v: version, p: pct })}
      </span>
      <div className="dl-bar"><i style={{ width: `${progress?.stage === 'extract' ? 100 : pct}%` }} /></div>
    </div>
  );
}
