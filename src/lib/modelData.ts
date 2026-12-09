import { get as idbGet, set as idbSet } from 'idb-keyval';
import { extractModels, fetchJar, MODELS_KEY } from './webVanilla';

/**
 * Модели блоков и предметов (assets/minecraft/models/**.json) — из официального client.jar, как и текстуры.
 * Кэшируются в IndexedDB отдельно по версии. В exe текстуры лежат на диске без моделей, поэтому
 * модели докачиваются отсюда один раз на версию (≈ 25 МБ трафика, на диске остаётся пара МБ) — без обновления
 * установщика. В браузере они приходят вместе с текстурами (см. webVanilla.download).
 */
export type RawModels = Record<string, unknown>;

const mem = new Map<string, Promise<RawModels | null>>();

export function getModels(version: string): Promise<RawModels | null> {
  if (!mem.has(version)) {
    const p = load(version);
    mem.set(version, p);
    p.then((r) => { if (!r) mem.delete(version); }); // не вышло (нет сети) — в следующий раз попробуем снова
  }
  return mem.get(version)!;
}

async function load(id: string): Promise<RawModels | null> {
  const stored = await idbGet<RawModels>(MODELS_KEY(id)).catch(() => undefined);
  if (stored) return stored;
  try {
    const { zip } = await fetchJar(id);
    const models = await extractModels(zip);
    await idbSet(MODELS_KEY(id), models).catch(() => {});
    return models;
  } catch {
    return null;
  }
}
