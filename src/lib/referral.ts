const KEY = 'rpm.ref';
const SITE_URL = 'https://rpmaker.xyz';

export const refLink = (code: string) => `${SITE_URL}/?ref=${encodeURIComponent(code)}`;

export function cleanRef(raw: string | null | undefined): string {
  return (raw ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
}

export function captureRef(): void {
  try {
    const fromSearch = new URLSearchParams(window.location.search).get('ref');
    const hash = window.location.hash;
    const q = hash.indexOf('?');
    const fromHash = q >= 0 ? new URLSearchParams(hash.slice(q + 1)).get('ref') : null;
    const code = cleanRef(fromSearch ?? fromHash);
    if (code) localStorage.setItem(KEY, code);
  } catch { }
}

export function clearRef(): void {
  try { localStorage.removeItem(KEY); } catch { }
}

export function getRef(): string {
  try { return cleanRef(localStorage.getItem(KEY)); } catch { return ''; }
}
