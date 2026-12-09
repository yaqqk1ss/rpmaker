/** Раздел документа. Строка, начинающаяся с «• », показывается пунктом списка. */
export interface LegalSection { h: string; p: string[] }
export interface LegalText { title: string; intro: string; sections: LegalSection[] }
export type LegalSet = Record<'terms' | 'privacy' | 'refund' | 'cookies' | 'rules' | 'partner', LegalText>;
