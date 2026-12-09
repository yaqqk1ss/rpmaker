import { FormEvent, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Eye, EyeOff, KeyRound, Loader2, MailCheck } from 'lucide-react';
import { Modal } from './Modal';
import { authApi, AuthError, NICK_MAX, NICK_MIN, PASSWORD_MIN, useAuth } from '../lib/auth';
import { toast } from './Toast';
import { cleanRef, clearRef, getRef } from '../lib/referral';
import { partnerApi } from '../lib/partner';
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
  const [ref, setRef] = useState(getRef);
  /** пришёл по партнёрской ссылке — код менять нельзя */
  const [refLocked, setRefLocked] = useState(() => !!getRef());
  const [refStale, setRefStale] = useState(false);
  const [err, setErr] = useState<{ field: string; code: string; wait: number } | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const setUser = useAuth((s) => s.setUser);

  const [resetMode, setResetMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetPw1, setResetPw1] = useState('');
  const [resetPw2, setResetPw2] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetErr, setResetErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setMode(initial); setErr(null); setPassword(''); setPendingEmail(null);
    setResetMode(false); setResetEmail(''); setResetCode(''); setResetPw1(''); setResetPw2(''); setResetErr('');
  }, [open, initial]);

  // код из ссылки закрепляем; если ссылка устарела (партнёра уже нет) — снимаем запрет и подсказываем
  useEffect(() => {
    if (!open) return;
    const r = getRef();
    setRef(r); setRefLocked(!!r); setRefStale(false);
    if (!r) return;
    let alive = true;
    partnerApi.codeExists(r).then((ok) => {
      if (!alive || ok) return;
      clearRef(); setRef(''); setRefLocked(false); setRefStale(true);
    }).catch(() => { /* нет сети — проверит сервер при отправке */ });
    return () => { alive = false; };
  }, [open]);

  async function submitReset(e: FormEvent) {
    e.preventDefault();
    if (resetPw1 !== resetPw2) { setResetErr(t('auth.mismatch')); return; }
    setResetBusy(true); setResetErr('');
    try {
      await authApi.resetPasswordWithCode(resetEmail, resetCode, resetPw1);
      toast(t('auth.resetDone'), 'ok');
      setResetMode(false); setMode('login'); setEmail(resetEmail); setPassword('');
    } catch (ex) {
      const a = ex instanceof AuthError ? ex : new AuthError('form', 'generic');
      setResetErr(t(`auth.errors.${a.code}`, { pw: PASSWORD_MIN }));
    } finally { setResetBusy(false); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      if (mode === 'login') {
        setUser(await authApi.login(email, password));
        onDone();
        return;
      }
      const u = await authApi.register(name, email, password, { terms, marketing, ref });
      clearRef(); // код из ссылки отработал — не тянем его в следующую регистрацию на этом устройстве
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

  if (resetMode) {
    return (
      <Modal open={open} onClose={onClose} width={440}>
        <button type="button" className="auth-back" onClick={() => setResetMode(false)}><ArrowLeft /> {t('auth.back')}</button>
        <h3 className="h-pixel" style={{ marginTop: 10 }}>{t('auth.resetTitle')}</h3>
        <p className="muted auth-sub">{t('auth.resetSub')}</p>
        <form onSubmit={submitReset} className="auth-form" noValidate>
          <label className="field">
            <span>{t('auth.email')}</span>
            <input className="input" type="email" value={resetEmail} onChange={(e) => setResetEmail(e.target.value)}
              autoComplete="email" maxLength={254} placeholder="you@mail.com" />
          </label>
          <label className="field">
            <span>{t('auth.resetCode')}</span>
            <input className="input" value={resetCode} onChange={(e) => setResetCode(e.target.value)}
              placeholder={t('auth.resetCodePh')} autoCapitalize="characters" />
          </label>
          <label className="field">
            <span>{t('auth.newPassword')}</span>
            <input className="input" type="password" value={resetPw1} onChange={(e) => setResetPw1(e.target.value)}
              autoComplete="new-password" maxLength={128} />
          </label>
          <label className="field">
            <span>{t('auth.newPasswordAgain')}</span>
            <input className="input" type="password" value={resetPw2} onChange={(e) => setResetPw2(e.target.value)}
              autoComplete="new-password" maxLength={128} />
          </label>
          {resetErr && <p className="err" role="alert">{resetErr}</p>}
          <button className="btn btn-primary btn-lg btn-block" disabled={resetBusy || !resetEmail || !resetCode || !resetPw1 || !resetPw2}>
            {resetBusy ? <Loader2 className="spin" /> : <KeyRound />} {t('auth.resetSubmit')}
          </button>
        </form>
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
          {mode === 'login' && (
            <button type="button" className="auth-forgot" onClick={() => { setResetEmail(email); setResetMode(true); }}>
              {t('auth.forgot')}
            </button>
          )}
        </label>
        {mode === 'register' && (
          <label className="field">
            <span>{t('auth.refCode')} <i className="faint">{t('estart.optional')}</i></span>
            <input className="input" value={ref} readOnly={refLocked} aria-readonly={refLocked} aria-invalid={!!fieldErr('ref')}
              onChange={(e) => setRef(cleanRef(e.target.value))}
              maxLength={32} placeholder={t('auth.refCodePh')} autoCapitalize="none" spellCheck={false} />
            {fieldErr('ref') ? <span className="err">{fieldErr('ref')}</span>
              : <span className="hint">{refLocked ? t('auth.refLocked') : refStale ? t('auth.refStale') : t('auth.refHint')}</span>}
          </label>
        )}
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
