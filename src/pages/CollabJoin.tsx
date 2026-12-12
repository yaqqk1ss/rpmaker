import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Loader2, LogIn, Users } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { AuthModal } from '../components/AuthModal';
import { Editor } from './editor/Editor';
import { useAuth } from '../lib/auth';
import { CollabInfo, collabCode, collabInfo, useCollab } from '../lib/collab';
import { usePack } from '../lib/packs';
import { useT } from '../i18n';
import './CollabJoin.css';

export function CollabJoin() {
  const t = useT();
  const navigate = useNavigate();
  const { token = '' } = useParams();
  const user = useAuth((s) => s.user);
  const loading = useAuth((s) => s.loading);
  const packId = useCollab((s) => (s.role === 'guest' && s.token === token ? s.packId : null));
  const status = useCollab((s) => s.status);
  const shared = usePack(packId ?? undefined);
  const [info, setInfo] = useState<CollabInfo | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);
  const [auth, setAuth] = useState<'login' | 'register' | null>(null);
  const tried = useRef(false);

  useEffect(() => {
    if (loading) return;
    let alive = true;
    setInfo(undefined);
    collabInfo(token).then((r) => { if (alive) setInfo(r); });
    return () => { alive = false; };
  }, [token, user?.id, loading]);

  async function join() {
    setJoining(true);
    setError('');
    try { await useCollab.getState().join(token); }
    catch (ex) { setError(t(`collab.err.${collabCode(ex)}`)); }
    finally { setJoining(false); }
  }

  useEffect(() => {
    if (!user || !info || !info.active || info.isHost || tried.current) return;
    tried.current = true;
    void join();
  }, [user, info]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => {
    if (useCollab.getState().role === 'guest') useCollab.getState().leave();
  }, []);

  if (packId && shared && status !== 'idle') return <Editor packId={packId} />;
  if (loading || info === undefined) return <div className="cj-wrap"><Loader2 className="spin" /></div>;
  if (info?.isHost && info.ownPack) return <Navigate to={`/editor/${info.ownPack}`} replace />;

  return (
    <div className="cj-wrap">
      <div className="panel notch cj-card">
        {!info || !info.active ? (
          <>
            <h1 className="h-pixel">{t('collab.join.closedTitle')}</h1>
            <p className="muted">{t('collab.join.closedText')}</p>
            <Link className="btn btn-primary" to="/">{t('collab.join.home')}</Link>
          </>
        ) : (
          <>
            <Avatar user={{ id: info.hostName, name: info.hostName, avatar: info.hostAvatar }} size={64} />
            <h1 className="h-pixel">{t('collab.join.title', { host: info.hostName })}</h1>
            <p className="cj-pack">{info.packName || t('common.untitled')} <span className="chip">Java {info.version}</span></p>
            <p className="muted">{t('collab.join.text')}</p>
            <span className="faint cj-count"><Users /> {t('collab.join.count', { n: info.members, max: info.limit })}</span>
            {error && <p className="co-err" role="alert">{error}</p>}
            {!user ? (
              <div className="cj-actions">
                <button className="btn btn-primary" onClick={() => setAuth('login')}><LogIn /> {t('collab.join.login')}</button>
                <button className="btn btn-ghost" onClick={() => setAuth('register')}>{t('collab.join.register')}</button>
              </div>
            ) : (
              <div className="cj-actions">
                <button className="btn btn-primary" disabled={joining} onClick={join}>
                  {joining ? <Loader2 className="spin" /> : <Users />} {joining ? t('collab.join.joining') : t('collab.join.go')}
                </button>
                <button className="btn btn-ghost" onClick={() => navigate('/profile')}>{t('common.cancel')}</button>
              </div>
            )}
          </>
        )}
      </div>
      <AuthModal open={!!auth} mode={auth ?? 'login'} onClose={() => setAuth(null)} onDone={() => setAuth(null)} />
    </div>
  );
}
