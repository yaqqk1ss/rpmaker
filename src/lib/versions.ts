import { create } from 'zustand';
import { bridge } from './platform';

/**
 * Версии Java Edition и форматы ресурспаков.
 * Таблица снята с version.json внутри официальных jar Mojang (декабрь 2026).
 * В exe список версий дополнительно подтягивается из манифеста Mojang — новые версии
 * появятся сами, а их формат прочитается из скачанного jar.
 */
export type PackFormat = [number, number];

const KNOWN: [string, number, number?][] = [
  ['26.3', 97, 1], ['26.2', 88], ['26.1.2', 84], ['26.1.1', 84], ['26.1', 84],
  ['1.21.11', 75], ['1.21.10', 69], ['1.21.9', 69], ['1.21.8', 64], ['1.21.7', 64], ['1.21.6', 63], ['1.21.5', 55],
  ['1.21.4', 46], ['1.21.3', 42], ['1.21.2', 42], ['1.21.1', 34], ['1.21', 34],
  ['1.20.6', 32], ['1.20.5', 32], ['1.20.4', 22], ['1.20.3', 22], ['1.20.2', 18], ['1.20.1', 15], ['1.20', 15],
  ['1.19.4', 13], ['1.19.3', 12], ['1.19.2', 9], ['1.19.1', 9], ['1.19', 9],
  ['1.18.2', 8], ['1.18.1', 8], ['1.18', 8], ['1.17.1', 7], ['1.17', 7],
  ['1.16.5', 6], ['1.16.4', 6], ['1.16.3', 6], ['1.16.2', 6], ['1.16.1', 5], ['1.16', 5],
  ['1.15.2', 5], ['1.15.1', 5], ['1.15', 5], ['1.14.4', 4], ['1.14.3', 4], ['1.14.2', 4], ['1.14.1', 4], ['1.14', 4],
  ['1.13.2', 4], ['1.13.1', 4], ['1.13', 4],
  ['1.12.2', 3], ['1.12.1', 3], ['1.12', 3], ['1.11.2', 3], ['1.11.1', 3], ['1.11', 3],
  ['1.10.2', 2], ['1.10.1', 2], ['1.10', 2], ['1.9.4', 2], ['1.9.3', 2], ['1.9.2', 2], ['1.9.1', 2], ['1.9', 2],
  ['1.8.9', 1], ['1.8.8', 1], ['1.8.7', 1], ['1.8.6', 1], ['1.8.5', 1], ['1.8.4', 1], ['1.8.3', 1], ['1.8.2', 1], ['1.8.1', 1], ['1.8', 1],
  ['1.7.10', 1], ['1.7.9', 1], ['1.7.8', 1], ['1.7.7', 1], ['1.7.6', 1], ['1.7.5', 1], ['1.7.4', 1], ['1.7.2', 1], ['1.6.4', 1], ['1.6.2', 1],
];

const knownFormat = new Map<string, PackFormat>(KNOWN.map(([id, a, b]) => [id, [a, b ?? 0]]));

export const DEFAULT_VERSION = '26.3';
export const OLDEST_VERSION = '1.6.2';

/** Список версий (новые сверху). В exe дополняется из манифеста Mojang. */
interface VersionsState { list: string[]; formats: Record<string, PackFormat>; load(): Promise<void> }
export const useVersions = create<VersionsState>((set, get) => ({
  list: KNOWN.map(([id]) => id),
  formats: {},
  async load() {
    const rel = await bridge?.vanilla.releases();
    if (rel?.length) {
      const ids = rel.map((r) => r.id);
      const extra = get().list.filter((id) => !ids.includes(id));
      set({ list: [...ids, ...extra].sort((a, b) => cmpVersion(b, a)) });
    }
  },
}));

/** Формат: сначала из скачанного jar, потом из таблицы, иначе — как у ближайшей старшей версии */
export function formatFor(version: string): PackFormat {
  const dl = useVersions.getState().formats[version];
  if (dl) return dl;
  const k = knownFormat.get(version);
  if (k) return k;
  const newer = KNOWN.find(([id]) => cmpVersion(id, version) <= 0);
  return newer ? [newer[1], newer[2] ?? 0] : [KNOWN[0][1], KNOWN[0][2] ?? 0];
}

export function rememberFormat(version: string, f: PackFormat | null | undefined) {
  if (!f) return;
  useVersions.setState((s) => ({ formats: { ...s.formats, [version]: f } }));
}

export function formatLabel(f: PackFormat) { return f[1] ? `${f[0]}.${f[1]}` : `${f[0]}`; }

/** Версия по формату из чужого pack.mcmeta */
export function versionForFormat(format: number): string {
  return KNOWN.find(([, a]) => a <= format)?.[0] ?? DEFAULT_VERSION;
}

/** Содержимое pack.mcmeta. С 1.21.9 (формат 65+) — min_format/max_format вместо pack_format */
export function mcmeta(format: PackFormat, description: string) {
  if (format[0] >= 65) return { pack: { description, min_format: format, max_format: format } };
  return { pack: { pack_format: format[0], description } };
}

/** До 1.13 папки назывались blocks/ и items/ */
export function toLegacyPath(path: string, format: PackFormat): string {
  if (format[0] >= 4) return path;
  return path.replace(/^block\//, 'blocks/').replace(/^item\//, 'items/');
}
export function fromLegacyPath(path: string): string {
  return path.replace(/^blocks\//, 'block/').replace(/^items\//, 'item/');
}

/** Сравнение версий вида 1.21.4 / 26.1.2 */
export function cmpVersion(a: string, b: string): number {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Группа для <optgroup>: 26.x, 1.21.x … */
export function versionGroup(v: string) {
  const p = v.split('.');
  return p[0] === '1' ? `${p[0]}.${p[1]}` : p[0];
}
