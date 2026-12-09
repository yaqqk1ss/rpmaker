import { create } from 'zustand';
import { vanilla, VanillaProgress } from './platform';
import { cmpVersion, fromLegacyPath, rememberFormat } from './versions';

/* ============================================================
   Работа с пикселями
   ============================================================ */
export interface Pixels { w: number; h: number; data: Uint8ClampedArray }

export function blank(w: number, h: number): Pixels {
  return { w, h, data: new Uint8ClampedArray(w * h * 4) };
}

export function clonePixels(p: Pixels): Pixels {
  return { w: p.w, h: p.h, data: new Uint8ClampedArray(p.data) };
}

export function loadPixels(src: string): Promise<Pixels> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height);
      resolve({ w: c.width, h: c.height, data: d.data });
    };
    img.onerror = reject;
    img.src = src;
  });
}

/** Хэш именно пикселей (не PNG-кодировки): одинаковая картинка — одинаковый хэш */
export function pixelHash(p: Pixels): string {
  let h = 0x811c9dc5 ^ p.w ^ (p.h << 16);
  for (let i = 0; i < p.data.length; i++) { h ^= p.data[i]; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16);
}
export async function hashDataURL(url: string): Promise<string> {
  return pixelHash(await loadPixels(url));
}

export function pixelsToDataURL(p: Pixels): string {
  const c = document.createElement('canvas');
  c.width = p.w; c.height = p.h;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.w, p.h), 0, 0);
  return c.toDataURL('image/png');
}

/** Масштабирование до size×size (nearest neighbour) — для pack.png */
export function scaleDataURL(src: string, size: number): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = size; c.height = size;
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      ctx.drawImage(img, 0, 0, s, s, 0, 0, size, size);
      resolve(c.toDataURL('image/png'));
    };
    img.src = src;
  });
}

export function hexToRgba(hex: string, a = 255): [number, number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
}
export function rgbaToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

/* ============================================================
   Демо-набор: оригинальные процедурные текстуры. Используется,
   пока пользователь не положил ванильные файлы в папку vanilla/.
   Пути совпадают с ванильными — экспорт заменит их в игре.
   ============================================================ */
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Painter = (set: (x: number, y: number, hex: string, a?: number) => void, r: () => number, get: (x: number, y: number) => number) => void;

function make(seed: number, paint: Painter, outline?: string): Pixels {
  const p = blank(16, 16);
  const r = rng(seed);
  const set = (x: number, y: number, hex: string, a = 255) => {
    if (x < 0 || y < 0 || x > 15 || y > 15) return;
    const [R, G, B] = hexToRgba(hex);
    const i = (y * 16 + x) * 4;
    p.data[i] = R; p.data[i + 1] = G; p.data[i + 2] = B; p.data[i + 3] = a;
  };
  const get = (x: number, y: number) => (x < 0 || y < 0 || x > 15 || y > 15 ? 0 : p.data[(y * 16 + x) * 4 + 3]);
  paint(set, r, get);
  if (outline) {
    const mask: [number, number][] = [];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++)
      if (!get(x, y) && (get(x + 1, y) || get(x - 1, y) || get(x, y + 1) || get(x, y - 1))) mask.push([x, y]);
    mask.forEach(([x, y]) => set(x, y, outline));
  }
  return p;
}

const pick = (r: () => number, arr: string[]) => arr[Math.floor(r() * arr.length)];

const noise = (cols: string[]): Painter => (set, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) set(x, y, pick(r, cols));
};

