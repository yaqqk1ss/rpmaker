import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Check, Copy, Loader2, Wallet } from 'lucide-react';
import { Modal } from './Modal';
import { RefreshButton } from './RefreshButton';
import { toast } from './Toast';
import { useAuth } from '../lib/auth';
import { eur, partnerApi, PartnerStats, Payout, PAYOUT_MIN_CENTS, RATE_PRO_EUR, RATE_SIGNUP_EUR } from '../lib/partner';
import { refLink } from '../lib/referral';
import { ago, useT } from '../i18n';
import './Partner.css';

/** Вкладка «Партнёрка» в профиле: ссылка, регистрации по ней, примерная выплата и вывод от 50 € */
export function PartnerPanel() {
  const t = useT();
  const user = useAuth((s) => s.user)!;
  const [stats, setStats] = useState<PartnerStats | null>(null);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [s, p] = await Promise.all([partnerApi.stats(), partnerApi.myPayouts(user.id)]);
      setStats(s); setPayouts(p);
    } catch (e) { setFailed(true); throw e; }
  }, [user.id]);
  useEffect(() => { load().catch(() => {}); }, [load]);

  const link = stats ? refLink(stats.code) : '';
  const left = stats ? Math.max(PAYOUT_MIN_CENTS - stats.availableCents, 0) : PAYOUT_MIN_CENTS;
  const pct = stats ? Math.min(100, Math.round((stats.availableCents / PAYOUT_MIN_CENTS) * 100)) : 0;
  const canWithdraw = !!stats && stats.availableCents >= PAYOUT_MIN_CENTS;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await partnerApi.requestPayout(contact);
      toast(t('partner.requested'), 'ok');
      setOpen(false); setContact('');
      await load();
    } catch (ex) {
      const code = (ex as Error).message;
      toast(t(code === 'bad_contact' ? 'partner.badContact' : code === 'below_minimum' ? 'partner.belowMin' : 'partner.requestFail'), 'err');
      if (code === 'below_minimum') load().catch(() => {});
    } finally { setBusy(false); }
  }

  if (failed && !stats) {
    return (
      <div className="panel notch partner-card">
        <p className="muted">{t('partner.loadFail')}</p>
        <RefreshButton onRefresh={load} />
      </div>
    );
  }

  return (
    <div className="partner">
      <div className="partner-head">
        <div>
          <h2 className="h-pixel">{t('partner.title')}</h2>
          <p className="muted">{t('partner.intro')}</p>
        </div>
        <RefreshButton onRefresh={load} />
      </div>

      <div className="panel notch partner-card">
        <span className="faint">{t('partner.linkLabel')}</span>
        <div className="partner-link">
          <input className="input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label={t('partner.linkLabel')} />
          <button className="btn btn-primary" disabled={!link} onClick={() => { navigator.clipboard?.writeText(link); toast(t('partner.copied')); }}>
            <Copy /> {t('partner.copy')}
          </button>
        </div>
        <span className="faint">{t('partner.confirmedOnly')}</span>
      </div>

      <ul className="partner-stats">
        <li className="panel notch"><b className="h-pixel">{stats?.signups ?? '—'}</b><span>{t('partner.statSignups')}</span></li>
        <li className="panel notch"><b className="h-pixel">{stats?.pro ?? '—'}</b><span>{t('partner.statPro')}</span></li>
        <li className="panel notch"><b className="h-pixel">{stats ? `≈ ${eur(stats.earnedCents)}` : '—'}</b><span>{t('partner.statEarned')}</span></li>
        <li className="panel notch"><b className="h-pixel">{stats ? `≈ ${eur(stats.availableCents)}` : '—'}</b><span>{t('partner.statAvailable')}</span></li>
      </ul>
      <p className="faint partner-rates">{t('partner.rates', { signup: RATE_SIGNUP_EUR, pro: RATE_PRO_EUR })}</p>

      <div className="panel notch partner-card">
        <div className="partner-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
        <div className="partner-withdraw">
          <span className="muted">{canWithdraw ? t('partner.canWithdraw') : t('partner.minHint', { min: eur(PAYOUT_MIN_CENTS), left: eur(left) })}</span>
          <button className="btn btn-gold" disabled={!canWithdraw} onClick={() => setOpen(true)}><Wallet /> {t('partner.withdraw')}</button>
        </div>
      </div>

      <h3 className="h-pixel" style={{ fontSize: 16, margin: '24px 0 10px' }}>{t('partner.history')}</h3>
      {payouts.length === 0 ? <p className="muted">{t('partner.noHistory')}</p> : (
        <div className="panel notch partner-history">
          {payouts.map((p) => (
            <div key={p.id} className="partner-row">
              <b>{eur(p.amountCents)}</b>
              <span className="faint">{ago(p.createdAt, t)}</span>
              {p.status === 'paid'
                ? <span className="chip chip-grass"><Check /> {t('partner.paid')}</span>
                : <span className="chip">{t('partner.pending')}</span>}
            </div>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={t('partner.modalTitle')} width={460}>
        <form onSubmit={submit} className="auth-form" noValidate>
          <p className="muted" style={{ marginTop: 0 }}>{t('partner.modalText', { amount: eur(stats?.availableCents ?? 0) })}</p>
          <label className="field">
            <span>{t('partner.contact')}</span>
            <input className="input" value={contact} maxLength={200} onChange={(e) => setContact(e.target.value)} placeholder={t('partner.contactPh')} autoFocus />
          </label>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</button>
            <button className="btn btn-primary" disabled={busy || contact.trim().length < 3}>
              {busy ? <Loader2 className="spin" /> : <Wallet />} {t('partner.send')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
