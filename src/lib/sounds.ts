import oggWasmUrl from 'wasm-media-encoders/wasm/ogg.wasm?url';
import { bridge } from './platform';

export async function decodeAudio(bytes: ArrayBuffer): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, 1, 44100);
  return ctx.decodeAudioData(bytes.slice(0));
}

let oggModule: Promise<WebAssembly.Module> | null = null;
function loadOggModule(): Promise<WebAssembly.Module> {
  if (!oggModule) oggModule = fetch(oggWasmUrl).then((r) => r.arrayBuffer()).then((b) => WebAssembly.compile(b));
  return oggModule;
}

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

export function trimBuffer(buf: AudioBuffer, startSec: number, endSec: number): AudioBuffer {
  const start = Math.max(0, Math.min(buf.length, Math.floor(startSec * buf.sampleRate)));
  const end = Math.max(start + 1, Math.min(buf.length, Math.floor(endSec * buf.sampleRate)));
  const out = new AudioBuffer({ numberOfChannels: buf.numberOfChannels, length: end - start, sampleRate: buf.sampleRate });
  for (let ch = 0; ch < buf.numberOfChannels; ch++) out.copyToChannel(buf.getChannelData(ch).slice(start, end), ch);
  return out;
}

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

const vanillaSoundCache = new Map<string, Promise<string | null>>();
export function readVanillaSound(version: string, path: string): Promise<string | null> {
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
