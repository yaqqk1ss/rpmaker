import { useEffect, useState } from 'react';
import { Minus, Square, Copy, X } from 'lucide-react';
import { bridge } from '../lib/platform';
import { Logo } from './Logo';
import { useT } from '../i18n';
import './TitleBar.css';

/** Собственная рамка окна (в exe системная рамка отключена) */
export function TitleBar() {
  const [max, setMax] = useState(false);
  const t = useT();
  useEffect(() => {
    if (!bridge) return;
    bridge.win.isMaximized().then(setMax);
    return bridge.win.onMaximized(setMax);
  }, []);

  return (
    <header className="titlebar">
      <div className="titlebar-brand"><Logo size={14} /></div>
      <div className="titlebar-drag" />
      {bridge && (
        <div className="titlebar-ctrls">
          <button aria-label={t('win.minimize')} onClick={() => bridge!.win.minimize()}><Minus /></button>
          <button aria-label={max ? t('win.restore') : t('win.maximize')} onClick={() => bridge!.win.toggleMaximize()}>
            {max ? <Copy style={{ transform: 'scaleX(-1)' }} /> : <Square />}
          </button>
          <button className="close" aria-label={t('win.close')} onClick={() => bridge!.win.close()}><X /></button>
        </div>
      )}
    </header>
  );
}
