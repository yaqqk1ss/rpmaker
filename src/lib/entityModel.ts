import { get as idbGet, set as idbSet } from 'idb-keyval';
import { Quad, shadeOf, Vec3 } from './blockModel';

/**
 * Модели сущностей (мобы, сундуки…). В client.jar их нет — в Java они зашиты в код игры. Берём
 * публичные образцы геометрии Mojang (bedrock-samples, resource_pack/models/entity): там те же
 * коробки и те же развёртки текстур, что у Java-мобов. Файл подгружается один раз и кэшируется.
 */
const CDN = 'https://cdn.jsdelivr.net/gh/Mojang/bedrock-samples@main/resource_pack/models/entity/';

/** Какие геометрии есть в образцах (имя файла без .geo.json) */
const AVAILABLE = new Set((
  'allay armadillo axolotl bat bee blaze bogged breeze camel cat chicken cod cow creaking creeper dolphin drowned ender_dragon ' +
  'enderman endermite evoker fox frog ghast glow_squid goat guardian hoglin husk iron_golem llama magma_cube mooshroom ocelot ' +
  'panda parrot phantom pig piglin pillager polar_bear pufferfish rabbit ravager salmon sheep shulker silverfish skeleton slime ' +
  'sniffer snow_golem spider squid stray strider tadpole tropical_fish turtle vex villager vindicator warden witch wither_boss ' +
  'wither_skeleton wolf zombie zombie_pigman zombie_villager horse_v3 minecart copper_golem'
).split(' '));

/** Java-имя → имя геометрии, когда они не совпадают */
const ALIAS: Record<string, string> = {
  dragon: 'ender_dragon', enderdragon: 'ender_dragon', wither: 'wither_boss', zombified_piglin: 'zombie_pigman', zombie_pigman: 'zombie_pigman',
  polarbear: 'polar_bear', magmacube: 'magma_cube', snowman: 'snow_golem', irongolem: 'iron_golem', villager: 'villager', horse: 'horse_v3',
  donkey: 'horse_v3', mule: 'horse_v3', skeleton_horse: 'horse_v3', zombie_horse: 'horse_v3', piglin_brute: 'piglin', cave_spider: 'spider',
  mooshroom: 'mooshroom', mushroom_cow: 'mooshroom', wither_skeleton: 'wither_skeleton', elder_guardian: 'guardian', tropical_fish_a: 'tropical_fish',
  tropical_fish_b: 'tropical_fish', bat: 'bat', evoker: 'evoker', illusioner: 'evoker', pillager: 'pillager', vindicator: 'vindicator',
};

