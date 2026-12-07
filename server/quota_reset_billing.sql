-- Сброс дневного лимита теперь реальная платная покупка (Paddle, разовая цена RESET_PRICE_ID
-- в src/lib/paddle.ts), применяет её только supabase/functions/paddle-webhook сервисным ключом.
-- Выполнить один раз в Supabase → SQL Editor. Безопасно выполнять повторно.

-- self_reset_quota() больше не вызывается клиентом напрямую (раньше — бесплатный обход лимита).
-- Функцию не удаляем (вдруг понадобится администратору из SQL-консоли), но закрываем от клиента.
revoke execute on function public.self_reset_quota() from public, anon, authenticated;
