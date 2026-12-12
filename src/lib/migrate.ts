import { vanilla } from './platform';
import { BaseCatalog, getCatalog, loadPixels, pixelHash, matchesQuery } from './textures';
import type { TextureEntry } from './packs';

export type Stage = 'catalogs' | 'read' | 'pixels';
export type Progress = (stage: Stage, done: number, total: number) => void;

export interface Move {
  from: string;
  to: string;
  how: 'bytes' | 'pixels' | 'name';
  alt: string[];
}

export interface Lost {
  path: string;
  hints: string[];
}

export interface Plan {
  from: string;
  to: string;
  keep: number;
  custom: string[];
  moves: Move[];
  lost: Lost[];
  targetPaths: string[];
}

export type Choice = { kind: 'move'; to: string } | { kind: 'keep' } | { kind: 'drop' };

export interface Applied {
  textures: Record<string, TextureEntry>;
  moved: { from: string; to: string; entry: TextureEntry }[];
  dropped: TextureEntry[];
  skipped: number;
}

const READ_BATCH = 48;
const MAX_DECODES = 3500;
const DECODE_BATCH = 24;
const PNG_PREFIX = 'data:image/png;base64,';

export class CatalogError extends Error {
  constructor(public version: string) { super('catalog'); }
}

async function catalogFor(version: string): Promise<BaseCatalog> {
  const cat = await getCatalog(version);
  if (cat.kind !== 'vanilla' || cat.error || cat.version !== version) throw new CatalogError(version);
  return cat;
}

