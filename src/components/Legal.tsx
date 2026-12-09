import { ReactNode, useState } from 'react';
import { create } from 'zustand';
import { AnimatePresence, motion } from 'framer-motion';
import { Cookie, Mail, Send, ShieldCheck, LifeBuoy } from 'lucide-react';
import { Modal } from './Modal';
import { toast } from './Toast';
import { LEGAL_DOCS, LEGAL_VERSION, LegalDoc, SUPPORT } from '../lib/legal';
import { DAILY_LIMIT, needsTerms, PRO_PRICE, RESET_PRICE, useAuth } from '../lib/auth';
import { eur, PAYOUT_MIN_CENTS } from '../lib/partner';
import { legalRu } from '../legal/ru';
import { legalUk } from '../legal/uk';
import { legalEn } from '../legal/en';
import { useT } from '../i18n';
import './Legal.css';

const TEXTS = { ru: legalRu, uk: legalUk, en: legalEn };

/** Подстановка контактов и цен в тексты документов */
function fill(s: string) {
  return s
    .replaceAll('{telegram}', SUPPORT.telegram).replaceAll('{email}', SUPPORT.email)
    .replaceAll('{pro}', PRO_PRICE).replaceAll('{reset}', RESET_PRICE)
    .replaceAll('{minPayout}', eur(PAYOUT_MIN_CENTS))
    .replaceAll('{free}', String(DAILY_LIMIT.free)).replaceAll('{proLimit}', String(DAILY_LIMIT.pro));
}

/* ============================================================
   Согласие на cookie (локальное хранилище). Необходимые — всегда.
   ============================================================ */
const COOKIE_KEY = 'rpm.cookies';
export interface CookieConsent { analytics: boolean; at: number; version: string }
function readCookies(): CookieConsent | null {
  try {
    const c = JSON.parse(localStorage.getItem(COOKIE_KEY) || 'null');
    return c && c.version === LEGAL_VERSION ? c : null;
  } catch { return null; }
}

interface LegalState {
  doc: LegalDoc | null;
  cookiesOpen: boolean;
  cookies: CookieConsent | null;
  open(doc: LegalDoc): void;
  openCookies(): void;
  close(): void;
  setCookies(analytics: boolean): void;
}
export const useLegal = create<LegalState>((set) => ({
  doc: null,
  cookiesOpen: false,
  cookies: readCookies(),
  open: (doc) => set({ doc }),
  openCookies: () => set({ cookiesOpen: true }),
  close: () => set({ doc: null, cookiesOpen: false }),
  setCookies(analytics) {
    const c = { analytics, at: Date.now(), version: LEGAL_VERSION };
    localStorage.setItem(COOKIE_KEY, JSON.stringify(c));
    set({ cookies: c, cookiesOpen: false });
  },
}));

/** Ссылка на документ — открывает его поверх всего (работает и внутри других окон) */
export function LegalLink({ doc, children }: { doc: LegalDoc; children?: ReactNode }) {
  const t = useT();
  return (
    <button type="button" className="link-btn" onClick={(e) => { e.preventDefault(); useLegal.getState().open(doc); }}>
      {children ?? t(`consent.link.${doc}`)}
    </button>
  );
}

/** Контакты поддержки */
export function SupportLinks({ compact = false }: { compact?: boolean }) {
  const t = useT();
  return (
    <div className={`support-links ${compact ? 'compact' : ''}`}>
      <a href={SUPPORT.telegramUrl} target="_blank" rel="noopener noreferrer" className="support-link">
        <Send /> <span><b>Telegram</b> @{SUPPORT.telegram}</span>
      </a>
      <a href={`mailto:${SUPPORT.email}`} className="support-link">
        <Mail /> <span><b>{t('legal.email')}</b> {SUPPORT.email}</span>
      </a>
    </div>
  );
}

