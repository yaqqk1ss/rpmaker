import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Brush, Layers, PackageOpen, Download, Images, GitBranch, LogIn, Lock } from 'lucide-react';
import { Logo } from '../components/Logo';
import { PaintingCube } from '../components/PaintingCube';
import { AuthModal } from '../components/AuthModal';
import { Modal } from '../components/Modal';
import { PricingCards } from '../components/Pricing';
import { LangSwitch } from '../components/LangSwitch';
import { toast } from '../components/Toast';
import { useAuth } from '../lib/auth';
import { openCheckout } from '../lib/paddle';
import { isDesktop } from '../lib/platform';
import { OLDEST_VERSION, useVersions } from '../lib/versions';
import { useT } from '../i18n';
import './Landing.css';

const FEATURE_ICONS = [Brush, Layers, GitBranch, PackageOpen, Images, Download];
/** Публичный сайт (не внутри Electron) — только витрина: без входа, оформление тарифа ведёт к скачиванию.
 *  Отдельный ПУБЛИЧНЫЙ репозиторий только для релизов — основной rpmaker приватный (исходники не
 *  должны быть видны), а GitHub не даёт анонимно скачивать ассеты релизов из приватного репо.
 *  /latest/download/<файл> — стабильная ссылка на ассет последнего релиза (не меняется при обновлении
 *  версии), работает только если имя файла в каждом релизе совпадает — см. build.nsis.artifactName. */
const DOWNLOAD_URL = 'https://github.com/yaqqk1ss/rpmaker-releases/releases/latest/download/RPMaker-Setup.exe';
const goDownload = () => window.open(DOWNLOAD_URL, '_blank', 'noopener');

const rise = {
  hidden: { opacity: 0, y: 26 },
  show: (i = 0) => ({ opacity: 1, y: 0, transition: { delay: i * 0.07, duration: 0.5, ease: [0.22, 1, 0.36, 1] as const } }),
};

