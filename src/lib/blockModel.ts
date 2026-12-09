/**
 * Геометрия для 3D-превью: настоящие модели блоков Minecraft (JSON из client.jar), плоские предметы
 * с толщиной, как в руке, и «человечек» для брони и скинов. Всё сводится к списку четырёхугольников
 * (Quad), который рисует gl3d.ts.
 */
export type Vec3 = [number, number, number];

/** Четырёхугольник в нормированных координатах (блок 1×1×1, центр в нуле). uv — по часовой от левого верхнего. */
export interface Quad {
  p: [Vec3, Vec3, Vec3, Vec3];
  uv: [number, number][];
  /** id текстуры в модели: 'block/anvil_top', у брони/скина — 'self' */
  tex: string;
  /** множитель освещения грани (как в игре: сверху светлее, снизу темнее) */
  shade: number;
  tint?: [number, number, number];
}

type Dir = 'down' | 'up' | 'north' | 'south' | 'west' | 'east';
interface Face { uv?: number[]; texture: string; rotation?: number; tintindex?: number; cullface?: string }
interface Element {
  from: Vec3; to: Vec3; shade?: boolean;
  rotation?: { origin: Vec3; axis: 'x' | 'y' | 'z'; angle: number; rescale?: boolean };
  faces: Partial<Record<Dir, Face>>;
}
interface RawModel { parent?: string; textures?: Record<string, string>; elements?: Element[] }

export interface ResolvedModel { elements: Element[]; textures: Record<string, string>; builtin?: string }

const clean = (s: string) => s.replace(/^minecraft:/, '');

/* ---------- Разбор моделей ---------- */
export class ModelDB {
  private cache = new Map<string, ResolvedModel | null>();
  private usage?: Map<string, string[]>;
  constructor(private raw: Record<string, unknown>) {}

  has(name: string) { return clean(name) in this.raw; }

  resolve(name: string): ResolvedModel | null {
    name = clean(name);
    if (this.cache.has(name)) return this.cache.get(name)!;
    const out = this.resolveUncached(name, 0);
    this.cache.set(name, out);
    return out;
  }

  private resolveUncached(name: string, depth: number): ResolvedModel | null {
    if (depth > 12) return null;
    if (name.startsWith('builtin/')) return { elements: [], textures: {}, builtin: name.slice(8) };
    const m = this.raw[name] as RawModel | undefined;
    if (!m) return null;
    const parent = m.parent ? this.resolveUncached(clean(m.parent), depth + 1) : null;
    return {
      elements: m.elements ?? parent?.elements ?? [],
      textures: { ...(parent?.textures ?? {}), ...(m.textures ?? {}) },
      builtin: parent?.builtin,
    };
  }

  /** '#side' → 'block/anvil'; null, если ссылка не раскрылась до настоящей текстуры */
  static texId(textures: Record<string, string>, ref: string): string | null {
    let cur = ref;
    for (let i = 0; i < 10 && cur?.startsWith('#'); i++) cur = textures[cur.slice(1)];
    return cur && !cur.startsWith('#') ? clean(cur) : null;
  }

  /** Все модели block/*, которые используют эту текстуру (для файлов вроде anvil_top или oak_log_top) */
  modelsUsing(tex: string): string[] {
    if (!this.usage) {
      this.usage = new Map();
      for (const name of Object.keys(this.raw)) {
        if (!name.startsWith('block/')) continue;
        const r = this.resolve(name);
        if (!r || !r.elements.length) continue;
        const seen = new Set<string>();
        for (const el of r.elements) for (const f of Object.values(el.faces)) {
          const id = f && ModelDB.texId(r.textures, f.texture);
          if (id) seen.add(id);
        }
        for (const id of seen) (this.usage.get(id) ?? this.usage.set(id, []).get(id)!).push(name);
      }
    }
    return this.usage.get(tex) ?? [];
  }

