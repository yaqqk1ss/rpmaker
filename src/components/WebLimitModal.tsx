import { Download } from 'lucide-react';
import { Modal } from './Modal';
import { goDownload } from '../lib/platform';
import { useWebGate } from '../lib/webGate';
import { useT } from '../i18n';

/** Показывается в веб-версии, когда единственный демо-пак уже создан */
export function WebLimitModal() {
  const t = useT();
  const open = useWebGate((s) => s.open);
  const hide = useWebGate((s) => s.hide);
  return (
    <Modal open={open} onClose={hide} width={460} title={t('webgate.title')}>
      <p className="muted" style={{ marginTop: 0 }}>{t('webgate.text')}</p>
      <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 20, flexWrap: 'wrap' }}>
        <button className="btn btn-ghost" onClick={hide}>{t('webgate.later')}</button>
        <button className="btn btn-primary" onClick={() => { goDownload(); hide(); }}><Download /> {t('landing.ctaDownload')}</button>
      </div>
    </Modal>
  );
}
