import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Copy, Eye, EyeOff, KeyRound, Loader2, Mail, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { Modal } from './Modal';
import { toast } from './Toast';
import { LegalLink, SupportLinks } from './Legal';
import { authApi, AuthError, isAdmin, PASSWORD_MAX, useAuth } from '../lib/auth';
import { LEGAL_VERSION } from '../lib/legal';
import { galleryApi } from '../lib/gallery';
import { usePacks } from '../lib/packs';
import { useT } from '../i18n';
import './AccountSettings.css';

/** Блок в профиле: согласия, документы, поддержка, админка, удаление аккаунта */
export function AccountSettings() {
  const t = useT();
  const user = useAuth((s) => s.user)!;
  const consent = useAuth((s) => s.consent);
  const navigate = useNavigate();
  const [confirmDel, setConfirmDel] = useState(false);
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [recOpen, setRecOpen] = useState(false);
  const [recPassword, setRecPassword] = useState('');
  const [recShow, setRecShow] = useState(false);
  const [recErr, setRecErr] = useState('');
  const [recBusy, setRecBusy] = useState(false);
  const [recCodes, setRecCodes] = useState<string[] | null>(null);
  const [recCopied, setRecCopied] = useState(false);

  async function toggleMarketing(v: boolean) {
    await consent({ marketing: v });
    toast(v ? t('account.marketingOn') : t('account.marketingOff'));
  }

  function closeRecovery() {
    setRecOpen(false); setRecPassword(''); setRecErr(''); setRecCodes(null); setRecCopied(false);
  }

  async function generateCodes(e: FormEvent) {
    e.preventDefault();
    setRecBusy(true); setRecErr('');
    try {
      const codes = await authApi.generateRecoveryCodes(user.id, recPassword);
      setRecCodes(codes);
      toast(t('account.recoveryGenerated'));
    } catch (ex) {
      const a = ex instanceof AuthError ? ex : null;
      setRecErr(t(`auth.errors.${a?.code ?? 'generic'}`, { s: a?.wait ?? 0 }));
      setRecPassword('');
    } finally { setRecBusy(false); }
  }

  function copyCodes() {
    if (!recCodes) return;
    navigator.clipboard.writeText(recCodes.join('\n')).then(() => {
      setRecCopied(true);
      toast(t('account.recoveryCopied'));
    });
  }

  async function del(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      await galleryApi.removeUser(user.id);
      await usePacks.getState().wipe();
      await authApi.deleteAccount(user.id, password);
      useAuth.getState().setUser(null);
      toast(t('account.deleted'));
      navigate('/');
    } catch (ex) {
      const a = ex instanceof AuthError ? ex : null;
      setErr(t(`auth.errors.${a?.code ?? 'generic'}`, { s: a?.wait ?? 0 }));
      setPassword('');
    } finally { setBusy(false); }
  }

  return (
    <section className="account-settings panel notch">
      <h2 className="h-pixel">{t('account.title')}</h2>

      <div className="account-row">
        <div>
          <b><Mail className="inline-ico" /> {t('account.marketing')}</b>
          <p className="faint">{t('account.marketingHint')}</p>
        </div>
        <label className="switch-label">
          <input type="checkbox" checked={user.consent.marketing} onChange={(e) => toggleMarketing(e.target.checked)} aria-label={t('account.marketing')} />
          <span className="switch" aria-hidden><i /></span>
        </label>
      </div>

      <div className="account-row">
        <div>
          <b><ShieldCheck className="inline-ico" /> {t('account.legal')}</b>
          <p className="faint">{t('account.legalHint', { date: new Date(LEGAL_VERSION).toLocaleDateString(t.locale) })}</p>
        </div>
        <nav className="account-doc-links">
          <LegalLink doc="terms" /> <LegalLink doc="privacy" /> <LegalLink doc="refund" /> <LegalLink doc="cookies" />
        </nav>
      </div>

      <div className="account-row">
        <div>
          <b><KeyRound className="inline-ico" /> {t('account.recovery')}</b>
          <p className="faint">{t('account.recoveryHint')}</p>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={() => setRecOpen(true)}>{t('account.recoveryBtn')}</button>
      </div>

      {isAdmin(user) && (
        <div className="account-row">
          <div>
            <b><ShieldAlert className="inline-ico" /> {t('account.admin')}</b>
            <p className="faint">{t('account.adminHint')}</p>
          </div>
          <button className="btn btn-lapis btn-sm" onClick={() => navigate('/admin')}>{t('account.adminOpen')}</button>
        </div>
      )}

      <div className="account-row">
        <div>
          <b>{t('legal.support')}</b>
          <p className="faint">{t('account.supportHint')}</p>
        </div>
      </div>
      <SupportLinks />

      <div className="account-row danger">
        <div>
          <b><Trash2 className="inline-ico" /> {t('account.delete')}</b>
          <p className="faint">{t('account.deleteHint')}</p>
        </div>
        <button className="btn btn-danger btn-sm" onClick={() => setConfirmDel(true)}>{t('account.deleteBtn')}</button>
      </div>

      <Modal open={confirmDel} onClose={() => { setConfirmDel(false); setPassword(''); setErr(''); }} width={440} title={t('account.deleteTitle')}>
        <form onSubmit={del}>
          <p className="muted" style={{ marginTop: 0 }}>{t('account.deleteText')}</p>
          <label className="field">
            <span>{t('auth.password')}</span>
            <div className="pw-wrap">
              <input className="input" type={show ? 'text' : 'password'} value={password} autoFocus maxLength={PASSWORD_MAX}
                autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} aria-invalid={!!err} />
              <button type="button" className="pw-eye" onClick={() => setShow(!show)} aria-label={show ? t('auth.hide') : t('auth.show')}>
                {show ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {err && <span className="err">{err}</span>}
          </label>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 20 }}>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmDel(false)}>{t('common.cancel')}</button>
            <button type="submit" className="btn btn-danger" disabled={busy || !password}>
              {busy ? <Loader2 className="spin" /> : <Trash2 />} {t('account.deleteConfirm')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={recOpen} onClose={closeRecovery} width={440}
        title={recCodes ? t('account.recoveryDoneTitle') : t('account.recoveryTitle')}>
        {recCodes ? (
          <>
            <p className="muted" style={{ marginTop: 0 }}>{t('account.recoveryDoneText')}</p>
            <ul className="recovery-codes">
              {recCodes.map((c) => <li key={c}><code>{c}</code></li>)}
            </ul>
            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 20 }}>
              <button type="button" className="btn btn-ghost" onClick={copyCodes}>
                {recCopied ? <Check /> : <Copy />} {t('account.recoveryCopy')}
              </button>
              <button type="button" className="btn btn-primary" onClick={closeRecovery}>{t('account.recoveryDoneOk')}</button>
            </div>
          </>
        ) : (
          <form onSubmit={generateCodes}>
            <p className="muted" style={{ marginTop: 0 }}>{t('account.recoveryText')}</p>
            <label className="field">
              <span>{t('auth.password')}</span>
              <div className="pw-wrap">
                <input className="input" type={recShow ? 'text' : 'password'} value={recPassword} autoFocus maxLength={PASSWORD_MAX}
                  autoComplete="current-password" onChange={(e) => setRecPassword(e.target.value)} aria-invalid={!!recErr} />
                <button type="button" className="pw-eye" onClick={() => setRecShow(!recShow)} aria-label={recShow ? t('auth.hide') : t('auth.show')}>
                  {recShow ? <EyeOff /> : <Eye />}
                </button>
              </div>
              {recErr && <span className="err">{recErr}</span>}
            </label>
            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 20 }}>
              <button type="button" className="btn btn-ghost" onClick={closeRecovery}>{t('common.cancel')}</button>
              <button type="submit" className="btn btn-primary" disabled={recBusy || !recPassword}>
                {recBusy ? <Loader2 className="spin" /> : <KeyRound />} {t('account.recoveryConfirm')}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}
