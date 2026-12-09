import { Modal } from './Modal';
import './Lightbox.css';

export function Lightbox({ src, onClose }: { src: string | null; onClose(): void }) {
  return (
    <Modal open={!!src} onClose={onClose} width={1100} className="lightbox">
      {src && <img src={src} alt="" className="lightbox-img" />}
    </Modal>
  );
}
