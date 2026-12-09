import { Modal } from './Modal';
import { PricingCards } from './Pricing';
import { useAuth } from '../lib/auth';
import { usePacks } from '../lib/packs';
import { toast } from './Toast';
import { useT } from '../i18n';

export function UpgradeModal({ open, onClose, reason }: { open: boolean; onClose(): void; reason?: string }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const update = useAuth((s) => s.update);
  return (
    <Modal open={open} onClose={onClose} width={820} title={t('pricing.title')}>
      {reason && <p className="muted" style={{ marginTop: -8, marginBottom: 20 }}>{reason}</p>}
      <PricingCards current={user?.plan}
        onCheckout={onClose }
        onChooseFree={async () => {
          await update({ plan: 'free' });
          usePacks.getState().resync();
          toast(t('pricing.changed'), 'ok');
          onClose();
        }} />
    </Modal>
  );
}
