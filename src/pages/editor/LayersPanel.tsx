import { useRef } from 'react';
import { ChevronDown, ChevronUp, Crown, Eye, EyeOff, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { loadPixels } from '../../lib/textures';
import { useEditor } from './store';
import { toast } from '../../components/Toast';
import { useT } from '../../i18n';

/** Слои (Pro): загрузить PNG поверх текущей текстуры, выбрать слой для рисования, порядок как в Фотошопе */
export function LayersPanel({ onChange, onNeedPro }: { onChange(): void; onNeedPro(): void }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const pro = user?.plan === 'pro';
  const path = useEditor((s) => s.path);
  const layers = useEditor((s) => s.layers);
  const activeLayerId = useEditor((s) => s.activeLayerId);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!path) return null;

  function openUpload() {
    if (!pro) { onNeedPro(); return; }
    fileRef.current?.click();
  }

  async function onFile(f?: File) {
    if (!f) return;
    try {
      const url = await new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result as string); fr.readAsDataURL(f); });
      const img = await loadPixels(url);
      const clamped = useEditor.getState().addLayer(f.name.replace(/\.[a-z0-9]+$/i, ''), img);
      onChange();
      toast(clamped ? t('editor.layers.clamped') : t('editor.layers.added'));
    } catch { toast(t('editor.layers.badFile'), 'err'); }
  }

  const label = (l: { id: string; name: string }) => (l.id === 'base' ? t('editor.layers.base') : l.name);

  return (
    <div className="layers-panel">
      <div className="field">
        <span>{t('editor.layers.title')} {!pro && <Crown className="gold-ico" aria-label="Pro" />}</span>
        <p className="hint">{t('editor.layers.hint')}</p>
      </div>

      {layers.length > 1 && (
        <div className="layer-list">
          {[...layers].reverse().map((l) => {
            const i = layers.findIndex((x) => x.id === l.id);
            return (
              <div key={l.id} className={`layer-row ${l.id === activeLayerId ? 'on' : ''}`} onClick={() => useEditor.getState().setActiveLayer(l.id)}>
                <button
                  className="layer-icobtn" title={t('editor.layers.visible')} aria-label={t('editor.layers.visible')}
                  onClick={(e) => { e.stopPropagation(); useEditor.getState().toggleLayerVisible(l.id); onChange(); }}
                >
                  {l.visible ? <Eye /> : <EyeOff />}
                </button>
                <span className="layer-name">{label(l)}</span>
                <button
                  className="layer-icobtn" disabled={i === layers.length - 1} title={t('editor.layers.up')} aria-label={t('editor.layers.up')}
                  onClick={(e) => { e.stopPropagation(); useEditor.getState().moveLayer(l.id, 'up'); onChange(); }}
                ><ChevronUp /></button>
                <button
                  className="layer-icobtn" disabled={i === 0} title={t('editor.layers.down')} aria-label={t('editor.layers.down')}
                  onClick={(e) => { e.stopPropagation(); useEditor.getState().moveLayer(l.id, 'down'); onChange(); }}
                ><ChevronDown /></button>
                <button
                  className="layer-icobtn" title={t('editor.layers.remove')} aria-label={t('editor.layers.remove')}
                  onClick={(e) => { e.stopPropagation(); useEditor.getState().removeLayer(l.id); onChange(); }}
                ><Trash2 /></button>
              </div>
            );
          })}
        </div>
      )}

      <button className="btn btn-ghost btn-sm btn-block" onClick={openUpload}>
        <Upload /> {t('editor.layers.add')} {!pro && <Crown className="gold-ico" />}
      </button>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
