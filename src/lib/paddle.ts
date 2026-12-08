import { CheckoutEventNames, initializePaddle, type Environments, type Paddle } from '@paddle/paddle-js';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';

/*
 * Paddle.js — цены (PricePreview) и оплата (Checkout overlay).
 * Здесь только клиентский токен (test_… / live_…), он публичный по природе.
 * Серверный API-ключ Paddle сюда (и вообще в код приложения) класть нельзя.
 */

const ENVS: Environments[] = ['sandbox', 'production'];

/** Разовая покупка «сбросить дневной лимит» — sandbox ID. Поменять на live после каталога в Live. */
export const RESET_PRICE_ID = 'pri_01m98ynjgfpf81vz83zsahksam';
// const RESET_PRICE_ID = 'pri_…live…';

/** Окружение и токен из .env. Не угадываем молча: без них — громкая ошибка. */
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

/** Один экземпляр Paddle.js на всё приложение. */
export function getPaddle(): Promise<Paddle> {
  instance ??= (async () => {
    const { environment, token } = paddleConfig();
    const paddle = await initializePaddle({
      environment,
      token,
      eventCallback(event) {
        if (event.name === CheckoutEventNames.CHECKOUT_COMPLETED) {
          // Приложение работает через HashRouter (и из file:// в Electron),
          // поэтому успех обрабатываем событием, а не settings.successUrl.
          ready?.Checkout.close();
          const purpose = (event.data?.custom_data as { purpose?: string } | undefined)?.purpose;
          if (purpose === 'quota_reset') {
            // разовая покупка — остаёмся на месте, LimitModal сам дожидается вебхука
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
  instance.catch(() => { instance = null; }); // дать повторить при сбое сети
  return instance;
}

let ready: Paddle | undefined;

/** Открыть оплату (overlay, one-page) ровно для той цены, что показана на карточке. */
export async function openCheckout(priceId: string, user?: { id: string; email: string } | null) {
  const paddle = await getPaddle();
  paddle.Checkout.open({
    items: [{ priceId, quantity: 1 }],
    // email вошедшего пользователя подставляется сразу
    ...(user?.email ? { customer: { email: user.email } } : {}),
    // по userId вебхук сможет найти профиль и выдать тариф
    ...(user?.id ? { customData: { userId: user.id } } : {}),
    settings: { displayMode: 'overlay', variant: 'one-page' },
  });
}

/** Открыть оплату разового сброса дневного лимита. Реальный сброс — только по вебхуку. */
export async function openResetCheckout(user: { id: string; email: string }) {
  const paddle = await getPaddle();
  paddle.Checkout.open({
    items: [{ priceId: RESET_PRICE_ID, quantity: 1 }],
    customer: { email: user.email },
    customData: { userId: user.id, purpose: 'quota_reset' },
    settings: { displayMode: 'overlay', variant: 'one-page' },
  });
}

/** Открыть Customer Portal Paddle (отмена подписки, смена способа оплаты, счета) — своего экрана
 *  для этого не делаем, Paddle отдаёт готовую страницу. Ссылка одноразовая, минтится на каждый клик
 *  серверной функцией (supabase/functions/paddle-portal) — секретный ключ Paddle в клиент не попадает. */
export async function openCustomerPortal() {
  const { data, error } = await supabase.functions.invoke<{ url?: string }>('paddle-portal');
  if (error) {
    // тело ответа функции ({ error: 'no_customer' | ... }) лежит в error.context (Response) —
    // invoke() его не парсит сам, без этого наружу уходило бы общее "portal_failed" без причины
    let code = 'portal_failed';
    if (error instanceof FunctionsHttpError) {
      try { code = (await error.context.json())?.error ?? code; } catch { /* тело не JSON */ }
    }
    throw new Error(code);
  }
  if (!data?.url) throw new Error('portal_failed');
  window.open(data.url, '_blank', 'noopener');
}
