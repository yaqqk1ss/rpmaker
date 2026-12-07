import { useEffect, useRef } from 'react';
import { demoTexture, loadPixels, Pixels } from '../lib/textures';
import './PaintingCube.css';

const SEQUENCE = [
  'block/moss_block.png', 'block/oak_planks.png', 'block/diamond_ore.png',
  'block/bricks.png', 'block/obsidian.png', 'block/sand.png',
];

/** Изометрический блок, который «перерисовывается» пиксель за пикселем */
export function PaintingCube({ size = 260 }: { size?: number }) {
  const faces = useRef<(HTMLCanvasElement | null)[]>([]);

  useEffect(() => {
    let alive = true;
    let raf = 0;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const buf = new ImageData(16, 16);

    const draw = () => {
      for (const c of faces.current) c?.getContext('2d')!.putImageData(buf, 0, 0);
    };

    (async () => {
      const textures: Pixels[] = await Promise.all(SEQUENCE.map((p) => loadPixels(demoTexture(p)!)));
      if (!alive) return;
      buf.data.set(textures[0].data);
      draw();
      let idx = 0;

      const paintNext = () => {
        if (!alive) return;
        idx = (idx + 1) % textures.length;
        const target = textures[idx].data;
        if (reduce) { buf.data.set(target); draw(); setTimeout(paintNext, 2600); return; }
        // порядок — диагональная «волна» кисти с небольшим шумом
        const order = Array.from({ length: 256 }, (_, i) => i)
          .sort((a, b) => ((a % 16) + (a >> 4) + Math.random() * 4) - ((b % 16) + (b >> 4) + Math.random() * 4));
        let k = 0;
        const step = () => {
          if (!alive) return;
          for (let n = 0; n < 5 && k < 256; n++, k++) {
            const i = order[k] * 4;
            buf.data[i] = target[i]; buf.data[i + 1] = target[i + 1]; buf.data[i + 2] = target[i + 2]; buf.data[i + 3] = target[i + 3];
          }
          draw();
          if (k < 256) raf = requestAnimationFrame(step);
          else setTimeout(paintNext, 1700);
        };
        raf = requestAnimationFrame(step);
      };
      setTimeout(paintNext, 1400);
    })();

    return () => { alive = false; cancelAnimationFrame(raf); };
  }, []);

  return (
    <div className="cube-stage" style={{ '--cube': `${size}px` } as React.CSSProperties} aria-hidden>
      <div className="cube-shadow" />
      <div className="cube">
        {(['top', 'left', 'right'] as const).map((f, i) => (
          <canvas key={f} ref={(el) => { faces.current[i] = el; }} width={16} height={16} className={`pixel face face-${f}`} />
        ))}
      </div>
    </div>
  );
}
