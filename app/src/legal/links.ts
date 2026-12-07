export const LEGAL_TEXTS = ['privacy', 'terms'] as const;
export const LEGAL_LANGUAGES = ['en', 'pl'] as const;

export type LegalText = (typeof LEGAL_TEXTS)[number];
export type LegalLanguage = (typeof LEGAL_LANGUAGES)[number];

const isLegalLanguage = (language: string): language is LegalLanguage => (LEGAL_LANGUAGES as readonly string[]).includes(language);

export function legalHref(text: LegalText, language: string): string {
  const page = isLegalLanguage(language) ? language : 'en';
  return page === 'en' ? `/${text}/` : `/${text}/${page}/`;
}

export function legalPath(text: LegalText, language: LegalLanguage): string {
  return `${legalHref(text, language).slice(1)}index.html`;
}
