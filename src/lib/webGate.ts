import { create } from 'zustand';
import { isDesktop, WEB_PACK_LIMIT } from './platform';

export const useWebGate = create<{ open: boolean; show(): void; hide(): void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}));

export const webPackLimitReached = (plan: 'free' | 'pro', packCount: number) =>
  !isDesktop && plan !== 'pro' && packCount >= WEB_PACK_LIMIT;
