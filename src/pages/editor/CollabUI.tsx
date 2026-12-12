import { CSSProperties, useEffect, useState } from 'react';
import { Copy, Crown, Loader2, Lock, LogOut, Power, Users, WifiOff } from 'lucide-react';
import { Avatar } from '../../components/Avatar';
import { Modal } from '../../components/Modal';
import { toast } from '../../components/Toast';
import { useAuth } from '../../lib/auth';
import { copyText } from '../../lib/clipboard';
import { collabCode, collabLink, Member, useCollab } from '../../lib/collab';
import { Pack } from '../../lib/packs';
import { prettyName } from '../../lib/textures';
import { useT } from '../../i18n';
import './Collab.css';

const tint = (m: { color: string }) => ({ '--c': m.color }) as CSSProperties;

export function PresenceStack() {
  const t = useT();
  const members = useCollab((s) => s.members);
  const list = Object.values(members).sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'host' ? -1 : 1));
  if (list.length < 2) return null;
  return (
    <span className="co-stack" aria-label={t('collab.members')}>
      {list.slice(0, 6).map((m) => (
        <span key={m.id} className="co-face" style={tint(m)} title={m.path ? t('collab.onTexture', { name: m.name, texture: prettyName(m.path) }) : m.name}>
          <Avatar user={{ id: m.id, name: m.name, avatar: m.avatar, frame: m.frame }} size={26} />
        </span>
      ))}
      {list.length > 6 && <span className="co-more">+{list.length - 6}</span>}
    </span>
  );
}

export function CollabBar({ pack, onNeedPro }: { pack: Pack; onNeedPro(): void }) {
  const t = useT();
  const user = useAuth((s) => s.user)!;
  const role = useCollab((s) => s.role);
  const status = useCollab((s) => s.status);
  const [open, setOpen] = useState(false);
  if (role === 'guest') return <PresenceStack />;
  const live = role === 'host';
  return (
    <>
      <PresenceStack />
      <button className={`btn btn-ghost btn-sm co-btn${live ? ' on' : ''}`} title={t('collab.buttonTip')}
        onClick={() => (user.plan === 'pro' || live ? setOpen(true) : onNeedPro())}>
        {live ? <span className={`co-dot${status === 'live' ? '' : ' warn'}`} /> : <Users />} {t(live ? 'collab.live' : 'collab.button')}
        {!live && user.plan !== 'pro' && <Crown className="gold-ico" />}
      </button>
      <CollabModal open={open} onClose={() => setOpen(false)} pack={pack} />
    </>
  );
}

