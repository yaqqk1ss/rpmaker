import { useMemo, useRef, useState } from 'react';
import { Download, ImagePlus, Trash2, Wand2, Loader2, Camera, Clock3, Check, X, Palette as PaletteIcon, Undo2, Crown, Film, ArrowRightLeft } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { MAX_SCREENSHOTS, Pack, usePacks } from '../../lib/packs';
import { readInvAnim } from '../../lib/invAnim';
import { formatFor, formatLabel, useVersions, versionGroup } from '../../lib/versions';
import { pixelsToDataURL, scaleDataURL } from '../../lib/textures';
import { compositeLayers, useEditor } from './store';
import { LogoMark } from '../../components/Logo';
import { LegalLink } from '../../components/Legal';
import { Lightbox } from '../../components/Lightbox';
import { toast } from '../../components/Toast';
import { useT } from '../../i18n';

function Screenshots({ pack }: { pack: Pack }) {
  const t = useT();
  const addScreenshot = usePacks((s) => s.addScreenshot);
  const removeScreenshot = usePacks((s) => s.removeScreenshot);
  const fileRef = useRef<HTMLInputElement>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const shots = pack.screenshots ?? [];

  async function add(f?: File) {
    if (!f || shots.length >= MAX_SCREENSHOTS) return;
    const url = await new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result as string); fr.readAsDataURL(f); });
    addScreenshot(pack.id, await scaleDataURL(url, 960));
    toast(t('editor.shots.added'));
  }

  return (
    <div className="field">
      <span>{t('editor.shots.title')}</span>
      <p className="hint">{t('editor.shots.hint')} <LegalLink doc="rules">{t('editor.shots.rulesLink')}</LegalLink></p>
      <div className="shots-grid">
        {shots.map((s) => (
          <div key={s.id} className="shot-card checker">
            <button type="button" className="shot-open" onClick={() => setLightbox(s.data)} aria-label={t('admin.viewFull')}>
              <img src={s.data} alt="" />
            </button>
            <span className={`shot-status ${s.status}`}>
              {s.status === 'approved' ? <Check /> : s.status === 'rejected' ? <X /> : <Clock3 />}
              {t(`editor.shots.status.${s.status}`)}
            </span>
            <button className="shot-remove" onClick={() => removeScreenshot(pack.id, s.id)} aria-label={t('common.delete')}><Trash2 /></button>
          </div>
        ))}
        {shots.length < MAX_SCREENSHOTS && (
          <button className="shot-add" onClick={() => fileRef.current?.click()}>
            <Camera /> {t('editor.shots.add')}
          </button>
        )}
      </div>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { add(e.target.files?.[0]); e.target.value = ''; }} />
      <Lightbox src={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}

interface PackPanelProps {
  pack: Pack;
  onExport(): void;
  exporting: boolean;
  onRecolor(): void;
  canUndoRecolor: boolean;
  onUndoRecolor(): void;
  onInvAnim(): void;
  onMigrate(): void;
  canUndoMigrate: boolean;
  onUndoMigrate(): void;
}