const DEMO: Record<string, () => Pixels> = {
  'block/stone.png': () => make(11, noise(['#7d7d7d', '#858585', '#747474', '#8f8f8f', '#6b6b6b', '#7d7d7d'])),
  'block/dirt.png': () => make(12, noise(['#8b5e3c', '#7a5133', '#966a45', '#6c4529', '#8b5e3c', '#a27352'])),
  'block/sand.png': () => make(13, noise(['#dccf9c', '#e3d7a8', '#d2c48f', '#e8dfb4', '#cfbf86'])),
  'block/moss_block.png': () => make(14, noise(['#5a7a2f', '#4f6d29', '#668a35', '#45611f', '#709538'])),
  'block/obsidian.png': () => make(15, (set, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++)
      set(x, y, r() < 0.1 ? pick(r, ['#3b2a5c', '#4a3672']) : pick(r, ['#14101f', '#1b1529', '#100c18', '#221a33']));
  }),
  'block/oak_planks.png': () => make(16, (set, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const seam = y % 4 === 3;
      const cut = (y >> 2) % 2 === 0 ? x === 7 : x === 13;
      set(x, y, seam || (cut && y % 4 !== 3) ? '#6e5530' : pick(r, ['#a5834f', '#9c7b49', '#b08c56', '#987546']));
    }
  }),
  'block/bricks.png': () => make(17, (set, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const row = y >> 2, mortarY = y % 4 === 3;
      const off = row % 2 ? 4 : 0;
      const mortarX = (x + off) % 8 === 7;
      set(x, y, mortarY || mortarX ? pick(r, ['#9c9c94', '#8d8d86']) : pick(r, ['#94493a', '#a0513f', '#87402f', '#a85a48']));
    }
  }),
  'block/diamond_ore.png': () => make(18, (set, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) set(x, y, pick(r, ['#7d7d7d', '#858585', '#747474', '#8f8f8f']));
    [[3, 3], [10, 4], [5, 10], [11, 11], [7, 7]].forEach(([cx, cy]) => {
      set(cx, cy, '#e3fffb'); set(cx + 1, cy, '#4be3d6'); set(cx, cy + 1, '#2bb5ad'); set(cx + 1, cy + 1, '#1d8a84');
    });
  }),
  'block/glass.png': () => make(19, (set) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (x === 0 || y === 0 || x === 15 || y === 15) set(x, y, '#d7eef2');
      else if ((x === y + 2 || x === y + 3) && x < 8) set(x, y, '#ffffff', 200);
    }
  }),
  'item/diamond.png': () => make(21, (set) => {
    for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) {
      const d = Math.abs(x - 7.5) + Math.abs(y - 7.5);
      if (d > 6) continue;
      set(x, y, x < 8 && y < 8 ? '#b8fff6' : x >= 8 && y >= 8 ? '#1aa39a' : '#4be3d6');
    }
    set(5, 6, '#ffffff'); set(6, 5, '#ffffff');
  }, '#0d3b38'),
  'item/apple.png': () => make(22, (set) => {
    for (let y = 4; y < 15; y++) for (let x = 2; x < 14; x++) {
      const d = Math.hypot(x - 7.5, (y - 9.2) * 1.08);
      if (d > 5.4) continue;
      set(x, y, d < 2 && x < 8 ? '#ff7a6b' : x > 9 && y > 10 ? '#a3121b' : '#de2a2a');
    }
    set(5, 7, '#ffd0c8'); set(5, 8, '#ff9d90');
    set(8, 2, '#5b3a1e'); set(8, 3, '#5b3a1e'); set(9, 2, '#4caf3e'); set(10, 1, '#4caf3e'); set(10, 2, '#2f7d28');
  }, '#3a0a0c'),
  'item/iron_sword.png': () => make(23, (set) => {
    for (let k = 0; k < 9; k++) { set(5 + k, 10 - k, '#f2f2f2'); set(6 + k, 10 - k, '#b9b9c2'); }
    [[2, 8], [3, 9], [4, 10], [5, 11], [6, 12]].forEach(([x, y]) => set(x, y, '#e0b23a'));
    set(3, 12, '#7a5230'); set(2, 13, '#5e3d22'); set(1, 14, '#e0b23a');
  }, '#1c1c22'),
};

export const DEMO_PATHS = Object.keys(DEMO);
const demoCache = new Map<string, string>();
function readDemo(path: string): string | null {
  if (!DEMO[path]) return null;
  if (!demoCache.has(path)) demoCache.set(path, pixelsToDataURL(DEMO[path]()));
  return demoCache.get(path)!;
}

/* ============================================================
   Каталог базовых текстур для версии.
   В exe текстуры версии скачиваются с серверов Mojang при первом обращении.
   ============================================================ */
export interface BaseCatalog {
  kind: 'vanilla' | 'demo';
  /** Какая версия реально использована (может отличаться от запрошенной) */
  version: string;
  requested: string;
  paths: string[];
  error?: string;
}

/** Прогресс скачивания по версиям — для полосок загрузки в интерфейсе */
export const useVanillaProgress = create<{ byId: Record<string, VanillaProgress> }>(() => ({ byId: {} }));
vanilla.onProgress((p) => useVanillaProgress.setState((s) => ({ byId: { ...s.byId, [p.id]: p } })));

const catalogCache = new Map<string, Promise<BaseCatalog>>();

export function getCatalog(requested: string): Promise<BaseCatalog> {
  if (!catalogCache.has(requested)) {
    const p = buildCatalog(requested);
    catalogCache.set(requested, p);
    // при ошибке не кэшируем — следующий заход попробует скачать снова
    p.then((c) => { if (c.error) catalogCache.delete(requested); });
  }
  return catalogCache.get(requested)!;
}

async function listFor(version: string) {
  const raw = await vanilla.list(version);
  return Array.from(new Set(raw.map(fromLegacyPath))).sort();
}

