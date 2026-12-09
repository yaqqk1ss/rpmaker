/*
 * Реферальный код партнёра. Ссылка вида https://…/?ref=steve_yt — код запоминается в
 * localStorage и уходит в metadata регистрации; сервер (handle_new_user) пишет его в
 * profiles.referred_by. Обычный пользователь поменять его потом не может (колоночные права).
 * Код — это просто метка («steve_yt»), не секрет: генерировать ничего не нужно.
 */

const KEY = 'rpm.ref';
const SITE_URL = 'https://rpmaker-woad.vercel.app';

/** Ссылка для партнёра: сайт + ?ref=код */
export const refLink = (code: string) => `${SITE_URL}/?ref=${encodeURIComponent(code)}`;

/** a-z 0-9 _ - , до 32 символов — то же сито на сервере (server/referral.sql) */
export function cleanRef(raw: string | null | undefined): string {
  return (raw ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
}

/** Прочитать ?ref= из адреса (до или после #) и запомнить. Вызывается один раз при старте. */
export function captureRef(): void {
  try {
    const fromSearch = new URLSearchParams(window.location.search).get('ref');
    const hash = window.location.hash;
    const q = hash.indexOf('?');
    const fromHash = q >= 0 ? new URLSearchParams(hash.slice(q + 1)).get('ref') : null;
    const code = cleanRef(fromSearch ?? fromHash);
    if (code) localStorage.setItem(KEY, code);
  } catch { /* приватный режим без localStorage — не критично */ }
}

/** Забыть запомненный код (ссылка оказалась недействительной) */
export function clearRef(): void {
  try { localStorage.removeItem(KEY); } catch { /* ничего */ }
}

export function getRef(): string {
  try { return cleanRef(localStorage.getItem(KEY)); } catch { return ''; }
}
