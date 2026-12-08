import oggWasmUrl from 'wasm-media-encoders/wasm/ogg.wasm?url';
import { bridge } from './platform';

/** Декодирует аудиофайл (любой формат, который понимает браузер) в PCM-буфер */
export async function decodeAudio(bytes: ArrayBuffer): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, 1, 44100);
  return ctx.decodeAudioData(bytes.slice(0));
}

// WASM грузится и компилируется только тогда, когда реально нужен — не при каждом открытии
// приложения. Файл лежит рядом со сборкой и запрашивается с того же origin (fetch 'self'),
// поэтому для компиляции WASM хватает 'wasm-unsafe-eval' в CSP — без общего 'unsafe-eval'.
let oggModule: Promise<WebAssembly.Module> | null = null;
function loadOggModule(): Promise<WebAssembly.Module> {
  if (!oggModule) oggModule = fetch(oggWasmUrl).then((r) => r.arrayBuffer()).then((b) => WebAssembly.compile(b));
  return oggModule;
}

/** Кодирует PCM-буфер в Ogg Vorbis — единственный формат звуков, который понимает Minecraft */
export async function encodeOgg(buffer: AudioBuffer, vbrQuality = 3): Promise<Blob> {
  const { createEncoder } = await import('wasm-media-encoders');
  const encoder = await createEncoder('audio/ogg', await loadOggModule());
  const channels = buffer.numberOfChannels === 2 ? 2 : 1;
  encoder.configure({ channels, sampleRate: buffer.sampleRate, vbrQuality });

  const data = Array.from({ length: channels }, (_, ch) => buffer.getChannelData(ch));
  const chunks: BlobPart[] = [];
  const CHUNK = 4096;
  for (let i = 0; i < buffer.length; i += CHUNK) {
    const out = encoder.encode(data.map((c) => c.subarray(i, i + CHUNK)));
    if (out.length) chunks.push(new Uint8Array(out));
  }
  const last = encoder.finalize();
  if (last.length) chunks.push(new Uint8Array(last));
  return new Blob(chunks, { type: 'audio/ogg' });
}

export function bufferDuration(buf: AudioBuffer): number { return buf.length / buf.sampleRate; }

/** Обрезка буфера до диапазона [startSec, endSec] */
export function trimBuffer(buf: AudioBuffer, startSec: number, endSec: number): AudioBuffer {
  const start = Math.max(0, Math.min(buf.length, Math.floor(startSec * buf.sampleRate)));
  const end = Math.max(start + 1, Math.min(buf.length, Math.floor(endSec * buf.sampleRate)));
  const out = new AudioBuffer({ numberOfChannels: buf.numberOfChannels, length: end - start, sampleRate: buf.sampleRate });
  for (let ch = 0; ch < buf.numberOfChannels; ch++) out.copyToChannel(buf.getChannelData(ch).slice(start, end), ch);
  return out;
}

/** Громкость и плавное появление/затухание по краям — простые эффекты для звука */
export function applyEffects(buf: AudioBuffer, opts: { gain?: number; fadeIn?: number; fadeOut?: number }): AudioBuffer {
  const { gain = 1, fadeIn = 0, fadeOut = 0 } = opts;
  const out = new AudioBuffer({ numberOfChannels: buf.numberOfChannels, length: buf.length, sampleRate: buf.sampleRate });
  const fadeInN = Math.floor(fadeIn * buf.sampleRate);
  const fadeOutN = Math.floor(fadeOut * buf.sampleRate);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const src = buf.getChannelData(ch);
    const dst = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) {
      let g = gain;
      if (fadeInN && i < fadeInN) g *= i / fadeInN;
      if (fadeOutN && i > src.length - fadeOutN) g *= (src.length - i) / fadeOutN;
      dst[i] = Math.max(-1, Math.min(1, src[i] * g));
    }
    out.copyToChannel(dst, ch);
  }
  return out;
}

export function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result as string);
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });
}

