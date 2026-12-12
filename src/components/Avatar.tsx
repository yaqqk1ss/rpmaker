import { User } from '../lib/auth';
import './Cosmetics.css';

const COLORS = ['#5fd068', '#f4b740', '#5b7cff', '#ef4b4b', '#b06bff', '#3cc9c0'];

export function Avatar({ user, size = 40 }: { user: Pick<User, 'name' | 'avatar' | 'id'> & { frame?: string }; size?: number }) {
  const face = <AvatarFace user={user} size={size} />;
  if (!user.frame) return face;
  return <span className={`avatar-frame frame-${user.frame}`} style={{ '--af': `${Math.max(2, Math.round(size / 16))}px` } as React.CSSProperties}>{face}</span>;
}

function AvatarFace({ user, size }: { user: Pick<User, 'name' | 'avatar' | 'id'>; size: number }) {
  if (user.avatar) {
    return <img src={user.avatar} alt="" width={size} height={size} className="notch" style={{ objectFit: 'cover', display: 'block' }} />;
  }
  const color = COLORS[[...user.id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
  return (
    <span className="notch" aria-hidden style={{
      width: size, height: size, display: 'grid', placeItems: 'center', flex: 'none',
      background: color, color: '#0e1015', fontFamily: 'var(--font-logo)', fontSize: size * 0.38,
      boxShadow: `inset -${size / 12}px -${size / 12}px 0 rgba(0,0,0,.3), inset ${size / 12}px ${size / 12}px 0 rgba(255,255,255,.3)`,
    }}>
      {user.name.slice(0, 1).toUpperCase()}
    </span>
  );
}
