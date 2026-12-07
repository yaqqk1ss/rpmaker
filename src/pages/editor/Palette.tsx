import { useMemo, useState, useEffect } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { RGBA, rgbaCss, uniqueColors, useEditor } from './store';
import { hexToRgba, rgbaToHex } from '../../lib/textures';
import { useT } from '../../i18n';

// Базовая палитра: земля, камень, растения, руды, акценты
const PRESET = [
  '#000000', '#1c1c22', '#3b3b44', '#5c5c66', '#7d7d7d', '#a3a3a3', '#cfcfcf', '#ffffff',
  '#3a2414', '#5e3d22', '#8b5e3c', '#a27352', '#c49a6c', '#dccf9c', '#e8dfb4', '#f4ecd0',
  '#1f4a1c', '#2f7d28', '#4caf3e', '#5fd068', '#8ee58f', '#45611f', '#709538', '#a8c95b',
  '#0d3b38', '#1d8a84', '#4be3d6', '#b8fff6', '#1b2f7a', '#3149b8', '#5b7cff', '#a5b8ff',
  '#4a0d0f', '#a3121b', '#de2a2a', '#ff7a6b', '#7a3e00', '#d27a12', '#f4b740', '#ffe08a',
  '#2b1a3d', '#4a3672', '#8a5fd1', '#c9a8ff', '#5c1a3b', '#b0346d', '#f06aa5', '#ffc2dc',
];

export function Palette() {
  const t = useT();
  const primary = useEditor((s) => s.primary);
  const secondary = useEditor((s) => s.secondary);
  const recent = useEditor((s) => s.recent);
  const pixels = useEditor((s) => s.pixels);
  const rev = useEditor((s) => s.rev);
  const set = useEditor((s) => s.set);

  const hex = rgbaToHex(primary[0], primary[1], primary[2]);
  const [hexDraft, setHexDraft] = useState(hex);
  useEffect(() => setHexDraft(hex), [hex]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const textureColors = useMemo(() => (pixels ? uniqueColors(pixels, 40) : []), [pixels, rev]);

  const choose = (h: string, e?: React.MouseEvent) => {
    const c = hexToRgba(h, 255) as RGBA;
    if (e?.button === 2) set({ secondary: c });
    else set({ primary: [c[0], c[1], c[2], primary[3] || 255] });
  };

  const swatches = (list: string[], label: string) => (
    <div className="pal-group">
      <h4 className="pal-title">{label}</h4>
      <div className="swatches">
        {list.map((c) => (
          <button key={c} className={`swatch ${c === hex ? 'on' : ''}`} style={{ background: c }} title={c} aria-label={c}
            onClick={(e) => choose(c, e)} onContextMenu={(e) => { e.preventDefault(); choose(c, e); }} />
        ))}
      </div>
    </div>
  );

  return (
    <div className="palette">
      <div className="pal-current">
        <div className="pal-pair">
          <label className="pal-sec checker" title={t('editor.palette.secondaryTitle')}>
            <span style={{ background: rgbaCss(secondary) }} />
          </label>
          <label className="pal-pri checker" title={t('editor.palette.primaryTitle')}>
            <span style={{ background: rgbaCss(primary) }} />
            <input type="color" value={hex} onChange={(e) => choose(e.target.value)} aria-label={t('editor.palette.pickPrimary')} />
          </label>
          <button className="pal-swap" onClick={() => set({ primary: secondary, secondary: primary })} title={t('editor.palette.swap')} aria-label={t('editor.palette.swap')}>
            <ArrowLeftRight />
          </button>
        </div>
        <div className="pal-fields">
          <label className="field">
            <span>{t('editor.palette.hex')}</span>
            <input className="input input-sm" value={hexDraft} maxLength={7}
              onChange={(e) => {
                setHexDraft(e.target.value);
                if (/^#?[0-9a-f]{6}$/i.test(e.target.value)) choose(e.target.value.startsWith('#') ? e.target.value : '#' + e.target.value);
              }} />
          </label>
          <label className="field">
            <span>{t('editor.palette.opacity', { p: Math.round((primary[3] / 255) * 100) })}</span>
            <input type="range" min={0} max={255} value={primary[3]} className="range"
              onChange={(e) => set({ primary: [primary[0], primary[1], primary[2], +e.target.value] })} />
          </label>
        </div>
      </div>

      {textureColors.length > 0 && swatches(textureColors, t('editor.palette.textureColors'))}
      {recent.length > 0 && swatches(recent, t('editor.palette.recent'))}
      {swatches(PRESET, t('editor.palette.palette'))}
      <p className="pal-hint faint">{t('editor.palette.hint')}</p>
    </div>
  );
}
