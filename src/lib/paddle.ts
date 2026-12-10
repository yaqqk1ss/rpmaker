import { CheckoutEventNames, initializePaddle, type Environments, type Paddle } from '@paddle/paddle-js';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';

const ENVS: Environments[] = ['sandbox', 'production'];

const RESET_PRICE_IDS: Record<Environments, string> = {
  sandbox: 'pri_01m98ynjgfpf81vz83zsahksam',
  production: 'pri_01m9dy528x2f9k520a6wm59s0a',
};

export function paddleConfig(): { environment: Environments; token: string } {
  const environment = import.meta.env.VITE_PADDLE_ENV as Environments | undefined;
  const token = import.meta.env.VITE_PADDLE_CLIENT_TOKEN as string | undefined;
  if (!environment || !ENVS.includes(environment)) {
    throw new Error(`VITE_PADDLE_ENV must be "sandbox" or "production" (got ${JSON.stringify(environment)}). See .env.example.`);
  }
  if (!token) throw new Error('VITE_PADDLE_CLIENT_TOKEN is not set. See .env.example.');
  const prefix = environment === 'sandbox' ? 'test_' : 'live_';
  if (!token.startsWith(prefix)) {
    throw new Error(`VITE_PADDLE_CLIENT_TOKEN must start with "${prefix}" for VITE_PADDLE_ENV=${environment}.`);
  }
  return { environment, token };
}

let instance: Promise<Paddle> | null = null;

export function getPaddle(): Promise<Paddle> {
  instance ??= (async () => {
    const { environment, token } = paddleConfig();
    const paddle = await initializePaddle({
      environment,
      token,
      eventCallback(event) {
        if (event.name === CheckoutEventNames.CHECKOUT_COMPLETED) {
          ready?.Checkout.close();
          const purpose = (event.data?.custom_data as { purpose?: string } | undefined)?.purpose;
          if (purpose === 'quota_reset') {
            sessionStorage.setItem('rpm.quota_reset.completed', event.data?.transaction_id ?? '1');
          } else {
            sessionStorage.setItem('rpm.checkout.completed', event.data?.transaction_id ?? '1');
            window.location.hash = '#/welcome';
          }
        }
      },
    });
    if (!paddle) throw new Error('Paddle.js failed to initialize');
    ready = paddle;
    return paddle;
  })();
  instance.catch(() => { instance = null; });
  return instance;
}

let ready: Paddle | undefined;

export async function openCheckout(priceId: string, user?: { id: string; email: string } | null) {
  const paddle = await getPaddle();
  paddle.Checkout.open({
    items: [{ priceId, quantity: 1 }],
    ...(user?.email ? { customer: { email: user.email } } : {}),
    ...(user?.id ? { customData: { userId: user.id } } : {}),
    settings: { displayMode: 'overlay', variant: 'one-page' },
  });
}

export async function openResetCheckout(user: { id: string; email: string }) {
  const paddle = await getPaddle();
  paddle.Checkout.open({
    items: [{ priceId: RESET_PRICE_IDS[paddleConfig().environment], quantity: 1 }],
    customer: { email: user.email },
    customData: { userId: user.id, purpose: 'quota_reset' },
    settings: { displayMode: 'overlay', variant: 'one-page' },
  });
}

export interface SubscriptionState {
  subscription: { status: string; autoRenew: boolean; nextBilledAt: string | null; endsAt: string | null } | null;
  refund?: { eligible: boolean; done: boolean; until: string | null };
  cancelFailed?: boolean;
}

async function invokePortal<T>(action: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('paddle-portal', { body: { action } });
  if (error) {
    let code = 'portal_failed';
    if (error instanceof FunctionsHttpError) {
      try { code = (await error.context.json())?.error ?? code; } catch { }
    }
    throw new Error(code);
  }
  if (!data) throw new Error('portal_failed');
  return data;
}

export async function manageSubscription(action: 'info' | 'cancel' | 'resume' | 'refund'): Promise<SubscriptionState> {
  const data = await invokePortal<SubscriptionState>(action);
  if (!('subscription' in data)) throw new Error('portal_failed');
  return data;
}

export async function openCustomerPortal() {
  const win = window.open('', '_blank');
  try {
    const { url } = await invokePortal<{ url?: string }>('portal');
    if (!url) throw new Error('portal_failed');
    if (win) { win.opener = null; win.location.href = url; } else window.location.assign(url);
  } catch (e) {
    win?.close();
    throw e;
  }
}
