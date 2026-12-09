import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Check, Copy, Loader2, LogOut, Wallet } from 'lucide-react';
import { Modal } from './Modal';
import { RefreshButton } from './RefreshButton';
import { LegalLink } from './Legal';
import { toast } from './Toast';
import { useAuth } from '../lib/auth';
import { copyText } from '../lib/clipboard';
import { eur, partnerApi, PartnerStats, Payout, PAYOUT_MIN_CENTS } from '../lib/partner';
import { refLink } from '../lib/referral';
import { ago, useT } from '../i18n';
import './Partner.css';

type Dialog = null | 'withdraw' | 'end';

/** Вкладка «Партнёрка» в профиле: ссылка, регистрации по ней, примерная выплата, вывод от 50 € и завершение партнёрства */
export function PartnerPanel() {
  const t = useT();
  const user = useAuth((s) => s.user)!;
  const [stats, setStats] = useState<PartnerStats | null>(null);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [failed, setFailed] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [contact, setContact] = useState('');
  const [agree, setAgree] = useState(false);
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
  const canWithdraw = !!stats && stats.availableCents >= PAYOUT_MIN_CENTS && !stats.closing;
  const closing = !!stats?.closing;
  const enough = !!stats && stats.availableCents >= PAYOUT_MIN_CENTS;

  const open = (d: Dialog) => { setContact(''); setAgree(false); setDialog(d); };
  const errText = (code: string) => t(
    code === 'bad_contact' ? 'partner.badContact' : code === 'below_minimum' ? 'partner.belowMin'
      : code === 'already_closing' ? 'partner.alreadyClosing' : code === 'has_balance' ? 'partner.hasBalance' : 'partner.requestFail',
  );

  /** Вывод (close = false) или «вывести и завершить» (close = true) */
  async function submitPayout(e: FormEvent, close: boolean) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await partnerApi.requestPayout(contact, close);
      toast(t(close ? 'partner.requestedClose' : 'partner.requested'), 'ok');
      setDialog(null);
      await load();
    } catch (ex) {
      const code = (ex as Error).message;
      toast(errText(code), 'err');
      if (code === 'below_minimum' || code === 'already_closing') load().catch(() => {});
    } finally { setBusy(false); }
  }

  /** Завершить сразу — только когда на балансе меньше минимума, накопленное сгорает */
  async function quit() {
    if (busy) return;
    setBusy(true);
    try {
      await partnerApi.quit();
      setDialog(null);
      toast(t('partner.ended'), 'info');
      await useAuth.getState().update({}); // пустой патч = перечитать профиль: вкладка и тег пропадут
    } catch (ex) {
      const code = (ex as Error).message;
      toast(errText(code), 'err');
      if (code === 'has_balance' || code === 'already_closing') load().catch(() => {});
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

  const termsCheck = (
    <label className="check">
      <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
      <span>{t('partner.agreeA')} <LegalLink doc="partner" />{t('partner.agreeB')}</span>
    </label>
  );

  return (
    <div className="partner">
      <div className="partner-head">
        <div>
          <h2 className="h-pixel">{t('partner.title')}</h2>
          <p className="muted">{t('partner.intro')} <LegalLink doc="partner">{t('partner.terms')}</LegalLink></p>
        </div>
        <RefreshButton onRefresh={load} />
      </div>

      {closing && (
        <div className="panel notch partner-card partner-closing" role="status">
          <b>{t('partner.closingTitle')}</b>
          <span className="muted">{t('partner.closingText')}</span>
        </div>
      )}

      <div className="panel notch partner-card">
        <span className="faint">{t('partner.linkLabel')}</span>
        <div className="partner-link">
          <input className="input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label={t('partner.linkLabel')} />
          <button className="btn btn-primary" disabled={!link} onClick={async () => {
            const ok = await copyText(link);
            toast(ok ? t('partner.copied') : t('partner.copyFail'), ok ? 'ok' : 'err');
          }}>
            <Copy /> {t('partner.copy')}
          </button>
        </div>
        <span className="faint">{t('partner.confirmedOnly')}</span>
      </div>

      <ul className="partner-stats">
        <li className="panel notch"><b className="h-pixel">{stats?.signups ?? '—'}</b><span>{t('partner.statSignups')}</span></li>
        <li className="panel notch"><b className="h-pixel">{stats?.pro ?? '—'}</b><span>{t('partner.statPro')}</span></li>
        <li className="panel notch"><b className="h-pixel">{stats ? `≈ ${eur(stats.earnedCents)}` : '—'}</b><span>{t('partner.statEarned')}</span></li>
        <li className="panel notch"><b className="h-pixel">{stats ? eur(stats.paidCents) : '—'}</b><span>{t('partner.statPaid')}</span></li>
        <li className="panel notch"><b className="h-pixel">{stats ? `≈ ${eur(stats.availableCents)}` : '—'}</b><span>{t('partner.statAvailable')}</span></li>
      </ul>
      {stats && <p className="faint partner-rates">{t('partner.rates', { signup: eur(stats.signupRateCents), pro: eur(stats.proRateCents) })}</p>}

      <div className="panel notch partner-card">
        {!!stats?.requestedCents && <span className="chip chip-gold" style={{ justifySelf: 'start' }}>{t('partner.inQueue', { amount: eur(stats.requestedCents) })}</span>}
        <div className="partner-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
        <div className="partner-withdraw">
          <span className="muted">{canWithdraw ? t('partner.canWithdraw') : closing ? t('partner.closingShort') : t('partner.minHint', { min: eur(PAYOUT_MIN_CENTS), left: eur(left) })}</span>
          <span className="partner-btns">
            <button className="btn btn-gold" disabled={!canWithdraw} onClick={() => open('withdraw')}><Wallet /> {t('partner.withdraw')}</button>
            <button className="btn btn-ghost danger-hover" disabled={!stats || closing} onClick={() => open('end')}><LogOut /> {t('partner.end')}</button>
          </span>
        </div>
      </div>

      <h3 className="h-pixel" style={{ fontSize: 16, margin: '24px 0 10px' }}>{t('partner.history')}</h3>
      {payouts.length === 0 ? <p className="muted">{t('partner.noHistory')}</p> : (
        <div className="panel notch partner-history">
          {payouts.map((p) => (
            <div key={p.id} className="partner-row">
              <b>{eur(p.amountCents)}</b>
              <span className="faint">{ago(p.createdAt, t)}</span>
              {p.closesPartnership && <span className="chip">{t('partner.withEnd')}</span>}
              {p.status === 'paid'
                ? <span className="chip chip-grass"><Check /> {t('partner.paid')}</span>
                : <span className="chip">{t('partner.pending')}</span>}
            </div>
          ))}
        </div>
      )}

      {/* ---- обычный вывод: партнёрство продолжается ---- */}
      <Modal open={dialog === 'withdraw'} onClose={() => setDialog(null)} title={t('partner.modalTitle')} width={460}>
        <form onSubmit={(e) => submitPayout(e, false)} className="auth-form" noValidate>
          <p className="muted" style={{ marginTop: 0 }}>{t('partner.modalText', { amount: eur(stats?.availableCents ?? 0) })}</p>
          <label className="field">
            <span>{t('partner.contact')}</span>
            <input className="input" value={contact} maxLength={200} onChange={(e) => setContact(e.target.value)} placeholder={t('partner.contactPh')} autoFocus />
          </label>
          {termsCheck}
          <div className="partner-modal-foot">
            <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)}>{t('common.cancel')}</button>
            <button className="btn btn-primary" disabled={busy || !agree || contact.trim().length < 3}>
              {busy ? <Loader2 className="spin" /> : <Wallet />} {t('partner.send')}
            </button>
          </div>
        </form>
      </Modal>

      {/* ---- завершение партнёрства ---- */}
      <Modal open={dialog === 'end'} onClose={() => setDialog(null)} title={t('partner.endTitle')} width={480}>
        {enough ? (
          <form onSubmit={(e) => submitPayout(e, true)} className="auth-form" noValidate>
            <p className="muted" style={{ marginTop: 0 }}>{t('partner.endWithdrawText', { amount: eur(stats?.availableCents ?? 0) })}</p>
            <label className="field">
              <span>{t('partner.contact')}</span>
              <input className="input" value={contact} maxLength={200} onChange={(e) => setContact(e.target.value)} placeholder={t('partner.contactPh')} autoFocus />
            </label>
            {termsCheck}
            <div className="partner-modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)}>{t('common.cancel')}</button>
              <button className="btn btn-danger" disabled={busy || !agree || contact.trim().length < 3}>
                {busy ? <Loader2 className="spin" /> : <LogOut />} {t('partner.withdrawAndEnd')}
              </button>
            </div>
          </form>
        ) : (
          <>
            <p className="muted" style={{ marginTop: 0 }}>{t('partner.endBurnText', { amount: eur(stats?.availableCents ?? 0), min: eur(PAYOUT_MIN_CENTS) })}</p>
            <div className="partner-modal-foot">
              <button className="btn btn-ghost" onClick={() => setDialog(null)}>{t('common.cancel')}</button>
              <button className="btn btn-danger" disabled={busy} onClick={quit}>
                {busy ? <Loader2 className="spin" /> : <LogOut />} {t('partner.endNow')}
              </button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