async function readRaw(version: string, path: string): Promise<string | null> {
  try {
    return (await vanilla.read(version, path))
      ?? (await vanilla.read(version, path.replace(/^block\//, 'blocks/').replace(/^item\//, 'items/')));
  } catch { return null; }
}

function dimsOf(url: string): string | null {
  if (!url.startsWith(PNG_PREFIX)) return null;
  try {
    const raw = atob(url.slice(PNG_PREFIX.length, PNG_PREFIX.length + 32));
    const n = (o: number) => ((raw.charCodeAt(o) << 24) | (raw.charCodeAt(o + 1) << 16) | (raw.charCodeAt(o + 2) << 8) | raw.charCodeAt(o + 3)) >>> 0;
    return `${n(16)}x${n(20)}`;
  } catch { return null; }
}

const SYNONYMS: Record<string, string> = { lower: 'bottom', upper: 'top' };

function nameKey(p: string): string {
  const stem = baseOf(p).replace(/\.png$/, '').split(/[_-]/).map((x) => SYNONYMS[x] ?? x).join('');
  return `${dirOf(p)}|${stem.split('').sort().join('')}`;
}

const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/'));
const tokensOf = (p: string) => new Set(baseOf(p).replace(/\.png$/, '').split(/[_-]/).filter(Boolean));

export function similarity(a: string, b: string): number {
  const ta = tokensOf(a), tb = tokensOf(b);
  let inter = 0;
  ta.forEach((x) => { if (tb.has(x)) inter++; });
  const jaccard = inter / (ta.size + tb.size - inter || 1);
  return jaccard * 2 + (dirOf(a) === dirOf(b) ? 1 : 0) + (baseOf(a) === baseOf(b) ? 1 : 0);
}

async function readAll(version: string, paths: string[], progress: Progress): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < paths.length; i += READ_BATCH) {
    const chunk = paths.slice(i, i + READ_BATCH);
    const got = await Promise.all(chunk.map((p) => readRaw(version, p)));
    chunk.forEach((p, k) => { const d = got[k]; if (d) out.set(p, d); });
    progress('read', Math.min(paths.length, i + READ_BATCH), paths.length);
  }
  return out;
}

function assign(pairs: { from: string; to: string }[], takenFrom: Set<string>, takenTo: Set<string>) {
  const scored = pairs
    .map((p) => ({ ...p, score: similarity(p.from, p.to) }))
    .sort((a, b) => b.score - a.score || a.to.localeCompare(b.to) || a.from.localeCompare(b.from));
  const chosen: { from: string; to: string }[] = [];
  for (const p of scored) {
    if (takenFrom.has(p.from) || takenTo.has(p.to)) continue;
    takenFrom.add(p.from); takenTo.add(p.to);
    chosen.push({ from: p.from, to: p.to });
  }
  return { chosen, scored };
}

export async function buildPlan(packTextures: Record<string, TextureEntry>, from: string, to: string, progress: Progress = () => {}): Promise<Plan> {
  progress('catalogs', 0, 2);
  const src = await catalogFor(from);
  progress('catalogs', 1, 2);
  const dst = await catalogFor(to);
  progress('catalogs', 2, 2);

  const srcSet = new Set(src.paths);
  const dstSet = new Set(dst.paths);
  const own = Object.keys(packTextures);
  const gone = own.filter((p) => !dstSet.has(p) && srcSet.has(p));
  const custom = own.filter((p) => !dstSet.has(p) && !srcSet.has(p));
  const keep = own.length - gone.length - custom.length;

  const moves: Move[] = [];
  const lost: Lost[] = [];
  const occupied = new Set(own);
  const pool = dst.paths.filter((p) => !srcSet.has(p) && !occupied.has(p));

  if (gone.length) {
    const srcBytes = await readAll(from, gone, (s, d, t) => progress(s, d, t));
    const dstBytes = await readAll(to, pool, (s, d, t) => progress(s, d, t));
    const index = new Map<string, string[]>();
    dstBytes.forEach((data, path) => { const l = index.get(data); if (l) l.push(path); else index.set(data, [path]); });

    const takenFrom = new Set<string>();
    const takenTo = new Set<string>();
    const found = new Map<string, { to: string; how: Move['how']; alt: string[] }>();

    const byBytes: { from: string; to: string }[] = [];
    for (const p of gone) {
      const data = srcBytes.get(p);
      for (const q of (data && index.get(data)) || []) byBytes.push({ from: p, to: q });
    }
    const first = assign(byBytes, takenFrom, takenTo);
    for (const c of first.chosen) {
      found.set(c.from, { ...c, how: 'bytes', alt: first.scored.filter((s) => s.from === c.from && s.to !== c.to).map((s) => s.to) });
    }

    const rest = gone.filter((p) => !found.has(p) && srcBytes.has(p));
    if (rest.length) {
      const wanted = new Map<string, string[]>();
      for (const p of rest) { const d = dimsOf(srcBytes.get(p)!); if (d) wanted.set(d, [...(wanted.get(d) ?? []), p]); }
      const candidates = pool.filter((q) => !takenTo.has(q) && wanted.has(dimsOf(dstBytes.get(q) ?? '') ?? ''));
      const limited = candidates.slice(0, MAX_DECODES);
      const hashes = new Map<string, string[]>();
      progress('pixels', 0, limited.length);
      for (let i = 0; i < limited.length; i += DECODE_BATCH) {
        const chunk = limited.slice(i, i + DECODE_BATCH);
        const got = await Promise.all(chunk.map((q) => loadPixels(dstBytes.get(q)!).then(pixelHash).catch(() => null)));
        chunk.forEach((q, k) => { const h = got[k]; if (h) { const l = hashes.get(h); if (l) l.push(q); else hashes.set(h, [q]); } });
        progress('pixels', Math.min(limited.length, i + DECODE_BATCH), limited.length);
      }
      const byPixels: { from: string; to: string }[] = [];
      for (const p of rest) {
        try {
          const h = pixelHash(await loadPixels(srcBytes.get(p)!));
          for (const q of hashes.get(h) ?? []) byPixels.push({ from: p, to: q });
        } catch { }
      }
      const second = assign(byPixels, takenFrom, takenTo);
      for (const c of second.chosen) {
        found.set(c.from, { ...c, how: 'pixels', alt: second.scored.filter((s) => s.from === c.from && s.to !== c.to).map((s) => s.to) });
      }
    }

    const byKey = new Map<string, string[]>();
    for (const q of pool) if (!takenTo.has(q)) { const k = nameKey(q); const l = byKey.get(k); if (l) l.push(q); else byKey.set(k, [q]); }
    const byName: { from: string; to: string }[] = [];
    for (const p of gone) if (!found.has(p)) for (const q of byKey.get(nameKey(p)) ?? []) byName.push({ from: p, to: q });
    const third = assign(byName, takenFrom, takenTo);
    for (const c of third.chosen) {
      found.set(c.from, { ...c, how: 'name', alt: third.scored.filter((s) => s.from === c.from && s.to !== c.to).map((s) => s.to) });
    }

    for (const p of gone) {
      const f = found.get(p);
      if (f) moves.push({ from: p, to: f.to, how: f.how, alt: f.alt });
      else {
        const hints = dst.paths
          .filter((q) => !occupied.has(q) || q === p)
          .map((q) => ({ q, s: similarity(p, q) }))
          .filter((x) => x.s >= 1.5)
          .sort((a, b) => b.s - a.s || a.q.localeCompare(b.q))
          .slice(0, 4)
          .map((x) => x.q);
        lost.push({ path: p, hints });
      }
    }
  }

  moves.sort((a, b) => a.from.localeCompare(b.from));
  lost.sort((a, b) => a.path.localeCompare(b.path));
  return { from, to, keep, custom, moves, lost, targetPaths: dst.paths };
}

export function searchTargets(plan: Plan, query: string, limit = 8): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const out: string[] = [];
  for (const p of plan.targetPaths) {
    if (matchesQuery(p, needle)) { out.push(p); if (out.length >= limit) break; }
  }
  return out;
}

export function defaultChoices(plan: Plan): Record<string, Choice> {
  const c: Record<string, Choice> = {};
  for (const m of plan.moves) c[m.from] = { kind: 'move', to: m.to };
  for (const l of plan.lost) c[l.path] = { kind: 'keep' };
  return c;
}

export function applyPlan(textures: Record<string, TextureEntry>, choices: Record<string, Choice>, now = Date.now()): Applied {
  const next: Record<string, TextureEntry> = { ...textures };
  const moving: { from: string; to: string }[] = [];
  const dropped: TextureEntry[] = [];
  for (const [from, c] of Object.entries(choices)) {
    if (!textures[from]) continue;
    if (c.kind === 'drop') { dropped.push(textures[from]); delete next[from]; }
    else if (c.kind === 'move' && c.to !== from) { moving.push({ from, to: c.to }); delete next[from]; }
  }
  const moved: Applied['moved'] = [];
  let skipped = 0;
  for (const m of moving.sort((a, b) => a.from.localeCompare(b.from))) {
    const entry = textures[m.from];
    if (next[m.to]) { next[m.from] = entry; skipped++; continue; }
    next[m.to] = { ...entry, path: m.to, updatedAt: now };
    moved.push({ from: m.from, to: m.to, entry });
  }
  return { textures: next, moved, dropped, skipped };
}
