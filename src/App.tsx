import { ReactNode, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { TitleBar } from './components/TitleBar';
import { Toaster } from './components/Toast';
import { CookieBanner, LegalViewer, TermsGate } from './components/Legal';
import { Landing } from './pages/Landing';
import { Profile } from './pages/Profile';
import { EditorStart } from './pages/EditorStart';
import { Editor } from './pages/editor/Editor';
import { Gallery } from './pages/Gallery';
import { PackView } from './pages/PackView';
import { PublicProfile } from './pages/PublicProfile';
import { AdminPanel } from './pages/AdminPanel';
import { Welcome } from './pages/Welcome';
import { useAuth } from './lib/auth';
import { usePacks } from './lib/packs';
import { isDesktop } from './lib/platform';

/** Плавная смена страниц */
function Page({ children }: { children: ReactNode }) {
  return (
    <motion.main
      className="page"
      initial={{ opacity: 0, y: 14, filter: 'blur(4px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      exit={{ opacity: 0, y: -10, filter: 'blur(4px)', transition: { duration: 0.16 } }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.main>
  );
}

/** Редактор/профиль/админка — только в Electron-приложении. На публичном сайте (даже если
 *  в браузере случайно оказалась живая сессия — например, после перехода по ссылке
 *  подтверждения почты) это только витрина: вход и рисование доступны лишь внутри .exe. */
function Protected({ children }: { children: ReactNode }) {
  const user = useAuth((s) => s.user);
  const loading = useAuth((s) => s.loading);
  const load = usePacks((s) => s.load);
  useEffect(() => { if (user) load(user.id); }, [user, load]);
  if (!isDesktop) return <Navigate to="/" replace />;
  // сессия ещё восстанавливается из Supabase — не редиректим, пока не узнали точно
  if (loading) return null;
  if (!user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function App() {
  const location = useLocation();

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-bg" />
      <TitleBar />
      <AnimatePresence mode="wait">
        <Routes location={location} key={location.pathname}>
          <Route path="/" element={<Page><Landing /></Page>} />
          <Route path="/gallery" element={<Page><Gallery /></Page>} />
          <Route path="/pack/:id" element={<Page><PackView /></Page>} />
          <Route path="/u/:id" element={<Page><PublicProfile /></Page>} />
          <Route path="/profile" element={<Protected><Page><Profile /></Page></Protected>} />
          <Route path="/admin" element={<Protected><Page><AdminPanel /></Page></Protected>} />
          <Route path="/editor" element={<Protected><Page><EditorStart /></Page></Protected>} />
          <Route path="/editor/:id" element={<Protected><Page><Editor /></Page></Protected>} />
          <Route path="/welcome" element={<Page><Welcome /></Page>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AnimatePresence>
      <Toaster />
      <CookieBanner />
      <TermsGate />
      <LegalViewer />
    </MotionConfig>
  );
}
