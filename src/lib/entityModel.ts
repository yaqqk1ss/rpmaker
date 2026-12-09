import { get as idbGet, set as idbSet } from 'idb-keyval';
import { Quad, shadeOf, Vec3 } from './blockModel';

/**
 * Модели сущностей (мобы, сундуки…). В client.jar их нет — в Java они зашиты в код игры. Берём
 * публичные образцы геометрии Mojang (bedrock-samples, resource_pack/models/entity): там те же
 * коробки и те же развёртки текстур, что у Java-мобов. Файл подгружается один раз и кэшируется.
 */
const CDN = 'https://cdn.jsdelivr.net/gh/Mojang/bedrock-samples@main/resource_pack/models/entity/';

/** Файлы геометрий в образцах Mojang (имя без .geo.json). У мобов несколько версий раскладки: v1.0, v2, cold, baby… */
const FILES = (
  'allay armadillo axolotl baby_armadillo baby_axolotl baby_camel baby_chicken baby_cow baby_dolphin baby_donkey_mule baby_fox baby_goat baby_hoglin baby_horse baby_llama baby_panda baby_piglin baby_polar_bear baby_rabbit baby_sheep baby_squid baby_strider baby_turtle baby_villager baby_wolf baby_zombie baby_zombie_villager bat bat_v2 bee blaze breeze camel camel_husk cat chicken chicken.cold cod copper_golem copper_golem_running copper_golem_sitting copper_golem_star cow cow.cold cow.v2 cow.warm cow_v1.0 creaking creeper creeper.v1.0 drowned drowned_v1.0 ender_crystal ender_dragon enderman enderman_v1.0 evoker evoker_v1.0 fox frog frostbite ghast glow_squid goat guardian guardian.v1.0 happy_ghast hoglin horse_v1 horse_v2 horse_v3 husk husk.v1.0 iron_golem llama magma_cube magma_cube_v2 mooshroom mooshroom.v2 mooshroom_v1.0 nautilus ocelot ocelot_v1.0 panda parrot phantom pig pig.v3 pig_v1.0 piglin pillager polar_bear pufferfish pufferfish_v1.0 rabbit rabbit.v2 rabbit_v1.0 ravager salmon sheep sheep_v1.0 shulker shulker_v1.0 skeleton slime snifflet snow_golem snow_golem.v1.0 spider spider_v1.0 squid stray stray_v1.0 strider sulfur_cube sulfur_cube_small tadpole tropical_fish turtle vex vex.v1.0 villager villager_v1.0 villager_v2 vindicator vindicator_v1.0 warden witch witch_v1.0 wither_boss wither_skeleton wither_skeleton.v1.0 wolf zombie zombie.v1.0 zombie_nautilus_coral zombie_pigman zombie_pigman_baby zombie_pigman_baby.v1.0 zombie_villager zombie_villager.v1.0 zombie_villager_v2'
).split(' ');

/** Java-имя → семейство геометрии, когда они не совпадают */
const ALIAS: Record<string, string> = {
  dragon: 'ender_dragon', enderdragon: 'ender_dragon', wither: 'wither_boss', zombified_piglin: 'piglin',
  polarbear: 'polar_bear', polarbear_baby: 'polar_bear', magmacube: 'magma_cube', snowman: 'snow_golem', irongolem: 'iron_golem', horse: 'horse',
  donkey: 'horse', mule: 'horse', skeleton_horse: 'horse', zombie_horse: 'horse', piglin_brute: 'piglin', cave_spider: 'spider',
  mushroom_cow: 'mooshroom', elder_guardian: 'guardian', end_crystal: 'ender_crystal', fish: 'pufferfish', tropical_a: 'tropical_fish', tropical_b: 'tropical_fish',
  illusioner: 'evoker', bear: 'polar_bear',
};
/** У детёныша этих мобов в игре та же модель, что у другого */
const BABY_OF: Record<string, string> = { mooshroom: 'cow', drowned: 'zombie', husk: 'zombie' };
const NOT_MOBS = /^(equipment|player|bed|banner|conduit|signs|shield|decorated_pot|enchantment|chest|end_crystal_beam|zombie_nautilus|happy_ghast_(body|ropes))$/;

