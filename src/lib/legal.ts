export const LEGAL_VERSION = '2026-12-07';

export const SUPPORT = {
  telegram: 'Webwri',
  telegramUrl: 'https://t.me/Webwri',
  email: 'yarmolenkomax10@gmail.com',
} as const;

export const ADMIN_EMAILS = ['yarmolenkomax10@gmail.com'];

export type LegalDoc = 'terms' | 'privacy' | 'refund' | 'cookies' | 'rules' | 'partner';
export const LEGAL_DOCS: LegalDoc[] = ['terms', 'privacy', 'refund', 'cookies', 'rules', 'partner'];
