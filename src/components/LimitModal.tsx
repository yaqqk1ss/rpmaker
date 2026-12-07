import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Crown, Loader2, RotateCcw } from 'lucide-react';
import { Modal } from './Modal';
import { UpgradeModal } from './UpgradeModal';
import { toast } from './Toast';
import { createdToday, DAILY_LIMIT, loadQuota, RESET_PRICE, useAuth } from '../lib/auth';
import { openResetCheckout } from '../lib/paddle';
import { useT } from '../i18n';
import './LimitModal.css';

const POLL_MS = 1500;
const POLL_MAX = 30; // ~45 секунд

/**
 * Дневной лимит исчерпан: подождать до завтра, сбросить счётчик за RESET_PRICE
 * (разовая покупка Paddle, применяет только supabase/functions/paddle-webhook)
 * или (на Free) перейти на Pro.
 */
export function LimitModal({ open, onClose, onReset }: { open: boolean; onClose(): void; onReset?(): void }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const [pro, setPro] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  if (!user) return null;
  const max = DAILY_LIMIT[user.plan];
  const used = Math.min(createdToday(user.id), max);

  function startReset() {
    openResetCheckout({ id: user!.id, email: user!.email }).catch(() => toast(t('pricing.checkoutError'), 'err'));
  }

  // Пока модалка открыта — ждём флаг от Paddle.js (checkout завершён), затем опрашиваем
  // профиль/квоту, пока вебхук реально не применит сброс (как Welcome.tsx для Pro).
  useEffect(() => {
    if (!open || !user) return;
    let tries = 0;
    pollRef.current = setInterval(async () => {
      if (!sessionStorage.getItem('rpm.quota_reset.completed')) return;
      setWaiting(true);
      tries++;
      await loadQuota(user.id);
      if (createdToday(user.id) === 0) {
        clearInterval(pollRef.current!);
        sessionStorage.removeItem('rpm.quota_reset.completed');
        setWaiting(false);
        toast(t('limits.resetDone'), 'ok');
        onClose();
        onReset?.();
      } else if (tries >= POLL_MAX) {
        clearInterval(pollRef.current!);
        sessionStorage.removeItem('rpm.quota_reset.completed');
        setWaiting(false);
        toast(t('limits.resetSlow'), 'err');
      }
    }, POLL_MS);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [open, user?.id]);

  return (
    <>
      <Modal open={open && !pro} onClose={onClose} width={460} title={t('limits.title')}>
        <div className="limit-modal">
          <div className="limit-cells" aria-label={t('limits.today', { used, max })}>
            {Array.from({ length: max }, (_, i) => (
              <motion.i key={i} className={i < used ? 'on' : ''}
                initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: i * 0.03 }} />
            ))}
          </div>
          <p><b>{t('limits.used', { used, max })}</b> {t('limits.resetText', { max })}</p>
          <button className="btn btn-primary btn-lg btn-block" onClick={startReset} disabled={waiting}>
            {waiting ? <><Loader2 className="spin" /> {t('limits.resetProcessing')}</> : <><RotateCcw /> {t('limits.reset', { price: RESET_PRICE })}</>}
          </button>
          {user.plan !== 'pro' && (
            <div className="limit-pro">
              <span className="muted">{t('limits.orPro')}</span>
              <button className="btn btn-gold btn-sm" onClick={() => setPro(true)}><Crown /> {t('limits.seePro')}</button>
            </div>
          )}
          <button className="btn btn-ghost btn-block" onClick={onClose}>{t('limits.wait')}</button>
        </div>
      </Modal>
      <UpgradeModal open={open && pro} onClose={() => { setPro(false); onClose(); }} />
    </>
  );
}
