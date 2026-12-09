import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Crown, Handshake, LogIn, LogOut } from 'lucide-react';
import { Logo } from './Logo';
import { Avatar } from './Avatar';
import { UpgradeModal } from './UpgradeModal';
import { LangSwitch } from './LangSwitch';
import { useAuth } from '../lib/auth';
import { useT } from '../i18n';
import './AppHeader.css';

/** Шапка внутренних страниц. Без входа показывает только галерею и кнопку «Войти». */
export function AppHeader({ onLogin }: { onLogin?(): void }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const navigate = useNavigate();
  const [upgrade, setUpgrade] = useState(false);

  return (
    <header className="app-header">
      <button className="app-header-logo" onClick={() => navigate('/')} aria-label={t('nav.toHome')}><Logo size={14} /></button>
      <nav>
        {user && <NavLink to="/profile">{t('nav.myPacks')}</NavLink>}
        {user && <NavLink to="/editor" end>{t('nav.editor')}</NavLink>}
        <NavLink to="/gallery">{t('nav.gallery')}</NavLink>
      </nav>
      <div className="app-header-right">
        <LangSwitch />
        {user ? (
          <>
            {user.partner
              ? <span className="chip chip-gold"><Handshake /> {t('profile.planPartner')}</span>
              : user.plan === 'pro'
              ? <span className="chip chip-gold"><Crown /> Pro</span>
              : <button className="btn btn-gold btn-sm" onClick={() => setUpgrade(true)}><Crown /> {t('nav.buyPro')}</button>}
            <button className="app-header-user" onClick={() => navigate('/profile')} aria-label={t('nav.profile')}>
              <Avatar user={user} size={32} /> <span>{user.name}</span>
            </button>
            <button className="btn btn-ghost btn-icon btn-sm" title={t('nav.logout')} aria-label={t('nav.logout')} onClick={() => { logout(); navigate('/'); }}>
              <LogOut />
            </button>
          </>
        ) : (
          <button className="btn btn-primary btn-sm" onClick={onLogin}><LogIn /> {t('nav.login')}</button>
        )}
      </div>
      <UpgradeModal open={upgrade} onClose={() => setUpgrade(false)} />
    </header>
  );
}
