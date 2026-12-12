import { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Loader2, Palette as PaletteIcon, RotateCcw, X } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { Pack } from '../../lib/packs';
import { categoryOf, loadPixels, Pixels, resizeNearest } from '../../lib/textures';
import { HUE_RANGE, isIdentity, LIGHT_RANGE, NO_RECOLOR, Recolor, recolorPixels, SAT_RANGE } from '../../lib/recolor';
import { useT } from '../../i18n';
import './RecolorModal.css';

const SAMPLES = 8;
const SAMPLE_SIZE = 64;

const PRESETS: { key: string; value: Recolor }[] = [
  { key: 'mono', value: { hue: 0, sat: -100, light: 0 } },
  { key: 'vivid', value: { hue: 0, sat: 45, light: 5 } },
  { key: 'muted', value: { hue: 0, sat: -45, light: 0 } },
  { key: 'dark', value: { hue: 0, sat: 0, light: -25 } },
  { key: 'light', value: { hue: 0, sat: 0, light: 20 } },
  { key: 'shift', value: { hue: 120, sat: 0, light: 0 } },
  { key: 'invert', value: { hue: 180, sat: 0, light: 0 } },
];

const BASE_COLORS: [number, number, number][] = [[224, 49, 49], [55, 178, 77], [59, 91, 219]];

const TRACKS = {
  hue: 'linear-gradient(90deg, hsl(180 70% 50%), hsl(240 70% 58%), hsl(300 70% 55%), hsl(0 75% 55%), hsl(60 75% 50%), hsl(120 65% 45%), hsl(180 70% 50%))',
  sat: 'linear-gradient(90deg, hsl(120 0% 50%), hsl(120 100% 40%))',
  light: 'linear-gradient(90deg, #000, #fff)',
};

const same = (a: Recolor, b: Recolor) => a.hue === b.hue && a.sat === b.sat && a.light === b.light;

function Tile({ px, recolor }: { px: Pixels; recolor: Recolor | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const out = recolor ? recolorPixels(px, recolor) : px;
    c.width = out.w; c.height = out.h;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(out.data), out.w, out.h), 0, 0);
  }, [px, recolor]);
  return <div className="recolor-tile checker"><canvas ref={ref} /></div>;
}

interface SliderProps {
  title: string; desc: string; value: number; range: number; track: string; display: string;
  minLabel: string; maxLabel: string; zero: string;
  onChange(v: number): void;
}

