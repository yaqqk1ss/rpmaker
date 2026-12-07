import { useMemo } from 'react';
import { create } from 'zustand';
import { ru } from './ru';
import { uk } from './uk';
import { en } from './en';

export type Lang = 'ru' | 'uk' | 'en';
export const LANGS: { id: Lang; label: string; name: string }[] = [
  { id: 'uk', label: 'UA', name: 'Українська' },
  { id: 'ru', label: 'RU', name: 'Русский' },
  { id: 'en', label: 'EN', name: 'English' },
];

const DICTS: Record<Lang, unknown> = { ru, uk, en };
const LANG_KEY = 'rpm.lang';

function detect(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY) as Lang | null;
    if (saved && saved in DICTS) return saved;
  } catch { /* нет доступа к хранилищу */ }
  const nav = (navigator.language || 'en').slice(0, 2);
  return nav === 'uk' ? 'uk' : nav === 'ru' || nav === 'be' ? 'ru' : 'en';
}

export const useLang = create<{ lang: Lang; setLang(l: Lang): void }>((set) => ({
  lang: detect(),
  setLang(lang) {
    try { localStorage.setItem(LANG_KEY, lang); } catch { /* ignore */ }
    document.documentElement.lang = lang;
    set({ lang });
  },
}));
document.documentElement.lang = useLang.getState().lang;

type Params = Record<string, string | number>;

function lookup(dict: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), dict);
}
const fill = (s: string, p?: Params) => (p ? s.replace(/\{(\w+)\}/g, (_, k) => String(p[k] ?? `{${k}}`)) : s);

export interface T {
  (key: string, params?: Params): string;
  /** Множественное число: в словаре объект { one, few, many, other }. {n} подставляется сам */
  p(key: string, n: number, params?: Params): string;
  /** Сырые данные (массивы и т. п.) */
  raw<V = unknown>(key: string): V;
  lang: Lang;
  locale: string;
}

export function makeT(lang: Lang): T {
  const dict = DICTS[lang];
  const rules = new Intl.PluralRules(lang);
  const get = (key: string) => lookup(dict, key) ?? lookup(ru, key);
  const t = ((key: string, params?: Params) => {
    const v = get(key);
    return typeof v === 'string' ? fill(v, params) : key;
  }) as T;
  t.p = (key, n, params) => {
    const v = get(key) as Record<string, string> | undefined;
    if (!v || typeof v !== 'object') return key;
    const form = v[rules.select(n)] ?? v.other ?? v.many ?? '';
    return fill(form, { n, ...params });
  };
  t.raw = <V,>(key: string) => get(key) as V;
  t.lang = lang;
  t.locale = lang === 'uk' ? 'uk-UA' : lang === 'ru' ? 'ru-RU' : 'en-GB';
  return t;
}

export function useT(): T {
  const lang = useLang((s) => s.lang);
  return useMemo(() => makeT(lang), [lang]);
}

/** Для кода вне компонентов (тосты и т. п.) */
export function getT(): T { return makeT(useLang.getState().lang); }

/** «5 минут назад» на нужном языке */
export function ago(ts: number, t: T) {
  const rtf = new Intl.RelativeTimeFormat(t.lang, { numeric: 'auto' });
  const s = (ts - Date.now()) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [u, sec] of units) if (Math.abs(s) >= sec) return rtf.format(Math.round(s / sec), u);
  return t('time.justNow');
}
