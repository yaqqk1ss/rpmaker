import { webVanilla } from './webVanilla';

export interface VanillaSource { id: string; kind: 'auto' | 'manual' }
export interface Release { id: string; releaseTime: string }
export interface VanillaProgress { id: string; stage: 'download' | 'extract' | 'done' | 'error'; received?: number; total?: number }

interface RpmBridge {
  isDesktop: true;
  win: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    isMaximized(): Promise<boolean>;
    onMaximized(cb: (v: boolean) => void): () => void;
  };
  vanilla: {
    releases(): Promise<Release[] | null>;
    ensure(id: string): Promise<{ ok: boolean; format?: [number, number] | null; error?: string }>;
    versions(): Promise<VanillaSource[]>;
    list(version: string): Promise<string[]>;
    read(version: string, rel: string): Promise<string | null>;
    readSound(version: string, rel: string): Promise<string | null>;
    openFolder(): Promise<void>;
    onProgress(cb: (p: VanillaProgress) => void): () => void;
  };
  game?: GameBridge;
  saveZip(name: string, bytes: Uint8Array, title?: string): Promise<string | null>;
}

export interface GameConfig { dir: string; isDefault: boolean; exists: boolean }
export interface GameInstallRequest {
  packId: string;
  name: string;
  mode: 'full' | 'delta';
  files: { path: string; data: Uint8Array }[];
  remove: string[];
}
export type GameInstallResult =
  | { ok: true; folder: string; path: string; written: number; removed: number }
  | { ok: false; error: string; detail?: string };

export interface GameBridge {
  config(): Promise<GameConfig | null>;
  pickDir(): Promise<GameConfig | null>;
  resetDir(): Promise<GameConfig | null>;
  install(req: GameInstallRequest): Promise<GameInstallResult>;
  openFolder(packId: string): Promise<boolean>;
}

declare global {
  interface Window { rpm?: RpmBridge }
}

export const bridge = typeof window !== 'undefined' ? window.rpm : undefined;
export const isDesktop = !!bridge?.isDesktop;
export const gameBridge: GameBridge | undefined = bridge?.game;
export const vanilla: RpmBridge['vanilla'] = bridge?.vanilla ?? webVanilla;

export const DOWNLOAD_URL = 'https://github.com/yaqqk1ss/rpmaker/releases/latest/download/RPMaker-Setup.exe';
export const goDownload = () => window.open(DOWNLOAD_URL, '_blank', 'noopener');

export const WEB_PACK_LIMIT = 1;

export async function saveZip(name: string, bytes: Uint8Array, title?: string): Promise<string | null> {
  if (bridge) return bridge.saveZip(name, bytes, title);
  const blob = new Blob([bytes as BlobPart], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return `${name}.zip`;
}