export function Landing() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const updateUser = useAuth((s) => s.update);
  const versions = useVersions((s) => s.list);
  const navigate = useNavigate();
  const [auth, setAuth] = useState<null | 'login' | 'register'>(null);
  /** цена, которую выбрали до входа — после входа сразу открываем её оплату */
  const [afterAuth, setAfterAuth] = useState<string | null>(null);
  const [confirmDowngrade, setConfirmDowngrade] = useState(false);

  useEffect(() => { useVersions.getState().load(); }, []);

  const newest = versions[0];
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  const features = t.raw<{ title: string; text: string }[]>('landing.features');
  const steps = t.raw<{ title: string; text: string }[]>('landing.steps');

  return (
    <div className="landing">
      <nav className="land-nav">
        <Logo size={16} />
        <div className="land-links">
          <a href="#features" onClick={(e) => { e.preventDefault(); scrollTo('features'); }}>{t('nav.features')}</a>
          <a href="#pricing" onClick={(e) => { e.preventDefault(); scrollTo('pricing'); }}>{t('nav.pricing')}</a>
          <a href="#/gallery" onClick={(e) => { e.preventDefault(); navigate('/gallery'); }}>{t('nav.gallery')}</a>
          <LangSwitch />
          {!isDesktop ? (
            <button className="btn btn-primary btn-sm" onClick={goDownload}><Download /> {t('landing.ctaDownload')}</button>
          ) : user ? (
            <button className="btn btn-primary btn-sm" onClick={() => navigate('/profile')}>{t('nav.myProfile')} <ArrowRight /></button>
          ) : (
            <button className="btn btn-ghost btn-sm" onClick={() => setAuth('login')}><LogIn /> {t('nav.login')}</button>
          )}
        </div>
      </nav>

      {/* ---------- Hero ---------- */}
      <section className="hero">
        <motion.div className="hero-copy" initial="hidden" animate="show" key={t.lang}>
          <motion.span className="chip chip-grass" variants={rise} custom={0}>
            <span className="blink" /> {t('landing.chip', { from: OLDEST_VERSION, to: newest })}
          </motion.span>
          <motion.p className="hero-hello h-pixel" variants={rise} custom={1}>
            {user ? t('landing.helloUser', { name: user.name }) : t('landing.helloGuest')}
          </motion.p>
          <motion.h1 className="h-pixel hero-title" variants={rise} custom={2}>
            {t('landing.h1a')}<br /><span className="hl">{t('landing.h1b')}</span><br />{t('landing.h1c')}
          </motion.h1>
          <motion.p className="hero-lead muted" variants={rise} custom={3}>{t('landing.lead')}</motion.p>
          <motion.div className="hero-cta" variants={rise} custom={4}>
            {!isDesktop ? (
              <button className="btn btn-primary btn-lg" onClick={goDownload}><Download /> {t('landing.ctaDownload')}</button>
            ) : (
              <button className="btn btn-primary btn-lg" onClick={() => (user ? navigate('/profile') : setAuth('register'))}>
                {user ? t('landing.ctaOpen') : t('landing.ctaStart')} <ArrowRight />
              </button>
            )}
            <button className="btn btn-ghost btn-lg" onClick={() => navigate('/gallery')}>{t('landing.ctaGallery')}</button>
          </motion.div>
          <motion.ul className="hero-facts" variants={rise} custom={5}>
            <li><b className="h-pixel">{versions.length}</b><span>{t('landing.factVersions')}</span></li>
            <li><b className="h-pixel">~4000</b><span>{t('landing.factTextures')}</span></li>
            <li><b className="h-pixel">{t('landing.factExportVal')}</b><span>{t('landing.factExport')}</span></li>
          </motion.ul>
        </motion.div>
        <motion.div className="hero-art" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.2, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}>
          <PaintingCube size={230} />
          <div className="hero-art-caption">
            <span className="kbd">B</span> {t('landing.hintBrush')} <span className="kbd">G</span> {t('landing.hintFill')} <span className="kbd">I</span> {t('landing.hintPicker')}
          </div>
        </motion.div>
      </section>

      {/* ---------- Возможности ---------- */}
      <section id="features" className="land-section">
        <motion.h2 className="h-pixel sec-title" initial="hidden" whileInView="show" viewport={{ once: true }} variants={rise}>
          {t('landing.featuresTitle')}
        </motion.h2>
        <div className="features">
          {features.map((f, i) => {
            const Icon = FEATURE_ICONS[i];
            return (
              <motion.article key={i} className="feature notch" variants={rise} custom={i}
                initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.4 }}>
                <span className="feature-ico"><Icon /></span>
                <h3 className="h-pixel">{f.title}</h3>
                <p className="muted">{f.text.replace('{from}', OLDEST_VERSION).replace('{to}', newest)}</p>
              </motion.article>
            );
          })}
        </div>
      </section>

      {/* ---------- Как это работает ---------- */}
      <section className="land-section">
        <h2 className="h-pixel sec-title">{t('landing.stepsTitle')}</h2>
        <ol className="steps">
          {steps.map((s, i) => (
            <motion.li key={i} variants={rise} custom={i} initial="hidden" whileInView="show" viewport={{ once: true }}>
              <span className="h-logo step-n">0{i + 1}</span>
              <div><h3 className="h-pixel">{s.title}</h3><p className="muted">{s.text}</p></div>
            </motion.li>
          ))}
        </ol>
      </section>

      {/* ---------- Тарифы ---------- */}
      <section id="pricing" className="land-section">
        <h2 className="h-pixel sec-title">{t('landing.pricingTitle')}</h2>
        <p className="muted sec-sub">{t('landing.pricingSub')}</p>
        <PricingCards current={user?.plan}
          onNeedAuth={(priceId) => {
            // на публичном сайте входа нет вообще — оформление тарифа начинается со скачивания приложения
            if (!isDesktop) { goDownload(); return; }
            setAfterAuth(priceId); setAuth('register');
          }}
          onChooseFree={async () => {
            if (!isDesktop) { goDownload(); return; }
            if (!user) { setAfterAuth(null); setAuth('register'); return; }
            if (user.plan === 'free') return;
            // понижение с Pro до Free — не делаем молча, это реальная потеря возможностей
            setConfirmDowngrade(true);
          }} />
      </section>

      <Modal open={confirmDowngrade} onClose={() => setConfirmDowngrade(false)} title={t('pricing.downgradeTitle')} width={420}>
        <p className="muted" style={{ marginTop: 0 }}>{t('pricing.downgradeText')}</p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 20 }}>
          <button className="btn btn-ghost" onClick={() => setConfirmDowngrade(false)}>{t('common.cancel')}</button>
          <button className="btn btn-danger" onClick={async () => {
            setConfirmDowngrade(false);
            await updateUser({ plan: 'free' });
            toast(t('pricing.changed'));
          }}>{t('pricing.downgradeConfirm')}</button>
        </div>
      </Modal>

      {/* ---------- Финальный призыв ---------- */}
      {!user && (
        <section className="land-section">
          <motion.div className="final-cta notch" initial={{ opacity: 0, scale: 0.97 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }}>
            <Lock />
            <div>
              <h2 className="h-pixel">{t('landing.finalTitle')}</h2>
              <p className="muted">{t('landing.finalText')}</p>
            </div>
            {!isDesktop ? (
              <button className="btn btn-primary btn-lg" onClick={goDownload}><Download /> {t('landing.ctaDownload')}</button>
            ) : (
              <button className="btn btn-primary btn-lg" onClick={() => setAuth('login')}><LogIn /> {t('nav.login')}</button>
            )}
          </motion.div>
        </section>
      )}

      <footer className="land-foot faint">{t('landing.footer')}</footer>

      <AuthModal open={!!auth} mode={auth ?? 'login'} onClose={() => setAuth(null)} onDone={async () => {
        setAuth(null);
        toast(t('auth.welcome', { name: useAuth.getState().user?.name ?? '' }));
        if (afterAuth) {
          const priceId = afterAuth;
          setAfterAuth(null);
          openCheckout(priceId, useAuth.getState().user).catch((e) => {
            console.error('[paddle] checkout failed', e);
            toast(t('pricing.checkoutError'), 'err');
          });
          return;
        }
        navigate('/profile');
      }} />
    </div>
  );
}
