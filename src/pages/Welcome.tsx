import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Crown } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { usePacks } from '../lib/packs';
import { useT } from '../i18n';

/** Сюда приложение переходит после события checkout.completed от Paddle. */
export function Welcome() {
  const t = useT();
  const navigate = useNavigate();
  const user = useAuth((s) => s.user);
  const [paid] = useState(() => !!sessionStorage.getItem('rpm.checkout.completed'));

  useEffect(() => {
    if (!paid || !user || user.plan === 'pro') return;
    sessionStorage.removeItem('rpm.checkout.completed');
    // ВРЕМЕННО: тариф включается с клиента, как и в прежнем демо-режиме.
    // Надёжно — выдавать Pro из вебхука Paddle (subscription.activated) на сервере,
    // по customData.userId, и убрать self_set_plan из схемы Supabase.
    useAuth.getState().update({ plan: 'pro' }).then(() => usePacks.getState().resync());
  }, [paid, user]);

  return (
    <section className="land-section" style={{ textAlign: 'center', maxWidth: 560, margin: '80px auto' }}>
      {paid ? (
        <>
          <h1 className="h-pixel"><Crown style={{ color: 'var(--gold)' }} /> {t('welcome.title')}</h1>
          <p className="muted">{t('welcome.text')}</p>
          <button className="btn btn-gold btn-lg" onClick={() => navigate('/profile')}>{t('welcome.cta')}</button>
        </>
      ) : (
        <>
          <p className="muted">{t('welcome.noPayment')}</p>
          <button className="btn btn-ghost" onClick={() => navigate('/')}>{t('welcome.back')}</button>
        </>
      )}
    </section>
  );
}