export function PackPanel({ pack, onExport, exporting, onRecolor, canUndoRecolor, onUndoRecolor, onInvAnim, onMigrate, canUndoMigrate, onUndoMigrate }: PackPanelProps) {
  const t = useT();
  const inv = useMemo(() => readInvAnim(pack.extra), [pack.extra]);
  const plan = useAuth((s) => s.user?.plan);
  const patch = usePacks((s) => s.patch);
  const versions = useVersions((s) => s.list);
  const fileRef = useRef<HTMLInputElement>(null);
  const pixels = useEditor((s) => s.pixels);
  const layers = useEditor((s) => s.layers);
  const n = Object.keys(pack.textures).length;

  async function setIconFromFile(f?: File) {
    if (!f) return;
    const url = await new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result as string); fr.readAsDataURL(f); });
    patch(pack.id, { icon: await scaleDataURL(url, 128) });
    toast(t('editor.packPanel.iconUpdated'));
  }

  async function iconFromTexture() {
    if (!pixels) return;
    const flat = layers.length > 1 ? compositeLayers(layers) : pixels;
    patch(pack.id, { icon: await scaleDataURL(pixelsToDataURL(flat), 128) });
    toast(t('editor.packPanel.iconFromTex'));
  }

  const groups = new Map<string, string[]>();
  versions.forEach((v) => groups.set(versionGroup(v), [...(groups.get(versionGroup(v)) ?? []), v]));

  return (
    <div className="pack-panel">
      <label className="field">
        <span>{t('editor.packPanel.name')}</span>
        <input className="input" value={pack.name} maxLength={40} onChange={(e) => patch(pack.id, { name: e.target.value })} />
      </label>
      <label className="field">
        <span>{t('editor.packPanel.desc')}</span>
        <textarea className="textarea" rows={3} maxLength={120} value={pack.description} placeholder={t('editor.packPanel.descPh')}
          onChange={(e) => patch(pack.id, { description: e.target.value })} />
        <span className="hint">{t('editor.packPanel.descHint', { n: pack.description.length })}</span>
      </label>
      <label className="field">
        <span>{t('editor.packPanel.version')}</span>
        <select className="select" value={pack.version} onChange={(e) => patch(pack.id, { version: e.target.value })}>
          {[...groups.entries()].map(([g, list]) => (
            <optgroup key={g} label={`${g}.x`}>
              {list.map((v) => <option key={v} value={v}>{v} · pack_format {formatLabel(formatFor(v))}</option>)}
            </optgroup>
          ))}
        </select>
      </label>

      <div className="field">
        <span>{t('editor.migrate.title')} {plan !== 'pro' && <Crown className="gold-ico" />}</span>
        <p className="hint">{t('editor.migrate.hint')}</p>
        <div className="icon-actions recolor-panel-actions">
          <button className="btn btn-ghost btn-sm" onClick={onMigrate} disabled={!n}><ArrowRightLeft /> {t('editor.migrate.open')}</button>
          {canUndoMigrate && <button className="btn btn-ghost btn-sm" onClick={onUndoMigrate}><Undo2 /> {t('editor.migrate.undo')}</button>}
        </div>
      </div>

      <div className="field">
        <span>{t('editor.packPanel.icon')}</span>
        <div className="icon-row">
          <div className="icon-box checker">
            {pack.icon ? <img src={pack.icon} alt={t('editor.packPanel.iconAlt')} /> : <LogoMark size={40} />}
          </div>
          <div className="icon-actions">
            <button className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}><ImagePlus /> {t('editor.packPanel.upload')}</button>
            <button className="btn btn-ghost btn-sm" onClick={iconFromTexture} disabled={!pixels}><Wand2 /> {t('editor.packPanel.fromTexture')}</button>
            {pack.icon && <button className="btn btn-ghost btn-sm danger-hover" onClick={() => patch(pack.id, { icon: undefined })}><Trash2 /> {t('editor.packPanel.removeIcon')}</button>}
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/*" hidden onChange={(e) => { setIconFromFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </div>

      <div className="field">
        <span>{t('editor.packPanel.inGame')}</span>
        <div className="mc-row">
          <div className="mc-row-icon">{pack.icon ? <img src={pack.icon} alt="" /> : <LogoMark size={36} />}</div>
          <div className="mc-row-text">
            <b>{pack.name || t('common.untitled')}</b>
            <span>{pack.description || pack.name || ' '}</span>
          </div>
        </div>
        <span className="hint">{t('editor.packPanel.formatHint', { f: formatLabel(formatFor(pack.version)), n: t.p('plural.textures', n) })}</span>
      </div>

      <div className="field">
        <span>{t('editor.recolor.title')} {plan !== 'pro' && <Crown className="gold-ico" />}</span>
        <p className="hint">{t('editor.recolor.hint')}</p>
        <div className="icon-actions recolor-panel-actions">
          <button className="btn btn-ghost btn-sm" onClick={onRecolor} disabled={!n}><PaletteIcon /> {t('editor.recolor.open')}</button>
          {canUndoRecolor && <button className="btn btn-ghost btn-sm" onClick={onUndoRecolor}><Undo2 /> {t('editor.recolor.undo')}</button>}
        </div>
      </div>

      <div className="field">
        <span>{t('editor.invAnim.title')}</span>
        <p className="hint">{t('editor.invAnim.hint')}</p>
        <div className="icon-actions recolor-panel-actions">
          <button className="btn btn-ghost btn-sm" onClick={onInvAnim}><Film /> {inv ? t('editor.invAnim.change') : t('editor.invAnim.open')}</button>
          {inv && <span className="chip">{t('editor.invAnim.status', { n: inv.frames })}</span>}
        </div>
      </div>

      <Screenshots pack={pack} />

      <button className="btn btn-primary btn-lg btn-block" onClick={onExport} disabled={exporting}>
        {exporting ? <Loader2 className="spin" /> : <Download />} {t('editor.packPanel.export')}
      </button>
    </div>
  );
}
