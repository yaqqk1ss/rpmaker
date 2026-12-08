import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Crown, Loader2 } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { usePacks } from '../lib/packs';
import { isDesktop } from '../lib/platform';
import { useT } from '../i18n';

const POLL_MS = 2000;
const POLL_MAX = 30; // ~1 минута

/**
 * Сюда приложение переходит после события checkout.completed от Paddle.
 * Тариф здесь НЕ меняется: Pro ставит вебхук на сервере. Страница лишь
 * перечитывает профиль, пока вебхук не отработает.
 */
export function Welcome() {
  const t = useT();
  const navigate = useNavigate();
  const user = useAuth((s) => s.user);
  const [paid] = useState(() => !!sessionStorage.getItem('rpm.checkout.completed'));
  const [slow, setSlow] = useState(false);
  const isPro = user?.plan === 'pro';

  useEffect(() => {
    if (!paid || !user || isPro) return;
    let tries = 0;
    const timer = setInterval(async () => {
      tries++;
      await useAuth.getState().update({}).catch(() => {}); // пустой патч = перечитать профиль
      if (useAuth.getState().user?.plan === 'pro') {
        clearInterval(timer);
        sessionStorage.removeItem('rpm.checkout.completed');
        usePacks.getState().resync(); // публичность паков зависит от тарифа
      } else if (tries >= POLL_MAX) {
        clearInterval(timer);
        setSlow(true);
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [paid, user?.id, isPro]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isDesktop) return <Navigate to="/" replace />;

  return (
    <section className="land-section" style={{ textAlign: 'center', maxWidth: 560, margin: '80px auto' }}>
      {!paid ? (
        <>
          <p className="muted">{t('welcome.noPayment')}</p>
          <button className="btn btn-ghost" onClick={() => navigate('/')}>{t('welcome.back')}</button>
        </>
      ) : isPro ? (
        <>
          <h1 className="h-pixel"><Crown style={{ color: 'var(--gold)' }} /> {t('welcome.title')}</h1>
          <p className="muted">{t('welcome.text')}</p>
          <button className="btn btn-gold btn-lg" onClick={() => navigate('/profile')}>{t('welcome.cta')}</button>
        </>
      ) : (
        <>
          <p className="muted">{slow ? t('welcome.slow') : <><Loader2 className="spin" /> {t('welcome.activating')}</>}</p>
          {slow && <button className="btn btn-ghost" onClick={() => navigate('/profile')}>{t('welcome.cta')}</button>}
        </>
      )}
    </section>
  );
}
