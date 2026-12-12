import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Film, Pause, Play, Trash2, X } from 'lucide-react';
import { AnimMeta, MAX_FRAMETIME } from '../../lib/anim';
import { Pixels } from '../../lib/textures';
import { compositeLayers, useEditor } from './store';
import { useT } from '../../i18n';

function toCanvas(px: Pixels): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = px.w; c.height = px.h;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.w, px.h), 0, 0);
  return c;
}

function FrameThumb({ px, stamp, active, index, onClick }: { px: Pixels; stamp: number; active: boolean; index: number; onClick(): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = px.w; c.height = px.h;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.w, px.h), 0, 0);
  }, [px, stamp]);
  return (
    <button type="button" className={`anim-frame checker ${active ? 'on' : ''}`} onClick={onClick} aria-pressed={active} aria-label={String(index + 1)}>
      <canvas ref={ref} />
      <i>{index + 1}</i>
    </button>
  );
}

interface Props {
  frames: Pixels[];
  cur: number;
  meta: AnimMeta;
  onSelect(k: number): void;
  onAdd(): void;
  onDelete(): void;
  onMove(dir: -1 | 1): void;
  onMeta(patch: Partial<AnimMeta>): void;
  onOff(): void;
}

export function AnimBar({ frames, cur, meta, onSelect, onAdd, onDelete, onMove, onMeta, onOff }: Props) {
  const t = useT();
  const live = useEditor((s) => s.pixels);
  const layers = useEditor((s) => s.layers);
  const rev = useEditor((s) => s.rev);
  const [playing, setPlaying] = useState(true);
  const playRef = useRef<HTMLCanvasElement>(null);
  const srcRef = useRef<HTMLCanvasElement[]>([]);
  const curRef = useRef(cur);
  curRef.current = cur;

  const flat = useMemo(() => (live && layers.length > 1 ? compositeLayers(layers) : live),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, layers, rev]);

  useEffect(() => {
    srcRef.current = frames.map((f, i) => toCanvas(i === cur && flat ? flat : f));
  }, [frames, cur, flat, rev]);

  useEffect(() => {
    const c = playRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const t0 = performance.now();
    let raf = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const src = srcRef.current;
      if (!src.length) return;
      const pos = playing ? ((now - t0) / (meta.frametime * 50)) % src.length : Math.min(curRef.current, src.length - 1);
      const i = Math.floor(pos);
      const a = src[i];
      if (c.width !== a.width || c.height !== a.height) { c.width = a.width; c.height = a.height; }
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(a, 0, 0);
      if (playing && meta.interpolate && src.length > 1) {
        ctx.globalAlpha = pos - i;
        ctx.drawImage(src[(i + 1) % src.length], 0, 0);
        ctx.globalAlpha = 1;
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [playing, meta.frametime, meta.interpolate]);

  const fps = Math.round(200 / meta.frametime) / 10;

  return (
    <div className="anim-bar">
      <div className="anim-main">
        <div className="anim-player checker" title={t('editor.anim.playerTip')}><canvas ref={playRef} /></div>
        <div className="anim-ctrl">
          <div className="anim-row">
            <b className="h-pixel"><Film /> {t('editor.anim.title')}</b>
            <span className="faint">{t('editor.anim.frameOf', { n: cur + 1, total: frames.length })}</span>
            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setPlaying((p) => !p)} aria-label={playing ? t('editor.anim.pause') : t('editor.anim.play')}
              title={playing ? t('editor.anim.pause') : t('editor.anim.play')}>
              {playing ? <Pause /> : <Play />}
            </button>
          </div>
          <div className="anim-row">
            <label className="ed-opt" title={t('editor.anim.speedTip')}>
              <span className="faint">{t('editor.anim.speed')}</span>
              <input className="input input-sm anim-time" type="number" min={1} max={MAX_FRAMETIME} value={meta.frametime}
                onChange={(e) => {
                  const n = Math.round(+e.target.value);
                  if (Number.isFinite(n) && e.target.value !== '') onMeta({ frametime: Math.max(1, Math.min(MAX_FRAMETIME, n)) });
                }} />
              <span className="faint">{t('editor.anim.fps', { n: fps })}</span>
            </label>
            <label className="ed-check ed-opt" title={t('editor.anim.interpolateTip')}>
              <input type="checkbox" checked={meta.interpolate} onChange={(e) => onMeta({ interpolate: e.target.checked })} /> {t('editor.anim.interpolate')}
            </label>
          </div>
        </div>
        <div className="anim-actions">
          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => onMove(-1)} disabled={cur === 0} aria-label={t('editor.anim.left')} title={t('editor.anim.left')}><ChevronLeft /></button>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => onMove(1)} disabled={cur >= frames.length - 1} aria-label={t('editor.anim.right')} title={t('editor.anim.right')}><ChevronRight /></button>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={onAdd} aria-label={t('editor.anim.add')} title={t('editor.anim.add')}><Copy /></button>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={onDelete} disabled={frames.length < 2} aria-label={t('editor.anim.delete')} title={t('editor.anim.delete')}><Trash2 /></button>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={onOff} aria-label={t('editor.anim.off')} title={t('editor.anim.off')}><X /></button>
        </div>
      </div>
      <div className="anim-strip" role="list">
        {frames.map((f, i) => (
          <FrameThumb key={i} px={i === cur && flat ? flat : f} stamp={i === cur ? rev : 0} active={i === cur} index={i} onClick={() => onSelect(i)} />
        ))}
      </div>
    </div>
  );
}
