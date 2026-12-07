import { CheckoutEventNames, initializePaddle, type Environments, type Paddle } from '@paddle/paddle-js';

/*
 * Paddle.js — цены (PricePreview) и оплата (Checkout overlay).
 * Здесь только клиентский токен (test_… / live_…), он публичный по природе.
 * Серверный API-ключ Paddle сюда (и вообще в код приложения) класть нельзя.
 */

const ENVS: Environments[] = ['sandbox', 'production'];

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
          sessionStorage.setItem('rpm.checkout.completed', event.data?.transaction_id ?? '1');
          ready?.Checkout.close();
          window.location.hash = '#/welcome';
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
