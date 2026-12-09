import { create } from 'zustand';
import { isDesktop, WEB_PACK_LIMIT } from './platform';

/** Окно «в веб-версии один пак — для остального скачай приложение» */
export const useWebGate = create<{ open: boolean; show(): void; hide(): void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}));

/** Достигнут ли лимит веб-демо. Pro лимит не касается — они уже платят. */
export const webPackLimitReached = (plan: 'free' | 'pro', packCount: number) =>
  !isDesktop && plan !== 'pro' && packCount >= WEB_PACK_LIMIT;