/**
 * Небольшой подобранный вручную список часто встречающихся звуков игры (не весь каталог
 * ванильных звуков — это отдельная большая система, которую мы сознательно не стали строить
 * в этом раунде). Путь — относительно assets/minecraft/sounds/.
 *
 * ВАЖНО: это РЕАЛЬНЫЕ пути файлов в игре (проверены по asset index Mojang для 1.16.5 и 1.21.4),
 * а не пути, угаданные по именам звуковых событий (sound events) из sounds.json — у многих
 * событий имя не совпадает с путём файла (осталось с дорефакторинга звуков в 1.9, напр.
 * "block.note_block.harp" физически лежит в note/harp.ogg, а не в block/note_block/harp.ogg),
 * а у многих звуков несколько пронумерованных вариантов (напр. crit1..3.ogg) — здесь просто
 * взят первый. Список путей продублирован в electron/main.cjs (SOUND_CATALOG_PATHS) для
 * докачки через asset index — держать оба списка синхронизированными при изменении.
 */
/** Ванильный .ogg по пути — тот же звук, что реально играет в игре (кэшируется, нужен Electron) */
const vanillaSoundCache = new Map<string, Promise<string | null>>();
export function readVanillaSound(version: string, path: string): Promise<string | null> {
  // bridge.vanilla.readSound появился позже остальных методов — в старой (ещё не пересобранной)
  // версии инсталлятора preload его не экспортирует, и вызов упал бы с TypeError
  if (!bridge || typeof bridge.vanilla.readSound !== 'function') return Promise.resolve(null);
  const key = `${version}:${path}`;
  if (!vanillaSoundCache.has(key)) {
    vanillaSoundCache.set(key, Promise.resolve(bridge.vanilla.readSound(version, path)).catch(() => null));
  }
  return vanillaSoundCache.get(key)!;
}

export interface SoundCatalogEntry { id: string; path: string; group: string }
export const SOUND_CATALOG: SoundCatalogEntry[] = [
  { id: 'uiClick', path: 'random/click.ogg', group: 'ui' },
  { id: 'levelup', path: 'random/levelup.ogg', group: 'player' },
  { id: 'playerHurt', path: 'damage/hit1.ogg', group: 'player' },
  { id: 'xpPickup', path: 'random/orb.ogg', group: 'player' },
  { id: 'itemPickup', path: 'random/pop.ogg', group: 'player' },
  { id: 'crit', path: 'entity/player/attack/crit1.ogg', group: 'player' },
  { id: 'totem', path: 'item/totem/use_totem.ogg', group: 'player' },
  { id: 'eat', path: 'random/eat1.ogg', group: 'player' },
  { id: 'drink', path: 'random/drink.ogg', group: 'player' },
  { id: 'chestOpen', path: 'block/chest/open.ogg', group: 'blocks' },
  { id: 'chestClose', path: 'block/chest/close1.ogg', group: 'blocks' },
  { id: 'anvilUse', path: 'random/anvil_use.ogg', group: 'blocks' },
  { id: 'noteBlock', path: 'note/harp.ogg', group: 'blocks' },
  { id: 'villagerYes', path: 'mob/villager/yes1.ogg', group: 'mobs' },
  { id: 'villagerNo', path: 'mob/villager/no1.ogg', group: 'mobs' },
  { id: 'villagerTrade', path: 'mob/villager/haggle1.ogg', group: 'mobs' },
  { id: 'creeperPrimed', path: 'mob/creeper/say1.ogg', group: 'mobs' },
  { id: 'explosion', path: 'random/explode1.ogg', group: 'mobs' },
  { id: 'zombieAmbient', path: 'mob/zombie/say1.ogg', group: 'mobs' },
  { id: 'dragonGrowl', path: 'mob/enderdragon/growl1.ogg', group: 'mobs' },
  { id: 'menuMusic', path: 'music/menu/beginning_2.ogg', group: 'music' },
];