function Slider({ title, desc, value, range, track, display, minLabel, maxLabel, zero, onChange }: SliderProps) {
  return (
    <div className="recolor-slider">
      <div className="recolor-slider-head">
        <b>{title}</b>
        <button type="button" className={`recolor-val ${value ? 'on' : ''}`} onClick={() => onChange(0)} disabled={!value}>
          {value ? <>{display} <X /></> : zero}
        </button>
      </div>
      <p className="recolor-desc">{desc}</p>
      <div className="recolor-track" style={{ background: track }}>
        <input type="range" className="recolor-range" min={-range} max={range} step={1} value={value}
          aria-label={title} onChange={(e) => onChange(+e.target.value)} onDoubleClick={() => onChange(0)} />
      </div>
      <div className="recolor-ends"><span>{minLabel}</span><span>{maxLabel}</span></div>
    </div>
  );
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
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState<Record<string, Pixels>>({});
  const cache = useRef(new Map<string, Pixels>());

  const entries = useMemo(() => Object.values(pack.textures).sort((a, b) => a.path.localeCompare(b.path)), [pack.textures]);
  const cats = useMemo(() => {
    const m = new Map<string, number>();
    entries.forEach((e) => { const c = categoryOf(e.path); m.set(c, (m.get(c) ?? 0) + 1); });
    return [...m.entries()];
  }, [entries]);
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
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    (async () => {
      for (const path of samplePaths) {
        if (cache.current.has(path)) continue;
        const entry = pack.textures[path];
        if (!entry) continue;
        try {
          let px = await loadPixels(entry.thumb ?? entry.data);
          const big = Math.max(px.w, px.h);
          if (big > SAMPLE_SIZE) px = resizeNearest(px, Math.max(1, Math.round((px.w * SAMPLE_SIZE) / big)), Math.max(1, Math.round((px.h * SAMPLE_SIZE) / big)));
          cache.current.set(path, px);
        } catch { continue; }
        if (!alive) return;
        setLoaded((l) => ({ ...l, [path]: cache.current.get(path)! }));
      }
    })();
    return () => { alive = false; };
  }, [open, samplePaths, pack.textures]);

  const swatches = useMemo(() => {
    const src: Pixels = { w: BASE_COLORS.length, h: 1, data: new Uint8ClampedArray(BASE_COLORS.flatMap(([r, g, b]) => [r, g, b, 255])) };
    const out = recolorPixels(src, recolor).data;
    return BASE_COLORS.map((c, i) => ({ from: `rgb(${c.join(',')})`, to: `rgb(${out[i * 4]},${out[i * 4 + 1]},${out[i * 4 + 2]})` }));
  }, [recolor]);

  const catLabel = (c: string) => { const l = t(`categories.${c}`); return l.startsWith('categories.') ? c : l; };
  const toggle = (c: string) => setOff((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  const set = (k: keyof Recolor) => (v: number) => setRecolor((r) => ({ ...r, [k]: v }));
  const sgn = (v: number) => `${v > 0 ? '+' : ''}${v}`;
  const canApply = !isIdentity(recolor) && chosen.length > 0 && !busy;

  async function apply() {
    if (!pro) { onNeedPro(); return; }
    setBusy(true);
    try { await onApply(chosen.map((e) => e.path), recolor); } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} closable={!busy} title={t('editor.recolor.modalTitle')} width={620}>
      <div className="recolor">
        <p className="recolor-intro">{t('editor.recolor.intro')}</p>

        <div className="recolor-compare" aria-label={t('editor.recolor.preview')}>
          {(['before', 'after'] as const).map((row) => (
            <div key={row} className="recolor-line">
              <span className={`recolor-tag ${row}`}>{t(`editor.recolor.${row}`)}</span>
              <div className="recolor-tiles">
                {samplePaths.map((p) => (loaded[p]
                  ? <Tile key={p} px={loaded[p]} recolor={row === 'after' ? recolor : null} />
                  : <div key={p} className="recolor-tile checker" />))}
              </div>
            </div>
          ))}
        </div>

        <section className="recolor-sec">
          <h4>{t('editor.recolor.presets')}</h4>
          <div className="recolor-presets">
            {PRESETS.map((p) => (
              <button key={p.key} type="button" className={`ed-chipbtn ${same(recolor, p.value) ? 'on' : ''}`} aria-pressed={same(recolor, p.value)}
                onClick={() => setRecolor(p.value)}>{t(`editor.recolor.p_${p.key}`)}</button>
            ))}
          </div>
        </section>

        <section className="recolor-sec">
          <h4>{t('editor.recolor.manual')}</h4>
          <Slider title={t('editor.recolor.hueTitle')} desc={t('editor.recolor.hueDesc')} value={recolor.hue} range={HUE_RANGE} track={TRACKS.hue}
            display={`${sgn(recolor.hue)}°`} minLabel="−180°" maxLabel="+180°" zero={t('editor.recolor.zero')} onChange={set('hue')} />
          <div className="recolor-swatches">
            <span>{t('editor.recolor.example')}</span>
            {swatches.map((s, i) => (
              <span key={i} className="recolor-pair"><i style={{ background: s.from }} /><b>→</b><i style={{ background: s.to }} /></span>
            ))}
          </div>
          <Slider title={t('editor.recolor.satTitle')} desc={t('editor.recolor.satDesc')} value={recolor.sat} range={SAT_RANGE} track={TRACKS.sat}
            display={`${sgn(recolor.sat)}%`} minLabel={t('editor.recolor.satMin')} maxLabel={t('editor.recolor.satMax')} zero={t('editor.recolor.zero')} onChange={set('sat')} />
          <Slider title={t('editor.recolor.lightTitle')} desc={t('editor.recolor.lightDesc')} value={recolor.light} range={LIGHT_RANGE} track={TRACKS.light}
            display={`${sgn(recolor.light)}%`} minLabel={t('editor.recolor.lightMin')} maxLabel={t('editor.recolor.lightMax')} zero={t('editor.recolor.zero')} onChange={set('light')} />
        </section>

        {cats.length > 1 && (
          <section className="recolor-sec">
            <h4>{t('editor.recolor.scope')}</h4>
            <p className="recolor-desc">{t('editor.recolor.scopeHint')}</p>
            <div className="recolor-cats">
              {cats.map(([c, n]) => (
                <button key={c} type="button" className={`ed-chipbtn ${off.has(c) ? '' : 'on'}`} aria-pressed={!off.has(c)} onClick={() => toggle(c)}>
                  {catLabel(c)} · {n}
                </button>
              ))}
            </div>
          </section>
        )}

        <div className="recolor-foot">
          <p className="recolor-summary">{isIdentity(recolor) ? t('editor.recolor.idle') : t('editor.recolor.summary', { n: chosen.length, m: entries.length })}</p>
          <div className="recolor-actions">
            <button className="btn btn-ghost" onClick={() => setRecolor(NO_RECOLOR)} disabled={isIdentity(recolor) || busy}><RotateCcw /> {t('editor.recolor.reset')}</button>
            <span className="grow" />
            <button className="btn btn-primary" onClick={apply} disabled={!canApply}>
              {busy ? <Loader2 className="spin" /> : pro ? <PaletteIcon /> : <Crown className="gold-ico" />}
              {busy ? t('editor.recolor.applying') : `${t('editor.recolor.apply')} · ${t.p('plural.textures', chosen.length)}`}
            </button>
          </div>
          <p className="hint recolor-note">{pro ? t('editor.recolor.undoNote') : t('editor.recolor.proNote')}</p>
        </div>
      </div>
    </Modal>
  );
}
