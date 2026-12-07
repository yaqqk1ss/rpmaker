import { useState } from 'react';
import { motion } from 'framer-motion';
import { Crown, RotateCcw } from 'lucide-react';
import { Modal } from './Modal';
import { UpgradeModal } from './UpgradeModal';
import { toast } from './Toast';
import { createdToday, DAILY_LIMIT, RESET_PRICE, resetQuota, useAuth } from '../lib/auth';
import { useT } from '../i18n';
import './LimitModal.css';

/**
 * Дневной лимит исчерпан: подождать до завтра, сбросить счётчик за RESET_PRICE
 * или (на Free) перейти на Pro. Оплата пока не подключена — сброс работает в демо-режиме.
 */
export function LimitModal({ open, onClose, onReset }: { open: boolean; onClose(): void; onReset?(): void }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const [pro, setPro] = useState(false);
  if (!user) return null;
  const max = DAILY_LIMIT[user.plan];
  const used = Math.min(createdToday(user.id), max);

  function reset() {
    resetQuota(user!.id);
    toast(t('limits.resetDone'), 'ok');
    onClose();
    onReset?.();
  }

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
          <button className="btn btn-primary btn-lg btn-block" onClick={reset}>
            <RotateCcw /> {t('limits.reset', { price: RESET_PRICE })}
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
