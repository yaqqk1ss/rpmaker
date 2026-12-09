/** Версия юридических документов. Поменяй дату при изменении текстов — пользователи примут их заново. */
export const LEGAL_VERSION = '2026-12-07';

/** Контакты поддержки */
export const SUPPORT = {
  telegram: 'Webwri',
  telegramUrl: 'https://t.me/Webwri',
  email: 'yarmolenkomax10@gmail.com',
} as const;

/**
 * Почты администраторов. Аккаунт с такой почтой получает роль admin.
 * Пока аккаунты локальные, это проверяется на компьютере; на сервере роль хранится в базе
 * (см. server/schema.sql) и выдаётся только вручную.
 */
export const ADMIN_EMAILS = ['yarmolenkomax10@gmail.com'];

export type LegalDoc = 'terms' | 'privacy' | 'refund' | 'cookies' | 'rules' | 'partner';
export const LEGAL_DOCS: LegalDoc[] = ['terms', 'privacy', 'refund', 'cookies', 'rules', 'partner'];
