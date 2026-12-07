import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!url || !anonKey) {
  // eslint-disable-next-line no-console
  console.error('Нет VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY в .env — см. README.md → «Если понадобятся API-ключи»');
}

/** Единый клиент Supabase. anon-ключ безопасен в клиентском коде — всё остальное защищено RLS (см. server/supabase_schema.sql) */
export const supabase = createClient(url ?? '', anonKey ?? '', {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'rpm.auth' },
});

/** epoch мс — единый формат времени во всём приложении (см. i18n.ago, Pack.createdAt и т. п.) */
export const nowMs = () => Date.now();
/** YYYY-MM-DD в UTC — совпадает с current_date на сервере Supabase (БД работает в UTC) */
export const todayUTC = () => new Date().toISOString().slice(0, 10);
