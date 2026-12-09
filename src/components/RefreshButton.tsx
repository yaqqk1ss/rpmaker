import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { toast } from './Toast';
import { useT } from '../i18n';

export function RefreshButton({ onRefresh, className = '' }: { onRefresh(): Promise<unknown> | void; className?: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  async function go() {
    if (busy) return;
    setBusy(true);
    try { await onRefresh(); }
    catch { toast(t('common.refreshFail'), 'err'); }
    finally { setBusy(false); }
  }
  return (
    <button type="button" className={`btn btn-ghost btn-icon btn-sm ${className}`} title={t('common.refresh')} aria-label={t('common.refresh')}
      disabled={busy} onClick={go}>
      <RefreshCw className={busy ? 'spin' : ''} />
    </button>
  );
}
