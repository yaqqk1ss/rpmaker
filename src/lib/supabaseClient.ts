import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!url || !anonKey) {
  // eslint-disable-next-line no-console
  console.error('Нет VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY в .env — см. README.md → «Если понадобятся API-ключи»');
}

export const supabase = createClient(url ?? '', anonKey ?? '', {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'rpm.auth' },
  realtime: { params: { eventsPerSecond: 40 } },
});

export const nowMs = () => Date.now();
export const todayUTC = () => new Date().toISOString().slice(0, 10);
