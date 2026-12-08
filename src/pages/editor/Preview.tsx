import { useEffect, useRef, useState } from 'react';
import { compositeLayers, useEditor } from './store';
import { isCubeShaped } from '../../lib/textures';
import '../../components/PaintingCube.css';
import { useT } from '../../i18n';

type Mode = 'cube' | 'tile' | 'flat';

/** Живое превью: блок в 3D, плитка 3×3 или плоско */
export function Preview() {
  const t = useT();
  const rawPixels = useEditor((s) => s.pixels);
  const layers = useEditor((s) => s.layers);
  const path = useEditor((s) => s.path);
  const rev = useEditor((s) => s.rev);
  const pixels = layers.length > 1 ? compositeLayers(layers) : rawPixels;
  // дверь, люк, наковальня и т. п. — не полный куб, показывать их кубом неправильно
  const isBlock = !!path && path.startsWith('block/') && isCubeShaped(path);
  const [mode, setMode] = useState<Mode>('cube');
  const effective: Mode = !isBlock && mode === 'cube' ? 'flat' : mode;
  const faces = useRef<(HTMLCanvasElement | null)[]>([]);
  const tileRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!pixels) return;
    // для анимированных (высоких) текстур берём первый кадр
    const fw = pixels.w, fh = Math.min(pixels.h, pixels.w);
    const img = new ImageData(new Uint8ClampedArray(pixels.data.slice(0, fw * fh * 4)), fw, fh);
    for (const c of faces.current) {
      if (!c) continue;
      c.width = fw; c.height = fh;
      c.getContext('2d')!.putImageData(img, 0, 0);
    }
    const t = tileRef.current;
    if (t) {
      const n = effective === 'tile' ? 3 : 1;
      t.width = fw * n; t.height = fh * n;
      const ctx = t.getContext('2d')!;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) ctx.putImageData(img, x * fw, y * fh);
    }
  }, [pixels, rev, effective]);

  if (!pixels) return null;

  return (
    <div className="preview">
      <div className="preview-head">
        <h4 className="pal-title">{t('editor.preview')}</h4>
        <div className="seg" role="tablist">
          {(isBlock ? (['cube', 'tile', 'flat'] as Mode[]) : (['flat', 'tile'] as Mode[])).map((m) => (
            <button key={m} role="tab" aria-selected={effective === m} className={effective === m ? 'on' : ''} onClick={() => setMode(m)}>
              {m === 'cube' ? t('editor.previewBlock') : m === 'tile' ? '3×3' : '1×'}
            </button>
          ))}
        </div>
      </div>
      <div className="preview-stage">
        {effective === 'cube' ? (
          <div className="cube-stage" style={{ '--cube': '84px' } as React.CSSProperties}>
            <div className="cube-shadow" />
            <div className="cube">
              {(['top', 'left', 'right'] as const).map((f, i) => (
                <canvas key={f} ref={(el) => { faces.current[i] = el; }} className={`pixel face face-${f}`} />
              ))}
            </div>
          </div>
        ) : (
          <canvas ref={tileRef} className={`pixel preview-flat ${effective === 'flat' && !isBlock ? 'item' : ''}`} />
        )}
      </div>
    </div>
  );
}
