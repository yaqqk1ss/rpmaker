import { Pixels } from './textures';

export interface Recolor { hue: number; sat: number; light: number }

export const NO_RECOLOR: Recolor = { hue: 0, sat: 0, light: 0 };
export const HUE_RANGE = 180;
export const SAT_RANGE = 100;
export const LIGHT_RANGE = 50;

export const isIdentity = (r: Recolor) => !r.hue && !r.sat && !r.light;

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hueToChannel(p: number, q: number, t: number) {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hueToChannel(p, q, h + 1 / 3) * 255, hueToChannel(p, q, h) * 255, hueToChannel(p, q, h - 1 / 3) * 255];
}

export function recolorPixels(src: Pixels, r: Recolor): Pixels {
  const out: Pixels = { w: src.w, h: src.h, data: new Uint8ClampedArray(src.data) };
  if (isIdentity(r)) return out;
  const dh = r.hue / 360;
  const satK = Math.max(0, 1 + r.sat / 100);
  const dl = r.light / 100;
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    let [h, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
    h = (((h + dh) % 1) + 1) % 1;
    s = Math.min(1, s * satK);
    l = dl > 0 ? l + (1 - l) * dl : l * (1 + dl);
    const [R, G, B] = hslToRgb(h, s, l);
    d[i] = R; d[i + 1] = G; d[i + 2] = B;
  }
  return out;
}
