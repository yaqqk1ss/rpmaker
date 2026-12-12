import type { Pack, SoundEntry, TextureEntry } from './packs';
import { fingerprint } from './gallery';
import { isInternalPath, readInvAnim } from './invAnim';
import { categoryOf } from './textures';
import { cmpVersion } from './versions';

export const MERGE_LIMIT = { free: 2, pro: 10 } as const;

export interface Variant {
  packIds: string[];
  entry: TextureEntry;
}

export interface Conflict {
  path: string;
  category: string;
  variants: Variant[];
}

export interface MergeInfo {
  total: number;
  conflicts: Conflict[];
  sounds: number;
  extras: number;
  inventory: boolean;
}

export interface MergeMeta {
  name: string;
  description: string;
  version: string;
}

export type MergeResult = Pick<Pack, 'name' | 'description' | 'version' | 'icon' | 'textures' | 'sounds' | 'extra' | 'origin'>;

const entrySig = (e: TextureEntry) => e.data + (e.anim ? JSON.stringify(e.anim) : '');

function holdersOf(packs: Pack[]) {
  const map = new Map<string, { packId: string; entry: TextureEntry }[]>();
  for (const p of packs) {
    for (const [path, entry] of Object.entries(p.textures)) {
      const list = map.get(path);
      if (list) list.push({ packId: p.id, entry });
      else map.set(path, [{ packId: p.id, entry }]);
    }
  }
  return map;
}

export function analyze(packs: Pack[]): MergeInfo {
  const conflicts: Conflict[] = [];
  const all = holdersOf(packs);
  for (const [path, holders] of all) {
    if (holders.length < 2) continue;
    const variants: Variant[] = [];
    for (const h of holders) {
      const sig = entrySig(h.entry);
      const found = variants.find((v) => entrySig(v.entry) === sig);
      if (found) found.packIds.push(h.packId);
      else variants.push({ packIds: [h.packId], entry: h.entry });
    }
    if (variants.length > 1) conflicts.push({ path, category: categoryOf(path), variants });
  }
  conflicts.sort((a, b) => a.path.localeCompare(b.path));
  const soundPaths = new Set<string>();
  const extraPaths = new Set<string>();
  for (const p of packs) {
    Object.keys(p.sounds ?? {}).forEach((k) => soundPaths.add(k));
    Object.keys(p.extra ?? {}).filter((k) => !isInternalPath(k)).forEach((k) => extraPaths.add(k));
  }
  return {
    total: all.size, conflicts, sounds: soundPaths.size, extras: extraPaths.size,
    inventory: packs.some((p) => !!readInvAnim(p.extra)),
  };
}

export const winnerOf = (c: Conflict, picks: Record<string, string>) => {
  const want = picks[c.path];
  return c.variants.find((v) => want && v.packIds.includes(want)) ?? c.variants[0];
};

export function pickAll(conflicts: Conflict[], packId: string, base: Record<string, string> = {}): Record<string, string> {
  const next = { ...base };
  for (const c of conflicts) if (c.variants.some((v) => v.packIds.includes(packId))) next[c.path] = packId;
  return next;
}

export function highestVersion(packs: Pack[]): string {
  return packs.reduce((best, p) => (cmpVersion(p.version, best) > 0 ? p.version : best), packs[0]?.version ?? '');
}

export function defaultName(packs: Pack[], max = 40): string {
  const joined = packs.map((p) => p.name.trim() || '…').join(' + ');
  return joined.length <= max ? joined : joined.slice(0, max - 1).trimEnd() + '…';
}

export function mergePacks(packs: Pack[], picks: Record<string, string>, meta: MergeMeta): MergeResult {
  const textures: Record<string, TextureEntry> = {};
  for (const [path, holders] of holdersOf(packs)) {
    const want = picks[path];
    const chosen = (want && holders.find((h) => h.packId === want)) || holders[0];
    textures[path] = structuredClone(chosen.entry);
  }

  const sounds: Record<string, SoundEntry> = {};
  for (const p of packs) for (const [path, s] of Object.entries(p.sounds ?? {})) if (!sounds[path]) sounds[path] = structuredClone(s);

  const extra: Record<string, string> = {};
  for (const p of packs) for (const [path, data] of Object.entries(p.extra ?? {})) if (!isInternalPath(path) && !(path in extra)) extra[path] = data;
  const inventory = packs.find((p) => readInvAnim(p.extra));
  if (inventory?.extra) for (const [path, data] of Object.entries(inventory.extra)) if (isInternalPath(path)) extra[path] = data;

  const sourceOrigin = packs.find((p) => p.origin)?.origin;
  const icon = packs.find((p) => p.icon)?.icon;
  const origin = sourceOrigin ? { ...sourceOrigin, hash: fingerprint({ textures, icon }) } : undefined;

  return {
    name: meta.name, description: meta.description, version: meta.version, icon, textures,
    sounds: Object.keys(sounds).length ? sounds : undefined,
    extra: Object.keys(extra).length ? extra : undefined,
    origin,
  };
}
