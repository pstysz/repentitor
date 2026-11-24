export const NATIVE_LANGUAGES: readonly string[] = [
  'ar',
  'bg',
  'bn',
  'cs',
  'da',
  'de',
  'el',
  'en',
  'es',
  'et',
  'fa',
  'fi',
  'fr',
  'he',
  'hi',
  'hr',
  'hu',
  'id',
  'it',
  'ja',
  'ko',
  'lt',
  'lv',
  'ms',
  'nb',
  'nl',
  'pl',
  'pt-BR',
  'pt-PT',
  'ro',
  'ru',
  'sk',
  'sl',
  'sr',
  'sv',
  'th',
  'tr',
  'uk',
  'vi',
  'zh-Hans',
  'zh-Hant',
];

export function languageOptions(display: string, current?: string): { code: string; name: string }[] {
  const names = new Intl.DisplayNames([display], { type: 'language' });
  const codes = current === undefined || NATIVE_LANGUAGES.includes(current) ? NATIVE_LANGUAGES : [...NATIVE_LANGUAGES, current];
  return codes.map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name, display));
}

export function defaultNativeLanguage(browser: readonly string[]): string | undefined {
  const byLowerCase = new Map(NATIVE_LANGUAGES.map((code) => [code.toLowerCase(), code]));
  for (const tag of browser) {
    const lower = tag.toLowerCase();
    const match = byLowerCase.get(lower) ?? byLowerCase.get(lower.split('-')[0] ?? '');
    if (match !== undefined) return match;
  }
  return undefined;
}
