import { create } from 'zustand';
import { GameConfig, GameInstallResult, gameBridge } from './platform';
import { collectPackFiles } from './packFiles';
import { usePacks } from './packs';
import { useAuth } from './auth';

export const LIVE_DELAY = 900;

interface Installed { folder: string; path: string; at: number }

interface GameState {
  config: GameConfig | null;
  installed: Record<string, Installed>;
  liveId: string | null;
  busy: boolean;
  error: string | null;
  loadConfig(): Promise<void>;
  pickDir(): Promise<void>;
  resetDir(): Promise<void>;
  install(packId: string): Promise<GameInstallResult>;
  startLive(packId: string): Promise<boolean>;
  stopLive(): void;
}

const sent = new Map<string, Map<string, string>>();
let timer: number | undefined;
let unsubscribe: (() => void) | null = null;
let running = false;
let again = false;

const findPack = (id: string) => usePacks.getState().packs.find((p) => p.id === id);

export const useGame = create<GameState>((set, get) => {
  const record = (packId: string, res: Extract<GameInstallResult, { ok: true }>) =>
    set((s) => ({ installed: { ...s.installed, [packId]: { folder: res.folder, path: res.path, at: Date.now() } }, error: null }));

  async function push(packId: string, mode: 'full' | 'delta'): Promise<GameInstallResult> {
    const pack = findPack(packId);
    if (!gameBridge || !pack) return { ok: false, error: 'missing' };
    const files = collectPackFiles(pack);
    const next = new Map(files.map((f) => [f.path, f.sig]));
    const prev = sent.get(packId);
    const delta = mode === 'delta' && !!prev;
    const changed = delta ? files.filter((f) => prev!.get(f.path) !== f.sig) : files;
    const remove = delta ? [...prev!.keys()].filter((p) => !next.has(p)) : [];
    if (delta && !changed.length && !remove.length) return { ok: true, folder: get().installed[packId]?.folder ?? '', path: get().installed[packId]?.path ?? '', written: 0, removed: 0 };
    const payload = await Promise.all(changed.map(async (f) => ({ path: f.path, data: await f.bytes() })));
    const res = await gameBridge.install({ packId, name: pack.name, mode: delta ? 'delta' : 'full', files: payload, remove });
    if (res.ok) { sent.set(packId, next); record(packId, res); }
    return res;
  }

  async function runLive() {
    const id = get().liveId;
    if (!id) return;
    if (running) { again = true; return; }
    running = true;
    try {
      let res = await push(id, 'delta');
      if (!res.ok && res.error === 'notInstalled') res = await push(id, 'full');
      if (!res.ok) set({ error: res.error });
    } catch { set({ error: 'write' }); }
    finally {
      running = false;
      if (again && get().liveId === id) { again = false; schedule(); }
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = window.setTimeout(runLive, LIVE_DELAY);
  }

  return {
    config: null,
    installed: {},
    liveId: null,
    busy: false,
    error: null,
    async loadConfig() {
      if (!gameBridge) return;
      set({ config: await gameBridge.config() });
    },
    async pickDir() {
      if (!gameBridge) return;
      const cfg = await gameBridge.pickDir();
      if (cfg) set({ config: cfg });
    },
    async resetDir() {
      if (!gameBridge) return;
      const cfg = await gameBridge.resetDir();
      if (cfg) set({ config: cfg });
    },
    async install(packId) {
      set({ busy: true, error: null });
      try {
        const res = await push(packId, 'full');
        if (!res.ok) set({ error: res.error });
        return res;
      } catch (e) {
        set({ error: 'write' });
        return { ok: false, error: 'write', detail: String((e as Error)?.message ?? e) };
      } finally { set({ busy: false }); }
    },
    async startLive(packId) {
      if (useAuth.getState().user?.plan !== 'pro') return false;
      if (!sent.has(packId)) {
        const res = await get().install(packId);
        if (!res.ok) return false;
      }
      unsubscribe?.();
      set({ liveId: packId });
      unsubscribe = usePacks.subscribe((s, prev) => { if (s.packs !== prev.packs) schedule(); });
      schedule();
      return true;
    },
    stopLive() {
      clearTimeout(timer);
      unsubscribe?.();
      unsubscribe = null;
      again = false;
      set({ liveId: null });
    },
  };
});