/** Окно с документами (вкладки) */
export function LegalViewer() {
  const t = useT();
  const doc = useLegal((s) => s.doc);
  const texts = TEXTS[t.lang];
  const d = doc ? texts[doc] : null;
  return (
    <Modal open={!!doc} onClose={() => useLegal.getState().close()} width={780} title={d?.title}>
      {doc && d && (
        <div className="legal">
          <div className="legal-tabs" role="tablist">
            {LEGAL_DOCS.map((k) => (
              <button key={k} role="tab" aria-selected={k === doc} className={k === doc ? 'on' : ''} onClick={() => useLegal.getState().open(k)}>
                {texts[k].title}
              </button>
            ))}
          </div>
          <AnimatePresence mode="wait">
            <motion.article key={doc} className="legal-body" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              <p className="faint legal-date">{t('legal.updated', { date: new Date(LEGAL_VERSION).toLocaleDateString(t.locale) })}</p>
              <p className="legal-intro">{fill(d.intro)}</p>
              {d.sections.map((s) => (
                <section key={s.h}>
                  <h3>{s.h}</h3>
                  {s.p.some((x) => x.startsWith('• ')) ? (
                    <>
                      {s.p.filter((x) => !x.startsWith('• ')).map((x) => <p key={x}>{fill(x)}</p>)}
                      <ul>{s.p.filter((x) => x.startsWith('• ')).map((x) => <li key={x}>{fill(x.slice(2))}</li>)}</ul>
                    </>
                  ) : s.p.map((x) => <p key={x}>{fill(x)}</p>)}
                </section>
              ))}
            </motion.article>
          </AnimatePresence>
          <div className="legal-support">
            <h4><LifeBuoy /> {t('legal.support')}</h4>
            <SupportLinks compact />
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Баннер cookie при первом запуске + окно настроек */
export function CookieBanner() {
  const t = useT();
  const cookies = useLegal((s) => s.cookies);
  const open = useLegal((s) => s.cookiesOpen);
  const [analytics, setAnalytics] = useState(cookies?.analytics ?? false);
  const save = (a: boolean) => { useLegal.getState().setCookies(a); toast(t('cookies.saved')); };

  return (
    <>
      <AnimatePresence>
        {!cookies && !open && (
          <motion.div className="cookie-banner panel notch" role="region" aria-label={t('cookies.title')}
            initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }} transition={{ type: 'spring', stiffness: 320, damping: 30 }}>
            <Cookie className="cookie-ico" />
            <div className="cookie-text">
              <b>{t('cookies.title')}</b>
              <p>{t('cookies.text')} <LegalLink doc="cookies">{t('cookies.more')}</LegalLink></p>
            </div>
            <div className="cookie-actions">
              <button className="btn btn-ghost btn-sm" onClick={() => useLegal.getState().openCookies()}>{t('cookies.settings')}</button>
              <button className="btn btn-ghost btn-sm" onClick={() => save(false)}>{t('cookies.necessary')}</button>
              <button className="btn btn-primary btn-sm" onClick={() => save(true)}>{t('cookies.all')}</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Modal open={open} onClose={() => useLegal.getState().close()} width={500} title={t('cookies.settingsTitle')}>
        <div className="cookie-settings">
          <label className="cookie-opt">
            <span><b>{t('cookies.necessaryName')}</b><i>{t('cookies.necessaryHint')}</i></span>
            <input type="checkbox" checked disabled aria-label={t('cookies.necessaryName')} />
          </label>
          <label className="cookie-opt">
            <span><b>{t('cookies.analyticsName')}</b><i>{t('cookies.analyticsHint')}</i></span>
            <input type="checkbox" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} aria-label={t('cookies.analyticsName')} />
          </label>
          <p className="faint">{t('cookies.adsNone')} <LegalLink doc="cookies">{t('cookies.more')}</LegalLink></p>
          <div className="cookie-settings-foot">
            <button className="btn btn-ghost" onClick={() => save(false)}>{t('cookies.necessary')}</button>
            <button className="btn btn-primary" onClick={() => save(analytics)}>{t('cookies.save')}</button>
          </div>
        </div>
      </Modal>
    </>
  );
}

/** Если вышла новая версия документов (или аккаунт создан до них) — принять, иначе выйти */
export function TermsGate() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const [ok, setOk] = useState(false);
  const show = needsTerms(user);
  return (
    <Modal open={show} onClose={() => {}} closable={false} width={480} title={t('gate.title')}>
      <div className="gate">
        <ShieldCheck className="gate-ico" />
        <p className="muted">{t('gate.text')}</p>
        <label className="check">
          <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
          <span>{t('consent.termsA')} <LegalLink doc="terms" /> {t('consent.and')} <LegalLink doc="privacy" />{t('consent.termsB')}</span>
        </label>
        <div className="gate-foot">
          <button className="btn btn-ghost" onClick={() => useAuth.getState().logout()}>{t('gate.logout')}</button>
          <button className="btn btn-primary" disabled={!ok} onClick={async () => { await useAuth.getState().consent({ terms: true }); toast(t('gate.done')); }}>
            {t('gate.accept')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Подвал: документы, cookie, поддержка */
export function AppFooter() {
  const t = useT();
  return (
    <footer className="app-foot">
      <nav aria-label={t('legal.docs')}>
        {LEGAL_DOCS.map((d) => <LegalLink key={d} doc={d}>{t(`legal.names.${d}`)}</LegalLink>)}
        <button type="button" className="link-btn" onClick={() => useLegal.getState().openCookies()}>{t('legal.cookieSettings')}</button>
      </nav>
      <div className="app-foot-support">
        <span className="faint">{t('legal.support')}:</span>
        <a href={SUPPORT.telegramUrl} target="_blank" rel="noopener noreferrer">Telegram @{SUPPORT.telegram}</a>
        <a href={`mailto:${SUPPORT.email}`}>{SUPPORT.email}</a>
      </div>
      <p className="faint app-foot-note">{t('landing.footer')}</p>
    </footer>
  );
}
