import { createContext, type JSX, type ReactNode, useContext, useEffect, useMemo } from 'react';
import { catalogs } from './catalogs.ts';
import { pickLanguage } from './language.ts';
import { createTranslate, type Translate } from './translate.ts';

const TranslateContext = createContext<Translate>(createTranslate('en'));

export function LanguageProvider({ accountLanguage, children }: { accountLanguage?: string | undefined; children?: ReactNode }): JSX.Element {
  const browser = navigator.languages.length ? navigator.languages : [navigator.language];
  const language = pickLanguage(accountLanguage, browser, Object.keys(catalogs));
  const translate = useMemo(() => createTranslate(language), [language]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  return <TranslateContext value={translate}>{children}</TranslateContext>;
}

export function useT(): Translate {
  return useContext(TranslateContext);
}
