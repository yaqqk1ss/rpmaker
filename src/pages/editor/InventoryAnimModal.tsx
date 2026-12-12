import { DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Crown, Film, Loader2, Pause, Play, Trash2, Upload } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { Pack } from '../../lib/packs';
import {
  DEFAULT_TICKS, Extracted, extractFrames, Fit, INV_H, INV_LIMIT, INV_W, InvAnimMeta, loadShade, openSource, readInvAnim, Source,
} from '../../lib/invAnim';
import { useT } from '../../i18n';
import './InventoryAnimModal.css';

const PW = 264;
const PH = Math.round((PW * INV_H) / INV_W);
const TICK_CHOICES = [1, 2, 3, 4, 5, 6, 8, 10];
const fpsLabel = (ticks: number) => String(Math.round((200 / ticks)) / 10);

interface Props {
  open: boolean;
  pack: Pack;
  pro: boolean;
  onClose(): void;
  onApply(frames: string[], meta: InvAnimMeta): Promise<void>;
  onRemove(): void;
}

export function InventoryAnimModal({ open, pack, pro, onClose, onApply, onRemove }: Props) {
  const t = useT();
  const fileRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const srcRef = useRef<Source | null>(null);
  const resultRef = useRef<Extracted | null>(null);
  const runRef = useRef(0);
  const idxRef = useRef(0);

  const [fileName, setFileName] = useState('');
  const [source, setSource] = useState<{ duration: number; kind: 'video' | 'gif' } | null>(null);
  const [ticks, setTicks] = useState(DEFAULT_TICKS);
  const [start, setStart] = useState(0);
  const [fit, setFit] = useState<Fit>('cover');
  const [shade, setShade] = useState(true);
  const [result, setResult] = useState<Extracted | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [drag, setDrag] = useState(false);
  const [applying, setApplying] = useState(false);
  const [shadeImg, setShadeImg] = useState<HTMLImageElement | null>(null);

  const cap = pro ? INV_LIMIT.pro : INV_LIMIT.free;
  const step = ticks / 20;
  const available = source ? Math.max(1, Math.floor((source.duration - start) / step)) : 0;
  const count = Math.min(cap, available);
  const trimmed = !!source && available > cap && start === 0;
  const startMax = source ? Math.max(0, source.duration - cap * step) : 0;
  const current = useMemo(() => readInvAnim(pack.extra), [pack.extra]);
  const busy = reading || !!progress || applying;

  function closeSource() {
    runRef.current++;
    srcRef.current?.dispose();
    srcRef.current = null;
    resultRef.current?.previews.forEach((b) => b.close());
    resultRef.current = null;
  }

  useEffect(() => {
    if (open) { loadShade().then(setShadeImg).catch(() => {}); return; }
    closeSource();
    setSource(null); setResult(null); setProgress(null); setError(''); setFileName(''); setStart(0);
    setTicks(DEFAULT_TICKS); setFit('cover'); setShade(true); setPlaying(true); setReading(false); setApplying(false);
  }, [open]);

  useEffect(() => closeSource, []);

  async function pick(file?: File) {
    if (!file || busy) return;
    setError('');
    setReading(true);
    closeSource();
    setResult(null);
    try {
      const src = await openSource(file);
      srcRef.current = src;
      setFileName(file.name);
      setStart(0);
      setSource({ duration: src.duration, kind: src.kind });
    } catch (e) {
      setSource(null);
      setError((e as Error).message === 'gifUnsupported' ? t('editor.invAnim.errGif') : t('editor.invAnim.errRead'));
    } finally { setReading(false); }
  }

  useEffect(() => {
    const src = srcRef.current;
    if (!open || !src || !source) return;
    const run = ++runRef.current;
    const safeStart = Math.min(start, startMax);
    const timer = window.setTimeout(async () => {
      setProgress({ done: 0, total: count });
      try {
        const out = await extractFrames(
          src, { start: safeStart, ticks, count, fit, previewW: PW, previewH: PH },
          (done) => { if (run === runRef.current) setProgress({ done, total: count }); },
          () => run !== runRef.current,
        );
        if (!out) return;
        if (run !== runRef.current) { out.previews.forEach((b) => b.close()); return; }
        resultRef.current?.previews.forEach((b) => b.close());
        resultRef.current = out;
        idxRef.current = 0;
        setResult(out);
        setError('');
      } catch {
        if (run === runRef.current) { setResult(null); setError(t('editor.invAnim.errRead')); }
      } finally { if (run === runRef.current) setProgress(null); }
    }, 350);
    return () => clearTimeout(timer);
  }, [open, source, ticks, start, fit, count, startMax]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !result || !result.previews.length) return;
    const ctx = c.getContext('2d')!;
    const frames = result.previews;
    const paint = () => {
      ctx.clearRect(0, 0, PW, PH);
      ctx.drawImage(frames[idxRef.current % frames.length], 0, 0);
      if (shade && shadeImg) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(shadeImg, 0, 0, PW, PH); }
    };
    paint();
    if (!playing || frames.length < 2) return;
    const frameMs = ticks * 50;
    let last = performance.now(), raf = 0;
    const loop = (now: number) => {
      if (now - last >= frameMs) {
        last = now - ((now - last) % frameMs);
        idxRef.current = (idxRef.current + 1) % frames.length;
        paint();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [result, ticks, shade, shadeImg, playing]);

  async function apply() {
    if (!result || applying) return;
    setApplying(true);
    try { await onApply(result.urls, { frames: result.urls.length, ticks, shade }); } finally { setApplying(false); }
  }

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); };
  const seconds = (n: number, tk: number) => (Math.round((n * tk) / 2) / 10).toFixed(1);

  return (
    <Modal open={open} onClose={applying ? () => {} : onClose} closable={!applying} title={t('editor.invAnim.modalTitle')} width={680}>
      <div className="inva">
        {current && (
          <div className="inva-current">
            <Check />
            <span>{t('editor.invAnim.current', { n: current.frames, s: seconds(current.frames, current.ticks) })}</span>
            <button className="btn btn-ghost btn-sm danger-hover" onClick={onRemove} disabled={busy}><Trash2 /> {t('editor.invAnim.remove')}</button>
          </div>
        )}

        {!source ? (
          <div className={`inva-drop notch ${drag ? 'drag' : ''}`} role="button" tabIndex={0}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
            onClick={() => fileRef.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click(); }}>
            {reading ? <Loader2 className="spin" /> : <Upload />}
            <b>{current ? t('editor.invAnim.replace') : t('editor.invAnim.pick')}</b>
            <span className="muted">{t('editor.invAnim.pickHint')}</span>
          </div>
        ) : (
          <div className="inva-work">
            <div className="inva-stage">
              <div className="inva-screen checker" style={{ width: PW, height: PH }}>
                <canvas ref={canvasRef} width={PW} height={PH} />
                {progress && (
                  <div className="inva-busy">
                    <Loader2 className="spin" />
                    <span>{t('editor.invAnim.cutting', { n: progress.done, total: progress.total })}</span>
                    <i style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
                  </div>
                )}
              </div>
              <div className="inva-stage-row">
                <button className="btn btn-ghost btn-sm" onClick={() => setPlaying((p) => !p)} disabled={!result}>
                  {playing ? <Pause /> : <Play />} {playing ? t('editor.anim.pause') : t('editor.anim.play')}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()} disabled={busy}><Film /> {t('editor.invAnim.other')}</button>
              </div>
            </div>

            <div className="inva-ctrl">
              <p className="inva-file" title={fileName}>{fileName}</p>
              <label className="inva-row">
                <span>{t('editor.invAnim.speed')}</span>
                <select className="select" value={ticks} onChange={(e) => setTicks(+e.target.value)} disabled={applying}>
                  {TICK_CHOICES.map((k) => <option key={k} value={k}>{t('editor.invAnim.fps', { n: fpsLabel(k) })}</option>)}
                </select>
              </label>
              {startMax > 0.05 && (
                <label className="inva-row">
                  <span>{t('editor.invAnim.start')}</span>
                  <input type="range" className="range" min={0} max={Math.round(startMax * 10)} step={1} value={Math.round(Math.min(start, startMax) * 10)}
                    onChange={(e) => setStart(+e.target.value / 10)} disabled={applying} />
                  <b>{Math.min(start, startMax).toFixed(1)} {t('editor.invAnim.sec')}</b>
                </label>
              )}
              <div className="inva-row">
                <span>{t('editor.invAnim.fit')}</span>
                <div className="inva-chips">
                  {(['cover', 'stretch'] as const).map((f) => (
                    <button key={f} type="button" className={`ed-chipbtn ${fit === f ? 'on' : ''}`} aria-pressed={fit === f} disabled={applying}
                      onClick={() => setFit(f)}>{t(`editor.invAnim.fit_${f}`)}</button>
                  ))}
                </div>
              </div>
              <label className="inva-check" title={t('editor.invAnim.shadeTip')}>
                <input type="checkbox" checked={shade} onChange={(e) => setShade(e.target.checked)} disabled={applying} />
                <span>{t('editor.invAnim.shade')}</span>
              </label>
              <p className="inva-info">{t('editor.invAnim.info', { n: count, s: seconds(count, ticks) })}</p>
              {trimmed && (
                <p className="inva-cut">
                  {!pro && <Crown className="gold-ico" />} {pro ? t('editor.invAnim.cutPro', { n: cap }) : t('editor.invAnim.cutFree', { n: cap, max: INV_LIMIT.pro })}
                </p>
              )}
            </div>
          </div>
        )}

        {error && <p className="inva-error">{error}</p>}
        <p className="hint inva-note">{t('editor.invAnim.note')}</p>

        <div className="inva-actions">
          <button className="btn btn-ghost" onClick={onClose} disabled={applying}>{t('common.cancel')}</button>
          <span className="grow" />
          <button className="btn btn-primary" onClick={apply} disabled={!result || busy}>
            {applying ? <Loader2 className="spin" /> : <Check />} {applying ? t('editor.invAnim.applying') : t('editor.invAnim.apply')}
          </button>
        </div>
      </div>
      <input ref={fileRef} type="file" accept="image/gif,video/mp4,video/webm,video/*,.gif,.mp4,.webm,.mov,.m4v" hidden
        onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
    </Modal>
  );
}