/** Семейство модели (pig, cow, witch…) для текстуры entity/…, либо null, если модели нет */
export function entityFamily(path: string): string | null {
  if (!path.startsWith('entity/')) return null;
  const parts = path.replace(/^entity\//, '').replace(/\.png$/, '').split('/');
  if (/^entity\/(zombie_)?villager\/(baby|type|profession|profession_level)\//.test(path)) return null; // слои одежды, не модели
  if (NOT_MOBS.test(parts[0]) || NOT_MOBS.test(parts[parts.length - 1])) return null;
  const tokens = parts[parts.length - 1].split('_').filter((t) => t !== 'baby');
  const cands: string[] = [];
  for (let n = tokens.length; n >= 1; n--) cands.push(tokens.slice(0, n).join('_'));   // mooshroom_brown → mooshroom
  for (let i = 1; i < tokens.length; i++) cands.push(tokens.slice(i).join('_'));          // temperate_pig → pig
  cands.push(parts[0]);
  const has = (n: string) => FILES.some((f) => familyOf(f) === n);
  for (const c of cands) {
    const n = ALIAS[c] ?? c;
    if (has(n)) return n;
  }
  return null;
}

/** pig.v3, cow.cold, pig_v1.0, zombie_pigman_baby.v1.0 → pig / cow / zombie_pigman */
function familyOf(file: string): string {
  return file.replace(/^baby_/, '').replace(/(\.[a-z0-9.]+|_v\d[\w.]*)$/, '').replace(/_baby$/, '');
}
export const isBabyTexture = (path: string) => /(^|[_/])baby($|[_.])/.test(path.replace(/\.png$/, ''));
const isBabyFile = (f: string) => f.startsWith('baby_') || /baby/.test(f);
/** Какую из нескольких геометрий в файле брать (у иглобрюха три формы) */
const PICK: Record<string, string> = { pufferfish: 'large', 'pufferfish_v1.0': 'large' };

/**
 * Геометрия для текстуры. У мобов в образцах по несколько версий раскладки (cow 64×32 и cow.v2 64×64,
 * cold/warm варианты, детёныши) — выбираем ту, чей размер развёртки совпадает с размером картинки.
 */
export async function resolveGeo(path: string, imgW: number, imgH: number): Promise<Geo | null> {
  const fam = entityFamily(path);
  if (!fam) return null;
  const baby = isBabyTexture(path);
  const all = FILES.filter((f) => familyOf(f) === fam);
  const babies = FILES.filter((f) => familyOf(f) === (BABY_OF[fam] ?? fam)).filter(isBabyFile);
  const files = baby && babies.length ? babies : all.filter((f) => !isBabyFile(f));
  const lower = path.toLowerCase();
  const geos = await Promise.all(files.map((f) => loadGeo(f, PICK[f])));
  let best: Geo | null = null, bestScore = -Infinity, bestFit = 0;
  files.forEach((f, i) => {
    const geo = geos[i];
    if (!geo) return;
    let fit = 0;   // насколько развёртка геометрии подходит к размеру картинки
    if (geo.texW && geo.texH) {
      if (geo.texW === imgW && geo.texH === imgH) fit = 10;
      else if (geo.texW === imgW) fit = 6;                    // холст дорисован вниз (свинья 64×64 при раскладке 64×32)
      else if (Math.abs(geo.texW / geo.texH - imgW / imgH) < 0.01) fit = 3; // HD-версия той же раскладки
    } else fit = 5; // размер берётся из самой картинки
    let score = fit;
    if (geo.texW && geo.texH && fit >= 3) {
      const v = /[._]v(\d+)$/.exec(f);
      if (v) score += Number(v[1]) * 0.1;
    }
    // pig.v3 — раскладка холодной/тёплой свиньи; обычная остаётся классической
    if (f === 'pig.v3') score += /cold|warm/.test(lower) ? 4 : -6;
    for (const tag of ['cold', 'warm']) {
      const inFile = f.includes('.' + tag), inPath = lower.includes(tag);
      if (inFile && inPath) score += 4; else if (inFile) score -= 4;
    }
    if (score > bestScore) { best = geo; bestScore = score; bestFit = fit; }
  });
  // раскладка в Java другая (лиса 48×32, детёныш овцы…) — лучше показать плоско, чем собрать кашу
  if (bestFit < 3) return null;
  // раскладка детёныша в Java своя: без собственной геометрии взрослая не подходит
  if (baby && !babies.length) return null;
  return best;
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

function parseGeo(json: Record<string, unknown>, pick?: string): Geo | null {
  // 1.12+: { "minecraft:geometry": [ { description: {...}, bones } ] }
  const list = json['minecraft:geometry'] as { description?: { texture_width?: number; texture_height?: number }; bones?: Bone[] }[] | undefined;
  if (Array.isArray(list) && list.length) {
    const g = (pick && list.find((x) => (x as { description?: { identifier?: string } }).description?.identifier?.includes(pick))) || list[0];
    return { texW: g.description?.texture_width, texH: g.description?.texture_height, bones: g.bones ?? [] };
  }
  // 1.8: { "geometry.pig.v1.8": { texturewidth, textureheight, bones } } — первая геометрия в файле
  for (const [k, v] of Object.entries(json)) {
    if (!k.startsWith('geometry.')) continue;
    if (pick && !k.includes(pick) && Object.keys(json).some((x) => x.includes(pick))) continue;
    const g = v as { texturewidth?: number; textureheight?: number; bones?: Bone[] };
    if (!g.bones) continue;
    let bones = g.bones;
    // «геометрия.дочерняя:геометрия.родительская» — кости родителя, часть из них переопределена (ведьма ← житель)
    const parentKey = k.includes(':') ? k.slice(k.indexOf(':') + 1) : null;
    const parent = parentKey ? (json[parentKey] as { bones?: Bone[]; texturewidth?: number; textureheight?: number } | undefined) : undefined;
    if (parent?.bones) bones = mergeBones(parent.bones, bones);
    // родитель в другом файле: geometry.villager.v1.8 → villager.geo.json
    const inheritFile = parentKey && !parent ? parentKey.split('.')[1] : undefined;
    return { texW: g.texturewidth ?? parent?.texturewidth, texH: g.textureheight ?? parent?.textureheight, bones, inheritFile };
  }
  return null;
}

/** Кости потомка заменяют кости родителя с тем же именем; у носа ведьмы бородавка добавляется к носу жителя, а не заменяет его */
function mergeBones(parent: Bone[], own: Bone[]): Bone[] {
  const ownBy = new Map(own.map((b) => [b.name, b]));
  const merged = parent.map((b) => {
    const o = ownBy.get(b.name);
    if (!o) return b;
    return b.name === 'nose' ? { ...b, cubes: [...(b.cubes ?? []), ...(o.cubes ?? [])] } : o;
  });
  return [...merged, ...own.filter((b) => !parent.some((p) => p.name === b.name))];
}

const LAY_BODY = new Set(['cat', 'ocelot', 'ocelot_v1.0', 'wolf', 'polar_bear']);

/** В образцах часть поз живёт в анимациях, а не в геометрии: возвращаем то, что в Java зашито в модель */
function patch(name: string, geo: Geo): Geo {
  for (const b of geo.bones) {
    // скрещённые руки жителей/ведьмы/разбойников
    if (b.name === 'arms' && !b.rotation && !b.bind_pose_rotation && (b.cubes?.length ?? 0) === 3) b.bind_pose_rotation = [-43, 0, 0];
  }
  // четвероногие: в образцах туловище стоит «столбом», а ложится оно анимацией (в Java — позой модели)
  if (LAY_BODY.has(name)) {
    for (const b of geo.bones) {
      if ((b.name === 'body' || (name === 'wolf' && b.name === 'upperBody')) && !b.rotation && !b.bind_pose_rotation) b.bind_pose_rotation = [90, 0, 0];
    }
  }
  if (name === 'wolf') {
    const tail = geo.bones.find((b) => b.name === 'tail');
    if (tail && !tail.bind_pose_rotation) tail.bind_pose_rotation = [-40, 0, 0];
  }
  if (name === 'pig.v3') {
    const body = geo.bones.find((b) => b.name === 'body');
    if (body) {
      body.pivot = [0, 10, -1]; body.bind_pose_rotation = [90, 0, 0];
      // второй слой тела (мех холодной свиньи) лежит поверх первого
      const fur = body.cubes?.find((c) => Array.isArray(c.uv) && c.uv[0] === 28 && c.uv[1] === 32);
      if (fur && !fur.inflate) fur.inflate = 0.5;
    }
  }
  return geo;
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
export function loadGeo(name: string, pick?: string): Promise<Geo | null> {
  const memKey = name + (pick ? '#' + pick : '');
  if (!mem.has(memKey)) {
    const p = (async () => {
      const key = `rpm.geo.${name}`;
      const stored = await idbGet<Record<string, unknown>>(key).catch(() => undefined);
      let geo: Geo | null = null;
      if (stored) geo = parseGeo(stored, pick);
      else {
        try {
          const r = await fetch(`${CDN}${name}.geo.json`);
          if (!r.ok) return null;
          const json = await r.json();
          idbSet(key, json).catch(() => {});
          geo = parseGeo(json, pick);
        } catch { return null; }
      }
      if (geo?.inheritFile && geo.inheritFile !== name) {
        const parent = await loadGeo(geo.inheritFile);
        if (parent) {
          geo = { ...geo, bones: mergeBones(parent.bones, geo.bones) };
        }
      }
      return geo ? patch(name, geo) : geo;
    })();
    mem.set(memKey, p);
    p.then((g) => { if (!g) mem.delete(memKey); });
  }
  return mem.get(memKey)!;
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
  // развёртка в пикселях геометрии; если холст дорисован вниз (64×64 вместо 64×32), высота пересчитывается
  const TW = geo.texW ?? imgW, TH = geo.texW ? (imgH * geo.texW) / imgW : geo.texH ?? imgH;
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
