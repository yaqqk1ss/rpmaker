import { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Loader2, Palette as PaletteIcon, RotateCcw } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { Pack } from '../../lib/packs';
import { categoryOf, loadPixels, Pixels } from '../../lib/textures';
import { HUE_RANGE, isIdentity, LIGHT_RANGE, NO_RECOLOR, Recolor, recolorPixels, SAT_RANGE } from '../../lib/recolor';
import { useT } from '../../i18n';
import './RecolorModal.css';

const SAMPLES = 12;

function Tile({ px, recolor, original }: { px: Pixels; recolor: Recolor; original: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const out = original ? px : recolorPixels(px, recolor);
    c.width = out.w; c.height = out.h;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(out.data), out.w, out.h), 0, 0);
  }, [px, recolor, original]);
  return <div className="recolor-tile checker"><canvas ref={ref} /></div>;
}

interface Props {
  open: boolean;
  pack: Pack;
  pro: boolean;
  onClose(): void;
  onNeedPro(): void;
  onApply(paths: string[], recolor: Recolor): Promise<void>;
}

export function RecolorModal({ open, pack, pro, onClose, onNeedPro, onApply }: Props) {
  const t = useT();
  const [recolor, setRecolor] = useState<Recolor>(NO_RECOLOR);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [holding, setHolding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState<Record<string, Pixels>>({});
  const cache = useRef(new Map<string, Pixels>());

  const entries = useMemo(() => Object.values(pack.textures).sort((a, b) => a.path.localeCompare(b.path)), [pack.textures]);
  const cats = useMemo(() => Array.from(new Set(entries.map((e) => categoryOf(e.path)))), [entries]);
  const chosen = useMemo(() => entries.filter((e) => !off.has(categoryOf(e.path))), [entries, off]);
  const samplePaths = useMemo(() => {
    if (chosen.length <= SAMPLES) return chosen.map((e) => e.path);
    const step = chosen.length / SAMPLES;
    return Array.from({ length: SAMPLES }, (_, i) => chosen[Math.floor(i * step)].path);
  }, [chosen]);

  useEffect(() => {
    if (!open) return;
    setRecolor(NO_RECOLOR);
    setOff(new Set());
    setHolding(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    (async () => {
      for (const path of samplePaths) {
        if (cache.current.has(path)) continue;
        const entry = pack.textures[path];
        if (!entry) continue;
        try { cache.current.set(path, await loadPixels(entry.thumb ?? entry.data)); } catch { continue; }
        if (!alive) return;
        setLoaded((l) => ({ ...l, [path]: cache.current.get(path)! }));
      }
    })();
    return () => { alive = false; };
  }, [open, samplePaths, pack.textures]);

  const catLabel = (c: string) => { const l = t(`categories.${c}`); return l.startsWith('categories.') ? c : l; };
  const toggle = (c: string) => setOff((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  const sliders: { key: keyof Recolor; label: string; range: number }[] = [
    { key: 'hue', label: t('editor.recolor.hue'), range: HUE_RANGE },
    { key: 'sat', label: t('editor.recolor.sat'), range: SAT_RANGE },
    { key: 'light', label: t('editor.recolor.light'), range: LIGHT_RANGE },
  ];
  const fmt = (k: keyof Recolor, v: number) => `${v > 0 ? '+' : ''}${v}${k === 'hue' ? '°' : '%'}`;
  const canApply = !isIdentity(recolor) && chosen.length > 0 && !busy;

  async function apply() {
    if (!pro) { onNeedPro(); return; }
    setBusy(true);
    try { await onApply(chosen.map((e) => e.path), recolor); } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} closable={!busy} title={t('editor.recolor.modalTitle')} width={560}>
      <div className="recolor">
        <div className="recolor-grid" aria-label={t('editor.recolor.preview')}>
          {samplePaths.map((p) => (loaded[p] ? <Tile key={p} px={loaded[p]} recolor={recolor} original={holding} /> : <div key={p} className="recolor-tile checker" />))}
        </div>
        <button className="btn btn-ghost btn-sm recolor-compare" onPointerDown={() => setHolding(true)} onPointerUp={() => setHolding(false)}
          onPointerLeave={() => setHolding(false)} onPointerCancel={() => setHolding(false)}>
          {t('editor.recolor.compare')}
        </button>

        <div className="recolor-sliders">
          {sliders.map((s) => (
            <label key={s.key} className="recolor-row">
              <span>{s.label}</span>
              <input type="range" className={`range recolor-${s.key}`} min={-s.range} max={s.range} step={1} value={recolor[s.key]}
                onChange={(e) => setRecolor((r) => ({ ...r, [s.key]: +e.target.value }))} onDoubleClick={() => setRecolor((r) => ({ ...r, [s.key]: 0 }))} />
              <b>{fmt(s.key, recolor[s.key])}</b>
            </label>
          ))}
        </div>

        {cats.length > 1 && (
          <div className="field">
            <span>{t('editor.recolor.scope')}</span>
            <div className="recolor-cats">
              {cats.map((c) => (
                <button key={c} type="button" className={`ed-chipbtn ${off.has(c) ? '' : 'on'}`} aria-pressed={!off.has(c)} onClick={() => toggle(c)}>{catLabel(c)}</button>
              ))}
            </div>
          </div>
        )}

        <p className="hint recolor-note">{t('editor.recolor.note')}</p>

        <div className="recolor-actions">
          <button className="btn btn-ghost" onClick={() => setRecolor(NO_RECOLOR)} disabled={isIdentity(recolor) || busy}><RotateCcw /> {t('editor.recolor.reset')}</button>
          <span className="grow" />
          <button className="btn btn-primary" onClick={apply} disabled={!canApply}>
            {busy ? <Loader2 className="spin" /> : pro ? <PaletteIcon /> : <Crown className="gold-ico" />}
            {busy ? t('editor.recolor.applying') : `${t('editor.recolor.apply')} · ${t.p('plural.textures', chosen.length)}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