/** Имя геометрии для текстуры entity/… либо null, если модели нет */
export function entityGeoName(path: string): string | null {
  if (!path.startsWith('entity/')) return null;
  const parts = path.replace(/^entity\//, '').replace(/\.png$/, '').split('/');
  if (/^(equipment|player|chest|bed|banner|conduit|signs|shield|decorated_pot|enchantment|end_crystal)/.test(parts[0])) return null;
  const base = parts[parts.length - 1];
  const stripped = base.replace(/^(temperate|cold|warm)_/, '').replace(/_(overlay|armor|outer_layer|fur|saddle|eyes|collar|charge|wool|undercoat|decoration|spots)$/, '');
  const dir = parts[0];
  for (const c of [base, stripped, dir]) {
    const n = ALIAS[c] ?? c;
    if (AVAILABLE.has(n)) return n;
  }
  return null;
}

/* ---------- Формат геометрии Bedrock ---------- */
interface Cube {
  origin: Vec3; size: Vec3; uv?: [number, number] | Record<string, { uv: [number, number]; uv_size?: [number, number] }>;
  inflate?: number; mirror?: boolean; rotation?: Vec3; pivot?: Vec3;
}
interface Bone {
  name: string; parent?: string; pivot?: Vec3; rotation?: Vec3; bind_pose_rotation?: Vec3; mirror?: boolean; neverRender?: boolean; cubes?: Cube[];
}
/** texW/texH не заданы — размер берётся из самой картинки (так в игре у деревенских и др.) */
export interface Geo { texW?: number; texH?: number; bones: Bone[]; /** родитель лежит в другом файле (ведьма ← житель) */ inheritFile?: string }

function parseGeo(json: Record<string, unknown>): Geo | null {
  // 1.12+: { "minecraft:geometry": [ { description: {...}, bones } ] }
  const list = json['minecraft:geometry'] as { description?: { texture_width?: number; texture_height?: number }; bones?: Bone[] }[] | undefined;
  if (Array.isArray(list) && list.length) {
    const g = list[0];
    return { texW: g.description?.texture_width, texH: g.description?.texture_height, bones: g.bones ?? [] };
  }
  // 1.8: { "geometry.pig.v1.8": { texturewidth, textureheight, bones } } — первая геометрия в файле
  for (const [k, v] of Object.entries(json)) {
    if (!k.startsWith('geometry.')) continue;
    const g = v as { texturewidth?: number; textureheight?: number; bones?: Bone[] };
    if (!g.bones) continue;
    let bones = g.bones;
    // «геометрия.дочерняя:геометрия.родительская» — кости родителя, часть из них переопределена (ведьма ← житель)
    const parentKey = k.includes(':') ? k.slice(k.indexOf(':') + 1) : null;
    const parent = parentKey ? (json[parentKey] as { bones?: Bone[]; texturewidth?: number; textureheight?: number } | undefined) : undefined;
    if (parent?.bones) {
      const own = new Map(bones.map((b) => [b.name, b]));
      bones = [...parent.bones.map((b) => own.get(b.name) ?? b), ...bones.filter((b) => !parent.bones!.some((p) => p.name === b.name))];
    }
    // родитель в другом файле: geometry.villager.v1.8 → villager.geo.json
    const inheritFile = parentKey && !parent ? parentKey.split('.')[1] : undefined;
    return { texW: g.texturewidth ?? parent?.texturewidth, texH: g.textureheight ?? parent?.textureheight, bones, inheritFile };
  }
  return null;
}

/** Сундук: в образцах Mojang его нет (это блок-сущность), собран вручную по модели игры. Лицевая сторона — к −z */
const CHEST: Geo = {
  texW: 64, texH: 64,
  bones: [
    { name: 'bottom', cubes: [{ origin: [-7, 0, -7], size: [14, 10, 14], uv: [0, 19] }] },
    { name: 'lid', cubes: [{ origin: [-7, 9, -7], size: [14, 5, 14], uv: [0, 0] }] },
    { name: 'lock', cubes: [{ origin: [-1, 7, -8], size: [2, 4, 1], uv: [0, 0] }] },
  ],
};

export function isChest(path: string): boolean {
  return /^entity\/chest\/(normal|trapped|ender|christmas)\.png$/.test(path);
}

const mem = new Map<string, Promise<Geo | null>>();
export function loadGeo(name: string): Promise<Geo | null> {
  if (!mem.has(name)) {
    const p = (async () => {
      const key = `rpm.geo.${name}`;
      const stored = await idbGet<Record<string, unknown>>(key).catch(() => undefined);
      let geo: Geo | null = null;
      if (stored) geo = parseGeo(stored);
      else {
        try {
          const r = await fetch(`${CDN}${name}.geo.json`);
          if (!r.ok) return null;
          const json = await r.json();
          idbSet(key, json).catch(() => {});
          geo = parseGeo(json);
        } catch { return null; }
      }
      if (geo?.inheritFile && geo.inheritFile !== name) {
        const parent = await loadGeo(geo.inheritFile);
        if (parent) {
          const own = new Map(geo.bones.map((b) => [b.name, b]));
          geo = { ...geo, bones: [...parent.bones.map((b) => own.get(b.name) ?? b), ...geo.bones.filter((b) => !parent.bones.some((p) => p.name === b.name))] };
        }
      }
      return geo;
    })();
    mem.set(name, p);
    p.then((g) => { if (!g) mem.delete(name); });
  }
  return mem.get(name)!;
}
export const chestGeo = () => CHEST;

/* ---------- Матрицы поворота (три оси, порядок как в Bedrock: сначала X, потом Y, потом Z) ---------- */
type M3 = number[]; // 3×3 по строкам
const mm = (a: M3, b: M3): M3 => {
  const o = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return o;
};
const rx = (d: number): M3 => { const r = (d * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const ry = (d: number): M3 => { const r = (d * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
const rz = (d: number): M3 => { const r = (d * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
/** Bedrock хранит углы так, что X и Y нужно инвертировать относительно правой системы (как делает Blockbench) */
const euler = (r: Vec3): M3 => mm(rz(r[2]), mm(ry(-r[1]), rx(-r[0])));
const apply = (m: M3, v: Vec3): Vec3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const isIdentity = (r?: Vec3) => !r || (!r[0] && !r[1] && !r[2]);

type FaceName = 'north' | 'south' | 'east' | 'west' | 'up' | 'down';

/** Геометрия → четырёхугольники (центрированные, лицом к +z, масштаб 1 блок = 16 px) */
export function geoQuads(geo: Geo, tex = 'self', imgW = 64, imgH = 32): Quad[] {
  const TW = geo.texW ?? imgW, TH = geo.texH ?? imgH;
  const byName = new Map(geo.bones.map((b) => [b.name, b]));
  const out: Quad[] = [];

  // цепочка трансформаций кости: свои повороты (включая bind_pose) и поворот предков
  const chain = (b: Bone): { pivot: Vec3; m: M3 }[] => {
    const list: { pivot: Vec3; m: M3 }[] = [];
    let cur: Bone | undefined = b, first = true;
    for (let i = 0; cur && i < 16; i++) {
      const rot = cur.rotation ?? (first ? cur.bind_pose_rotation : undefined);
      if (!isIdentity(rot)) list.push({ pivot: cur.pivot ?? [0, 0, 0], m: euler(rot!) });
      first = false;
      cur = cur.parent ? byName.get(cur.parent) : undefined;
    }
    return list;
  };

  for (const bone of geo.bones) {
    if (!bone.cubes?.length) continue;
    const tr = chain(bone);
    for (const cube of bone.cubes) {
      const g = cube.inflate ?? 0;
      const o: Vec3 = [cube.origin[0] - g, cube.origin[1] - g, cube.origin[2] - g];
      const e: Vec3 = [cube.origin[0] + cube.size[0] + g, cube.origin[1] + cube.size[1] + g, cube.origin[2] + cube.size[2] + g];
      const [w, h, d] = cube.size;
      const mirror = cube.mirror ?? bone.mirror ?? false;
      const [x0, y0, z0] = o, [x1, y1, z1] = e;
      const cubeRot = cube.rotation && !isIdentity(cube.rotation) ? { pivot: cube.pivot ?? bone.pivot ?? [0, 0, 0] as Vec3, m: euler(cube.rotation) } : null;

      /** Область развёртки грани → 4 UV по часовой от левого верхнего */
      const region = (f: FaceName): [number, number][] => {
        let ru: number, rv: number, rw: number, rh: number;
        if (cube.uv && !Array.isArray(cube.uv)) {
          const fu = (cube.uv as Record<string, { uv: [number, number]; uv_size?: [number, number] }>)[f];
          if (!fu) return [];
          ru = fu.uv[0]; rv = fu.uv[1]; rw = fu.uv_size?.[0] ?? 0; rh = fu.uv_size?.[1] ?? 0;
        } else {
          const [u, v] = (cube.uv as [number, number]) ?? [0, 0];
          // mirror: восток и запад меняются местами, каждая развёртка зеркалится по горизонтали
          const east = mirror ? 'west' : 'east', west = mirror ? 'east' : 'west';
          const R = { north: [u + d, v + d, w, h], south: [u + d + w + d, v + d, w, h], [east]: [u, v + d, d, h], [west]: [u + d + w, v + d, d, h], up: [u + d, v, w, d], down: [u + d + w, v, w, d] } as Record<string, number[]>;
          [ru, rv, rw, rh] = R[f];
        }
        const a = ru / TW, c = (ru + rw) / TW, t = rv / TH, b = (rv + rh) / TH;
        const flip = mirror;
        const [l, r] = flip ? [c, a] : [a, c];
        return [[l, t], [l, b], [r, b], [r, t]];
      };

      const faces: Record<FaceName, [Vec3, Vec3, Vec3, Vec3]> = {
        north: [[x1, y1, z0], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0]],
        south: [[x0, y1, z1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1]],
        east: [[x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0]],
        west: [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]],
        up: [[x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [x0, y1, z1]],
        down: [[x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y0, z0]],
      };
      for (const f of Object.keys(faces) as FaceName[]) {
        const uv = region(f);
        if (!uv.length) continue;
        const pts = faces[f].map((p) => {
          let v: Vec3 = p;
          if (cubeRot) { const q = apply(cubeRot.m, [v[0] - cubeRot.pivot[0], v[1] - cubeRot.pivot[1], v[2] - cubeRot.pivot[2]]); v = [q[0] + cubeRot.pivot[0], q[1] + cubeRot.pivot[1], q[2] + cubeRot.pivot[2]]; }
          for (const t of tr) { const q = apply(t.m, [v[0] - t.pivot[0], v[1] - t.pivot[1], v[2] - t.pivot[2]]); v = [q[0] + t.pivot[0], q[1] + t.pivot[1], q[2] + t.pivot[2]]; }
          return [-v[0], v[1], -v[2]] as Vec3; // лицом к зрителю (+z), как у остальных моделей
        }) as [Vec3, Vec3, Vec3, Vec3];
        // нормаль для освещения
        const a = pts[0], b = pts[1], c = pts[2];
        const ex: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], fx: Vec3 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
        const n: Vec3 = [ex[1] * fx[2] - ex[2] * fx[1], ex[2] * fx[0] - ex[0] * fx[2], ex[0] * fx[1] - ex[1] * fx[0]];
        const len = Math.hypot(...n) || 1;
        out.push({ p: pts, uv, tex, shade: shadeOf([n[0] / len, n[1] / len, n[2] / len]) });
      }
    }
  }
  if (!out.length) return out;
  // центрируем по габаритам и переводим в блоки (16 px)
  let mn: Vec3 = [Infinity, Infinity, Infinity], mx: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const q of out) for (const p of q.p) for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], p[i]); mx[i] = Math.max(mx[i], p[i]); }
  const c: Vec3 = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
  for (const q of out) q.p = q.p.map((p) => [(p[0] - c[0]) / 16, (p[1] - c[1]) / 16, (p[2] - c[2]) / 16] as Vec3) as Quad['p'];
  return out;
}