function CollabModal({ open, onClose, pack }: { open: boolean; onClose(): void; pack: Pack }) {
  const t = useT();
  const role = useCollab((s) => s.role);
  const token = useCollab((s) => s.token);
  const busy = useCollab((s) => s.busy);
  const status = useCollab((s) => s.status);
  const members = useCollab((s) => s.members);
  const [err, setErr] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const link = token ? collabLink(token) : '';
  useEffect(() => { if (!open) { setErr(''); setConfirmEnd(false); } }, [open]);

  async function start() {
    setErr('');
    try { await useCollab.getState().startHost(pack.id); } catch (ex) { setErr(t(`collab.err.${collabCode(ex)}`)); }
  }
  async function end() {
    setConfirmEnd(false);
    await useCollab.getState().end().catch(() => {});
    onClose();
    toast(t('collab.endedByYou'), 'info');
  }

  const list = Object.values(members).sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'host' ? -1 : 1));
  return (
    <Modal open={open} onClose={onClose} title={t('collab.title')} width={500}>
      {role !== 'host' ? (
        <div className="co-modal">
          <p className="muted" style={{ marginTop: 0 }}>{t('collab.intro')}</p>
          <ul className="co-rules">
            {(['rule1', 'rule2', 'rule3'] as const).map((k) => <li key={k}>{t(`collab.${k}`)}</li>)}
          </ul>
          {err && <p className="co-err" role="alert">{err}</p>}
          <div className="co-foot">
            <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
            <button className="btn btn-primary" disabled={busy} onClick={start}>{busy ? <Loader2 className="spin" /> : <Users />} {t('collab.start')}</button>
          </div>
        </div>
      ) : (
        <div className="co-modal">
          <label className="field"><span>{t('collab.link')}</span>
            <div className="co-link">
              <input className="input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
              <button className="btn btn-primary" onClick={async () => {
                const ok = await copyText(link);
                toast(ok ? t('collab.copied') : t('collab.copyFail'), ok ? 'ok' : 'err');
              }}><Copy /> {t('collab.copy')}</button>
            </div>
          </label>
          <p className="faint co-note">{status === 'live' ? t('collab.waiting') : t('collab.connecting')}</p>
          <b className="h-pixel co-sub">{t('collab.members')} <i className="faint">{list.length}</i></b>
          <ul className="co-members">
            {list.map((m) => <MemberRow key={m.id} m={m} />)}
          </ul>
          <div className="co-foot">
            {confirmEnd ? (
              <>
                <span className="muted co-confirm">{t('collab.endConfirm')}</span>
                <button className="btn btn-ghost" onClick={() => setConfirmEnd(false)}>{t('common.cancel')}</button>
                <button className="btn btn-danger" onClick={end}><Power /> {t('collab.end')}</button>
              </>
            ) : (
              <>
                <button className="btn btn-ghost" onClick={onClose}>{t('collab.hide')}</button>
                <button className="btn btn-danger" onClick={() => setConfirmEnd(true)}><Power /> {t('collab.end')}</button>
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function MemberRow({ m }: { m: Member }) {
  const t = useT();
  const me = useAuth((s) => s.user?.id);
  return (
    <li className="co-member" style={tint(m)}>
      <span className="co-face"><Avatar user={{ id: m.id, name: m.name, avatar: m.avatar, frame: m.frame }} size={28} /></span>
      <b>{m.name || '…'}</b>
      {m.id === me && <span className="chip">{t('collab.you')}</span>}
      {m.role === 'host' && <span className="chip chip-gold"><Crown /> {t('collab.host')}</span>}
      <span className="faint co-where">{m.path ? prettyName(m.path) : ''}</span>
    </li>
  );
}

export function CollabBanner() {
  const t = useT();
  const role = useCollab((s) => s.role);
  const status = useCollab((s) => s.status);
  if (!role || status === 'live' || status === 'idle') return null;
  const text = status === 'ended' ? t('collab.endedBanner') : status === 'connecting' ? t('collab.connectingBanner') : t(role === 'guest' ? 'collab.lostGuest' : 'collab.lostHost');
  return (
    <div className={`co-banner co-banner-${status}`} role="status">
      {status === 'connecting' ? <Loader2 className="spin" /> : <WifiOff />} {text}
    </div>
  );
}

export function CollabNotice({ path }: { path: string | null }) {
  const t = useT();
  const me = useAuth((s) => s.user?.id);
  const lock = useCollab((s) => (path ? s.locks[path] : undefined));
  const holder = useCollab((s) => (lock ? s.members[lock.by] : undefined));
  if (!path || !lock || lock.by === me) return null;
  return (
    <div className="co-notice" style={holder ? tint(holder) : undefined} role="status">
      <Lock /> {t('collab.editingBy', { name: holder?.name || '…' })}
    </div>
  );
}

export function LockBadge({ path }: { path: string }) {
  const t = useT();
  const me = useAuth((s) => s.user?.id);
  const lock = useCollab((s) => s.locks[path]);
  const members = useCollab((s) => s.members);
  const holder = lock ? members[lock.by] : undefined;
  const viewers = Object.values(members).filter((m) => m.id !== me && m.path === path && m.id !== lock?.by);
  if (!(holder && holder.id !== me) && !viewers.length) return null;
  return (
    <span className="co-badges">
      {holder && holder.id !== me && (
        <span className="co-lock" style={tint(holder)} title={t('collab.lockedBy', { name: holder.name })}>
          <Lock />{holder.name.slice(0, 1).toUpperCase()}
        </span>
      )}
      {viewers.slice(0, 3).map((m) => <i key={m.id} className="co-view" style={tint(m)} title={t('collab.viewing', { name: m.name })} />)}
    </span>
  );
}

export function RemoteCursors({ path, zoom }: { path: string | null; zoom: number }) {
  const cursors = useCollab((s) => s.cursors);
  const members = useCollab((s) => s.members);
  const [, tick] = useState(0);
  useEffect(() => {
    const i = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(i);
  }, []);
  if (!path) return null;
  const now = Date.now();
  return (
    <>
      {Object.entries(cursors).filter(([id, c]) => c.path === path && now - c.at < 3500 && members[id] && c.x >= 0 && c.y >= 0).map(([id, c]) => (
        <span key={id} className="co-cursor" style={{ ...tint(members[id]), left: c.x * zoom, top: c.y * zoom, width: zoom, height: zoom }}>
          <i>{members[id].name}</i>
        </span>
      ))}
    </>
  );
}

export function LeaveButton({ before, onLeft }: { before(): void; onLeft(): void }) {
  const t = useT();
  return (
    <button className="btn btn-ghost btn-sm" onClick={() => { before(); useCollab.getState().leave(); onLeft(); }}><LogOut /> {t('collab.leave')}</button>
  );
}