  /** Какая модель показывает текстуру block/X: сначала одноимённая, потом без суффикса, потом поиск по использованию */
  modelForBlockTexture(path: string): string | null {
    const tex = path.replace(/\.png$/, '');
    const base = tex.replace(/^block\//, '');
    const ok = (n: string) => { const r = this.has(n) ? this.resolve(n) : null; return !!r && r.elements.length > 0; };
    if (ok(`block/${base}`)) return `block/${base}`;
    let b = base;
    for (let i = 0; i < 3; i++) {
      const nb = b.replace(/_(top|side|bottom|front|back|end|inner|outer|on|off|lit|upper|lower|head|foot|stem|vert|horizontal|\d+)$/, '');
      if (nb === b) break;
      b = nb;
      if (ok(`block/${b}`)) return `block/${b}`;
    }
    const used = this.modelsUsing(tex).filter((n) => !/(template|_inventory$|^block\/(cube|cross|tinted|slab|stairs)\b)/.test(n));
    if (!used.length) return null;
    const stem = base.replace(/_(top|side|bottom|front|back|end)$/, '');
    used.sort((a, c) => score(a, stem) - score(c, stem) || a.length - c.length || a.localeCompare(c));
    return used[0];
  }
}

function score(name: string, stem: string): number {
  const n = name.replace(/^block\//, '');
  if (n === stem) return 0;
  if (n.startsWith(stem)) return 1;
  if (stem.startsWith(n)) return 2;
  return 3;
}

/* ---------- Цвета биомов по умолчанию (трава, листва, вода) ---------- */
function tintFor(tex: string): [number, number, number] {
  const hex = /grass|fern|sugar_cane|bush/.test(tex) ? 0x91bd59
    : /leaves|vine/.test(tex) ? 0x77ab2f
      : /water/.test(tex) ? 0x3f76e4
        : /lily_pad/.test(tex) ? 0x208030
          : 0xffffff;
  return [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

/* ---------- Геометрия граней (как FaceInfo в игре): порядок вершин и разворачивание UV ---------- */
const FACE_VERTS: Record<Dir, (f: Vec3, t: Vec3) => [Vec3, Vec3, Vec3, Vec3]> = {
  down: (f, t) => [[f[0], f[1], t[2]], [f[0], f[1], f[2]], [t[0], f[1], f[2]], [t[0], f[1], t[2]]],
  up: (f, t) => [[f[0], t[1], f[2]], [f[0], t[1], t[2]], [t[0], t[1], t[2]], [t[0], t[1], f[2]]],
  north: (f, t) => [[t[0], t[1], f[2]], [t[0], f[1], f[2]], [f[0], f[1], f[2]], [f[0], t[1], f[2]]],
  south: (f, t) => [[f[0], t[1], t[2]], [f[0], f[1], t[2]], [t[0], f[1], t[2]], [t[0], t[1], t[2]]],
  west: (f, t) => [[f[0], t[1], f[2]], [f[0], f[1], f[2]], [f[0], f[1], t[2]], [f[0], t[1], t[2]]],
  east: (f, t) => [[t[0], t[1], t[2]], [t[0], f[1], t[2]], [t[0], f[1], f[2]], [t[0], t[1], f[2]]],
};
const defaultUV = (d: Dir, f: Vec3, t: Vec3): number[] => ({
  down: [f[0], 16 - t[2], t[0], 16 - f[2]],
  up: [f[0], f[2], t[0], t[2]],
  north: [16 - t[0], 16 - t[1], 16 - f[0], 16 - f[1]],
  south: [f[0], 16 - t[1], t[0], 16 - f[1]],
  west: [f[2], 16 - t[1], t[2], 16 - f[1]],
  east: [16 - t[2], 16 - t[1], 16 - f[2], 16 - f[1]],
}[d]);
const FACE_NORMAL: Record<Dir, Vec3> = {
  down: [0, -1, 0], up: [0, 1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0],
};

function rotate(v: Vec3, axis: 'x' | 'y' | 'z', rad: number): Vec3 {
  const c = Math.cos(rad), s = Math.sin(rad);
  if (axis === 'x') return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
  if (axis === 'y') return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
}

/** Освещение по направлению грани: сверху 1, снизу 0.5, север/юг 0.8, запад/восток 0.6 */
export function shadeOf(n: Vec3): number {
  return n[1] * n[1] * (n[1] > 0 ? 1 : 0.5) + n[2] * n[2] * 0.8 + n[0] * n[0] * 0.6;
}

/** Геометрия блочной модели (elements → quads) */
export function modelQuads(model: ResolvedModel): Quad[] {
  const out: Quad[] = [];
  for (const el of model.elements) {
    for (const [d, face] of Object.entries(el.faces) as [Dir, Face][]) {
      if (!face) continue;
      const tex = ModelDB.texId(model.textures, face.texture);
      if (!tex) continue;
      let pts = FACE_VERTS[d](el.from, el.to);
      let n: Vec3 = [...FACE_NORMAL[d]];
      const r = el.rotation;
      if (r) {
        const rad = (r.angle * Math.PI) / 180;
        const rescale = r.rescale ? 1 / Math.cos(rad) : 1;
        pts = pts.map((p) => {
          let v: Vec3 = [p[0] - r.origin[0], p[1] - r.origin[1], p[2] - r.origin[2]];
          v = rotate(v, r.axis, rad);
          if (r.rescale) {
            if (r.axis !== 'x') v[0] *= rescale;
            if (r.axis !== 'y') v[1] *= rescale;
            if (r.axis !== 'z') v[2] *= rescale;
          }
          return [v[0] + r.origin[0], v[1] + r.origin[1], v[2] + r.origin[2]] as Vec3;
        }) as typeof pts;
        n = rotate(n, r.axis, rad);
      }
      const uv = face.uv ?? defaultUV(d, el.from, el.to);
      const shift = (((face.rotation ?? 0) / 90) % 4 + 4) % 4;
      const corners: [number, number][] = [[uv[0], uv[1]], [uv[0], uv[3]], [uv[2], uv[3]], [uv[2], uv[1]]];
      out.push({
        p: pts.map((p) => [(p[0] - 8) / 16, (p[1] - 8) / 16, (p[2] - 8) / 16] as Vec3) as Quad['p'],
        uv: [0, 1, 2, 3].map((i) => { const c = corners[(i + shift) % 4]; return [c[0] / 16, c[1] / 16] as [number, number]; }),
        tex,
        shade: el.shade === false ? 1 : shadeOf(n),
        tint: face.tintindex != null ? tintFor(tex) : undefined,
      });
    }
  }
  return out;
}

/** Куб с одной текстурой на всех гранях — запасной вариант, если модели недоступны */
export function cubeQuads(tex: string): Quad[] {
  return modelQuads({
    elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries((['down', 'up', 'north', 'south', 'west', 'east'] as Dir[]).map((d) => [d, { texture: '#t' }])) }],
    textures: { t: tex },
  });
}

/* ---------- Предметы: плоская картинка с толщиной в 1 пиксель, как в руке ---------- */
export interface SpriteData { w: number; h: number; data: Uint8ClampedArray }

export function spriteQuads(tex: string, img: SpriteData): Quad[] {
  const fw = img.w, fh = Math.min(img.h, img.w); // у анимированных берём первый кадр
  const t = 0.5 / 16; // половина толщины
  const half = 0.5;
  const out: Quad[] = [];
  const front: Quad['p'] = [[-half, half, t], [-half, -half, t], [half, -half, t], [half, half, t]];
  const back: Quad['p'] = [[half, half, -t], [half, -half, -t], [-half, -half, -t], [-half, half, -t]];
  const full = [[0, 0], [0, 1], [1, 1], [1, 0]] as [number, number][];
  const vscale = fh / img.h;
  const fullUV = full.map(([u, v]) => [u, v * vscale] as [number, number]);
  out.push({ p: front, uv: fullUV, tex, shade: 1 });
  out.push({ p: back, uv: [[1, 0], [1, vscale], [0, vscale], [0, 0]], tex, shade: 1 });
  const a = (x: number, y: number) => (x < 0 || y < 0 || x >= fw || y >= fh ? 0 : img.data[(y * img.w + x) * 4 + 3]);
  const px = (x: number) => -half + (x / fw);
  const py = (y: number) => half - (y / fh);
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
    if (!a(x, y)) continue;
    // UV в центр пикселя — грань толщиной в пиксель красится ровно его цветом
    const u = (x + 0.5) / fw, v = ((y + 0.5) / fh) * vscale;
    const e = (p: Quad['p'], shade: number) => out.push({ p, uv: [[u, v], [u, v], [u, v], [u, v]], tex, shade });
    if (!a(x, y - 1)) e([[px(x), py(y), t], [px(x), py(y), -t], [px(x + 1), py(y), -t], [px(x + 1), py(y), t]], 1);
    if (!a(x, y + 1)) e([[px(x), py(y + 1), -t], [px(x), py(y + 1), t], [px(x + 1), py(y + 1), t], [px(x + 1), py(y + 1), -t]], 0.5);
    if (!a(x - 1, y)) e([[px(x), py(y), -t], [px(x), py(y), t], [px(x), py(y + 1), t], [px(x), py(y + 1), -t]], 0.6);
    if (!a(x + 1, y)) e([[px(x + 1), py(y), t], [px(x + 1), py(y), -t], [px(x + 1), py(y + 1), -t], [px(x + 1), py(y + 1), t]], 0.6);
  }
  return out;
}

/* ---------- Человечек: броня и скины (раскладка «ящиков» как в игре) ---------- */
interface BoxSpec {
  /** границы в пикселях, y вверх, начало — центр между ступнями на земле */
  min: Vec3; max: Vec3;
  /** смещение области текстуры (u, v) и размер ящика (w×h×d) в пикселях */
  uv: [number, number]; size: Vec3;
  mirror?: boolean;
  grow?: number;
}

function boxQuads(b: BoxSpec, texW: number, texH: number, tex: string): Quad[] {
  const g = b.grow ?? 0;
  const [x0, y0, z0] = b.min.map((v) => v - g) as Vec3;
  const [x1, y1, z1] = b.max.map((v) => v + g) as Vec3;
  const [u, v] = b.uv;
  const [w, h, d] = b.size;
  const rect = (ru: number, rv: number, rw: number, rh: number, flip: boolean): [number, number][] => {
    const a = ru / texW, c = (ru + rw) / texW, t = rv / texH, bt = (rv + rh) / texH;
    const [l, r] = flip ? [c, a] : [a, c];
    return [[l, t], [l, bt], [r, bt], [r, t]];
  };
  const m = !!b.mirror;
  // области: правая сторона персонажа (−x), перед (+z), левая (+x), зад (−z)
  const rightReg: [number, number, number, number] = [u, v + d, d, h];
  const frontReg: [number, number, number, number] = [u + d, v + d, w, h];
  const leftReg: [number, number, number, number] = [u + d + w, v + d, d, h];
  const backReg: [number, number, number, number] = [u + d + w + d, v + d, w, h];
  const N = (p: Vec3) => [(p[0]) / 16, (p[1] - 16) / 16, p[2] / 16] as Vec3;
  const q = (pts: Quad['p'], uvs: [number, number][], shade: number): Quad => ({ p: pts.map(N) as Quad['p'], uv: uvs, tex, shade });
  return [
    q([[x0, y1, z1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1]], rect(...frontReg, m), 0.8),
    q([[x1, y1, z0], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0]], rect(...backReg, m), 0.8),
    q([[x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0]], rect(...(m ? rightReg : leftReg), m), 0.6),
    q([[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], rect(...(m ? leftReg : rightReg), m), 0.6),
    q([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], rect(u + d, v, w, d, m), 1),
    q([[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]], rect(u + d + w, v, w, d, m), 0.5),
  ];
}

export type HumanoidKind = 'armor-outer' | 'armor-inner' | 'skin' | 'skin-slim' | 'mob';

/** Все части тела. Броня надевается с раздутием 1.0 (слой 1) и 0.5 (слой 2, поножи), как в игре. */
export function humanoidQuads(kind: HumanoidKind, texW: number, texH: number, tex = 'self'): Quad[] {
  const out: Quad[] = [];
  const add = (b: BoxSpec) => out.push(...boxQuads(b, texW, texH, tex));
  const armor = kind === 'armor-outer' || kind === 'armor-inner';
  const grow = kind === 'armor-outer' ? 1 : kind === 'armor-inner' ? 0.5 : 0;
  const modern = texH >= 64 && (kind === 'skin' || kind === 'skin-slim');
  const aw = kind === 'skin-slim' ? 3 : 4; // ширина руки
  const G = (extra = 0) => grow + extra;
  const parts = !armor || kind === 'armor-outer';

  if (parts) add({ min: [-4, 24, -4], max: [4, 32, 4], uv: [0, 0], size: [8, 8, 8], grow: G() });
  add({ min: [-4, 12, -2], max: [4, 24, 2], uv: [16, 16], size: [8, 12, 4], grow: G() });
  if (parts) {
    // правая рука: слева на экране (−x)
    add({ min: [-4 - aw, 12, -2], max: [-4, 24, 2], uv: [40, 16], size: [aw, 12, 4], grow: G() });
    add({ min: [4, 12, -2], max: [4 + aw, 24, 2], uv: modern ? [32, 48] : [40, 16], size: [aw, 12, 4], mirror: !modern, grow: G() });
  }
  add({ min: [-4, 0, -2], max: [0, 12, 2], uv: [0, 16], size: [4, 12, 4], grow: G() });
  add({ min: [0, 0, -2], max: [4, 12, 2], uv: modern ? [16, 48] : [0, 16], size: [4, 12, 4], mirror: !modern, grow: G() });

  if (modern) {
    // второй слой скина (шапка, куртка, рукава, штаны) — чуть крупнее основного
    add({ min: [-4, 24, -4], max: [4, 32, 4], uv: [32, 0], size: [8, 8, 8], grow: 0.5 });
    add({ min: [-4, 12, -2], max: [4, 24, 2], uv: [16, 32], size: [8, 12, 4], grow: 0.25 });
    add({ min: [-4 - aw, 12, -2], max: [-4, 24, 2], uv: [40, 32], size: [aw, 12, 4], grow: 0.25 });
    add({ min: [4, 12, -2], max: [4 + aw, 24, 2], uv: [48, 48], size: [aw, 12, 4], grow: 0.25 });
    add({ min: [-4, 0, -2], max: [0, 12, 2], uv: [0, 32], size: [4, 12, 4], grow: 0.25 });
    add({ min: [0, 0, -2], max: [4, 12, 2], uv: [0, 48], size: [4, 12, 4], grow: 0.25 });
  }
  return out;
}

/** Какой тип «человечка» у этого файла текстуры (null — не наш случай) */
export function humanoidKind(path: string): HumanoidKind | null {
  if (/^entity\/equipment\/humanoid_leggings\//.test(path) || /^models\/armor\/.+_layer_2\.png$/.test(path)) return 'armor-inner';
  if (/^entity\/equipment\/humanoid\//.test(path) || /^models\/armor\/.+_layer_1\.png$/.test(path)) return 'armor-outer';
  if (/^entity\/player\/slim\//.test(path)) return 'skin-slim';
  if (/^entity\/player\/wide\//.test(path) || /^entity\/(steve|alex)\.png$/.test(path)) return 'skin';
  if (/^entity\/zombie\/(zombie|husk)\.png$/.test(path)) return 'mob';
  return null;
}

export function boundsRadius(quads: Quad[]): number {
  let r = 0.5;
  for (const q of quads) for (const p of q.p) r = Math.max(r, Math.hypot(p[0], p[1], p[2]));
  return r;
}