async function buildCatalog(requested: string): Promise<BaseCatalog> {
  let error: string | undefined;
  const r = await vanilla.ensure(requested);
  if (r.ok) {
    rememberFormat(requested, r.format);
    return { kind: 'vanilla', version: requested, requested, paths: await listFor(requested) };
  }
  error = r.error ?? 'download';
  // нет интернета — берём ближайшую уже скачанную версию
  const sources = await vanilla.versions();
  if (sources.length) {
    const chosen = [...sources].sort((a, b) => Math.abs(cmpVersion(a.id, requested)) - Math.abs(cmpVersion(b.id, requested)))[0];
    return { kind: 'vanilla', version: chosen.id, requested, paths: await listFor(chosen.id), error };
  }
  return { kind: 'demo', version: requested, requested, paths: DEMO_PATHS, error };
}

const readCache = new Map<string, Promise<string | null>>();

export function readBase(cat: BaseCatalog, path: string): Promise<string | null> {
  const key = `${cat.kind}:${cat.version}:${path}`;
  if (!readCache.has(key)) {
    readCache.set(key, (async () => {
      if (cat.kind === 'demo') return readDemo(path);
      return (await vanilla.read(cat.version, path))
        ?? (await vanilla.read(cat.version, path.replace(/^block\//, 'blocks/').replace(/^item\//, 'items/')));
    })());
  }
  return readCache.get(key)!;
}

/** Демо-текстура по пути — для анимаций на главной */
export function demoTexture(path: string): string | null { return readDemo(path); }

/* ============================================================
   Поиск текстур: кроме английских имён файлов понимает русские/украинские слова
   («небо», «факел», «меч», «хмара»…) — раньше по ним не находилось ничего.
   Ключ — начало слова (стем), значение — какие куски пути искать.
   ============================================================ */
const SEARCH_ALIASES: [string[], string[]][] = [
  [['sky', 'небо', 'неба', 'небес', 'weather', 'погод', 'celestial'], ['environment/']],
  [['sun', 'солнц', 'сонц', 'сонечк'], ['environment/sun', 'celestial/sun']],
  [['moon', 'лун', 'місяц', 'мiсяц'], ['moon']],
  [['cloud', 'облак', 'хмар'], ['clouds']],
  [['star', 'звезд', 'звёзд', 'зір', 'зор'], ['end_sky', 'environment/']],
  [['rain', 'дожд', 'дощ'], ['rain']],
  [['snow', 'снег', 'сніг', 'снiг'], ['snow']],
  [['torch', 'факел', 'смолоскип'], ['torch']],
  [['sword', 'меч'], ['sword']],
  [['mace', 'булав'], ['mace']],
  [['anvil', 'наковальн', 'ковадл'], ['anvil']],
  [['pickaxe', 'кирк'], ['pickaxe']],
  [['axe', 'топор', 'сокир'], ['_axe']],
  [['shovel', 'лопат'], ['shovel']],
  [['hoe', 'мотыг', 'мотик'], ['_hoe']],
  [['diamond', 'алмаз', 'діамант', 'алмаз'], ['diamond']],
  [['iron', 'желез', 'залiз', 'заліз'], ['iron']],
  [['gold', 'золот'], ['gold']],
  [['stone', 'камен', 'камін', 'камiн'], ['stone']],
  [['dirt', 'земл', 'ґрунт', 'грунт'], ['dirt']],
  [['oak', 'дуб', 'дерев'], ['oak', 'planks']],
  [['grass', 'трав'], ['grass']],
  [['sand', 'песок', 'пісок', 'пiсок'], ['sand']],
  [['coal', 'угол', 'вугiл', 'вугіл'], ['coal']],
  [['emerald', 'изумруд', 'смарагд'], ['emerald']],
  [['armor', 'armour', 'брон'], ['armor', 'equipment/humanoid', '_layer_']],
  [['helmet', 'шлем', 'шолом'], ['helmet', 'layer_1']],
  [['chestplate', 'нагрудник', 'кираса'], ['chestplate', 'layer_1']],
  [['leggings', 'поножи', 'штаны', 'штани'], ['leggings', 'layer_2']],
  [['boots', 'ботин', 'черевик', 'сапог'], ['boots', 'layer_1']],
  [['bow', 'лук'], ['bow']],
  [['arrow', 'стрел', 'стріл'], ['arrow']],
  [['apple', 'яблок', 'яблук'], ['apple']],
  [['bread', 'хлеб', 'хліб'], ['bread']],
  [['chest', 'сундук', 'скрин'], ['chest']],
  [['door', 'двер'], ['door']],
  [['glass', 'стекл', 'скло'], ['glass']],
  [['water', 'вода', 'воду'], ['water']],
  [['lava', 'лав'], ['lava']],
  [['fire', 'огон', 'огн', 'вогон', 'вогн'], ['fire']],
  [['furnace', 'печь', 'печк', 'піч'], ['furnace']],
  [['crafting', 'верстак'], ['crafting_table']],
  [['bed', 'кроват', 'ліжк'], ['bed']],
  [['book', 'книг'], ['book']],
  [['potion', 'зель', 'зілл', 'зелл'], ['potion']],
  [['wheat', 'пшениц'], ['wheat']],
  [['carrot', 'морков', 'морква'], ['carrot']],
  [['potato', 'картоф', 'картопл'], ['potato']],
  [['pumpkin', 'тыкв', 'гарбуз'], ['pumpkin']],
  [['melon', 'арбуз', 'кавун'], ['melon']],
  [['bone', 'кост', 'кіст'], ['bone']],
  [['feather', 'перо', 'пір'], ['feather']],
  [['redstone', 'редстоун'], ['redstone']],
  [['obsidian', 'обсидиан'], ['obsidian']],
  [['brick', 'кирпич', 'цегл'], ['brick']],
  [['wool', 'шерст', 'вовн'], ['wool']],
  [['leaves', 'лист'], ['leaves']],
  [['totem', 'тотем'], ['totem']],
  [['elytra', 'элитр', 'елітр'], ['elytra']],
  [['trident', 'трезуб', 'тризуб'], ['trident']],
  [['shield', 'щит'], ['shield']],
  [['fishing', 'удочк', 'вудк'], ['fishing_rod']],
  [['ender', 'эндер', 'ендер'], ['ender', 'end_']],
  [['nether', 'незер', 'нижн'], ['nether']],
  [['skin', 'скин', 'скін'], ['entity/player']],
];

/** Подходит ли текстура под поисковую строку (английское имя файла или русское/украинское слово) */
export function matchesQuery(path: string, raw: string): boolean {
  const q = raw.trim().toLowerCase();
  if (!q) return true;
  const p = path.toLowerCase();
  if (p.includes(q.replace(/\s+/g, '_'))) return true;
  // каждое слово запроса должно найтись: либо напрямую в пути, либо через словарь
  return q.split(/\s+/).every((tok) => {
    if (p.includes(tok)) return true;
    for (const [stems, frags] of SEARCH_ALIASES) {
      if (stems.some((st) => tok.startsWith(st) || (tok.length >= 3 && st.startsWith(tok) && /[^\x00-\x7f]/.test(tok)))) {
        if (frags.some((f) => p.includes(f))) return true;
      }
    }
    return false;
  });
}

export function categoryOf(path: string): string { return path.split('/')[0]; }

/* ============================================================
   Не все текстуры block/ — это полный куб (дверь, люк, наковальня…).
   Показывать их как куб в превью неправильно: это вводит в заблуждение.
   Список по ключевым словам в имени файла — так проще поддерживать,
   чем перечислять все id блоков по отдельности.
   ============================================================ */
const NOT_CUBE = [
  'door', 'trapdoor', 'anvil', 'stairs', 'slab', 'fence', 'wall', 'bed', 'carpet',
  'pressure_plate', 'button', 'lever', 'ladder', 'vine', 'candle', 'cake', 'flower_pot',
  'banner', 'sign', 'torch', 'lantern', 'chain', 'rod', 'scaffolding', 'tripwire',
  'cauldron', 'bell', 'lectern', 'grindstone', 'stonecutter', 'campfire', 'composter',
  'beehive', 'bee_nest', 'cocoa', 'turtle_egg', 'sweet_berry_bush', 'sea_pickle',
  'conduit', 'end_rod', 'rail', 'repeater', 'comparator', 'dragon_egg', 'dripleaf',
  'chorus_plant', 'chorus_flower', 'kelp', 'seagrass', 'coral', 'chest', 'skull', 'head',
  'shulker', 'flower', 'sapling', 'mushroom_stem', 'brown_mushroom', 'red_mushroom',
  'nether_wart', 'wheat', 'potatoes', 'carrots', 'beetroots', 'crop', 'bars',
  'glass_pane', 'amethyst_bud', 'amethyst_cluster', 'pointed_dripstone', 'web', 'hopper',
  'lily_pad', 'enchanting_table', 'loom', 'beacon', 'daylight_detector', 'brewing_stand',
];
const notCubeRe = new RegExp(`(?:^|_)(?:${NOT_CUBE.join('|')})(?:_|$)`);

/** Выглядит ли эта текстура block/ как полный куб в игре (а не дверь, люк, наковальня и т. п.) */
export function isCubeShaped(path: string): boolean {
  if (categoryOf(path) !== 'block') return false;
  const file = path.split('/').pop()!.replace(/\.png$/, '');
  return !notCubeRe.test(file);
}

export function prettyName(path: string): string {
  const file = path.split('/').pop()!.replace(/\.png$/, '');
  return file.replace(/_/g, ' ');
}
