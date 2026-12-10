import { useState } from 'react';
import { CreditCard, Loader2, RefreshCw, RotateCcw } from 'lucide-react';
import { Modal } from './Modal';
import { toast } from './Toast';
import { useAuth } from '../lib/auth';
import { manageSubscription, openCustomerPortal, SubscriptionState } from '../lib/paddle';
import { useT, type T } from '../i18n';
import './SubscriptionModal.css';

const day = (t: T, iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric' }) : '—';

export function subscriptionLine(t: T, state: SubscriptionState | null): string {
  const sub = state?.subscription;
  if (!sub) return '';
  if (sub.status === 'canceled') return t('subscription.canceled');
  if (!sub.autoRenew) return t('subscription.endsOn', { date: day(t, sub.endsAt) });
  if (sub.status === 'past_due') return t('subscription.pastDue');
  return t('subscription.renewsOn', { date: day(t, sub.nextBilledAt) });
}

interface Props {
  open: boolean;
  state: SubscriptionState | null;
  failed: boolean;
  onClose(): void;
  onChange(state: SubscriptionState): void;
  onReload(): void;
}

export function SubscriptionModal({ open, state, failed, onClose, onChange, onReload }: Props) {
  const t = useT();
  const updateUser = useAuth((s) => s.update);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'cancel' | 'refund' | null>(null);

  const sub = state?.subscription;
  const refund = state?.refund;

  const close = () => { setConfirm(null); onClose(); };

  async function run(action: 'cancel' | 'resume' | 'refund') {
    if (busy) return;
    setBusy(action);
    try {
      const next = await manageSubscription(action);
      onChange(next);
      setConfirm(null);
      if (action === 'refund') {
        toast(t(next.cancelFailed ? 'subscription.cancelFailed' : 'subscription.refunded'), next.cancelFailed ? 'err' : 'ok');
        window.setTimeout(() => { updateUser({}).catch(() => {}); }, 5000);
      } else {
        toast(t(action === 'cancel' ? 'subscription.stopped' : 'subscription.resumed'));
      }
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      toast(t(code === 'refund_unavailable' ? 'subscription.refundUnavailable' : 'subscription.actionError'), 'err');
    } finally {
      setBusy(null);
    }
  }

  async function portal() {
    if (busy) return;
    setBusy('portal');
    try { await openCustomerPortal(); }
    catch (e) {
      const code = e instanceof Error ? e.message : '';
      toast(t(code === 'no_customer' ? 'profile.manageSubscriptionNoCustomer' : 'profile.manageSubscriptionError'), 'err');
    } finally {
      setBusy(null);
    }
  }

  const portalButton = (
    <button className="btn btn-ghost" disabled={!!busy} onClick={portal}>
      {busy === 'portal' ? <Loader2 className="spin" /> : <CreditCard />} {t('subscription.method')}
    </button>
  );

  return (
    <Modal open={open} onClose={close} width={460} title={t('profile.manageSubscription')}>
      {!state && !failed && <p className="sub-loading"><Loader2 className="spin" /></p>}

      {!state && failed && (
        <>
          <p className="muted sub-text">{t('subscription.loadError')}</p>
          <div className="sub-actions">
            <button className="btn btn-primary" onClick={onReload}><RefreshCw /> {t('common.retry')}</button>
            {portalButton}
          </div>
        </>
      )}

      {state && !sub && <p className="muted sub-text">{t('subscription.none')}</p>}

      {state && sub && (
        <>
          <p className="sub-status">{subscriptionLine(t, state)}</p>
          {refund?.done && <p className="muted sub-text">{t('subscription.refundDone')}</p>}

          {confirm ? (
            <>
              <p className="muted sub-text">{t(confirm === 'cancel' ? 'subscription.stopConfirm' : 'subscription.refundConfirm')}</p>
              <div className="sub-confirm">
                <button className="btn btn-ghost" disabled={!!busy} onClick={() => setConfirm(null)}>{t('common.cancel')}</button>
                <button className="btn btn-danger" disabled={!!busy} onClick={() => run(confirm)}>
                  {busy ? <Loader2 className="spin" /> : null} {t(confirm === 'cancel' ? 'subscription.stop' : 'subscription.refundConfirmButton')}
                </button>
              </div>
            </>
          ) : (
            <div className="sub-actions">
              {sub.status !== 'canceled' && sub.autoRenew && (
                <button className="btn btn-ghost" disabled={!!busy} onClick={() => setConfirm('cancel')}>{t('subscription.stop')}</button>
              )}
              {sub.status !== 'canceled' && !sub.autoRenew && !refund?.done && (
                <button className="btn btn-primary" disabled={!!busy} onClick={() => run('resume')}>
                  {busy === 'resume' ? <Loader2 className="spin" /> : <RefreshCw />} {t('subscription.resume')}
                </button>
              )}
              {portalButton}
              {refund?.eligible && (
                <>
                  <button className="btn btn-ghost" disabled={!!busy} onClick={() => setConfirm('refund')}><RotateCcw /> {t('subscription.refund')}</button>
                  <p className="faint sub-hint">{t('subscription.refundUntil', { date: day(t, refund.until) })}</p>
                </>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
