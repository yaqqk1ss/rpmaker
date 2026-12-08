// Мост к Electron (window.rpm из preload). В обычном браузере (npm run dev)
// его нет — тогда используются запасные варианты, чтобы UI работал и там.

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
  saveZip(name: string, bytes: Uint8Array, title?: string): Promise<string | null>;
}

declare global {
  interface Window { rpm?: RpmBridge }
}

export const bridge = typeof window !== 'undefined' ? window.rpm : undefined;
export const isDesktop = !!bridge?.isDesktop;

/** Сохранить zip: в exe — системный диалог, в браузере — загрузка файла. */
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
