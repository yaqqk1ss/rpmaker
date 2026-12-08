import { FormEvent, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, EyeOff, Loader2, MailCheck } from 'lucide-react';
import { Modal } from './Modal';
import { authApi, AuthError, NICK_MAX, NICK_MIN, PASSWORD_MIN, useAuth } from '../lib/auth';
import { LegalLink } from './Legal';
import { useT } from '../i18n';
import './AuthModal.css';

type Mode = 'login' | 'register';

interface Props { open: boolean; mode: Mode; onClose(): void; onDone(): void }

export function AuthModal({ open, mode: initial, onClose, onDone }: Props) {
  const t = useT();
  const [mode, setMode] = useState<Mode>(initial);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [terms, setTerms] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [err, setErr] = useState<{ field: string; code: string; wait: number } | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const setUser = useAuth((s) => s.setUser);

  useEffect(() => { if (open) { setMode(initial); setErr(null); setPassword(''); setPendingEmail(null); } }, [open, initial]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      if (mode === 'login') {
        setUser(await authApi.login(email, password));
        onDone();
        return;
      }
      const u = await authApi.register(name, email, password, { terms, marketing });
      if (u === 'pendingConfirmation') { setPendingEmail(email); return; }
      setUser(u);
      onDone();
    } catch (ex) {
      const a = ex instanceof AuthError ? ex : new AuthError('form', 'generic');
      setErr({ field: a.field, code: a.code, wait: a.wait });
      setPassword('');
    } finally { setBusy(false); }
  }

  const fieldErr = (f: string) => (err?.field === f ? t(`auth.errors.${err.code}`, { s: err.wait, min: NICK_MIN, max: NICK_MAX, pw: PASSWORD_MIN }) : null);

  if (pendingEmail) {
    return (
      <Modal open={open} onClose={onClose} width={440}>
        <div className="auth-confirm">
          <MailCheck className="auth-confirm-ico" />
          <h3 className="h-pixel">{t('auth.confirmTitle')}</h3>
          <p className="muted">{t('auth.confirmText', { email: pendingEmail })}</p>
          <button className="btn btn-primary btn-lg btn-block" onClick={onClose}>{t('auth.confirmOk')}</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={onClose} width={440}>
      <div className="auth-tabs" role="tablist">
        {(['login', 'register'] as Mode[]).map((m) => (
          <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''}
            onClick={() => { setMode(m); setErr(null); }}>
            {mode === m && <motion.span layoutId="auth-tab" className="auth-tab-bg" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
            <span>{t(`auth.${m}`)}</span>
          </button>
        ))}
      </div>

      <p className="muted auth-sub">{mode === 'login' ? t('auth.loginSub') : t('auth.registerSub')}</p>

      <form onSubmit={submit} className="auth-form" noValidate>
        {mode === 'register' && (
          <label className="field">
            <span>{t('auth.nick')}</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname"
              placeholder="Steve" maxLength={NICK_MAX} aria-invalid={!!fieldErr('name')} />
            {fieldErr('name') ? <span className="err">{fieldErr('name')}</span>
              : <span className="hint">{t('auth.nickHint', { min: NICK_MIN, max: NICK_MAX })}</span>}
          </label>
        )}
        <label className="field">
          <span>{t('auth.email')}</span>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={254}
            placeholder="you@mail.com" aria-invalid={!!fieldErr('email')} />
          {fieldErr('email') && <span className="err">{fieldErr('email')}</span>}
        </label>
        <label className="field">
          <span>{t('auth.password')}</span>
          <div className="pw-wrap">
            <input className="input" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'} maxLength={128} aria-invalid={!!fieldErr('password')} />
            <button type="button" className="pw-eye" onClick={() => setShow(!show)} aria-label={show ? t('auth.hide') : t('auth.show')}>
              {show ? <EyeOff /> : <Eye />}
            </button>
          </div>
          {fieldErr('password') ? <span className="err">{fieldErr('password')}</span>
            : mode === 'register' && <span className="hint">{t('auth.pwHint', { pw: PASSWORD_MIN })}</span>}
        </label>
        {mode === 'register' && (
          <div className="consents">
            <label className="check">
              <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} required />
              <span>
                {t('consent.termsA')} <LegalLink doc="terms" /> {t('consent.and')} <LegalLink doc="privacy" />{t('consent.termsB')}
              </span>
            </label>
            <label className="check">
              <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
              <span>{t('consent.marketing')}</span>
            </label>
          </div>
        )}
        {fieldErr('form') && <p className="err" role="alert">{fieldErr('form')}</p>}

        <button className="btn btn-primary btn-lg btn-block" disabled={busy || (mode === 'register' && !terms)}>
          {busy && <Loader2 className="spin" />}
          {mode === 'login' ? t('auth.submitLogin') : t('auth.submitRegister')}
        </button>
      </form>
    </Modal>
  );
}
