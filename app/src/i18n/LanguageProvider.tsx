import { createContext, type JSX, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { browserLanguage } from './browser-language.ts';
import { catalogs } from './catalogs.ts';
import { pickLanguage } from './language.ts';
import { createTranslate, type Translate } from './translate.ts';

type SetAccountLanguage = (language: string | undefined) => void;

const TranslateContext = createContext<Translate>(createTranslate('en'));
const LanguageContext = createContext('en');
const SetAccountLanguageContext = createContext<SetAccountLanguage>(() => undefined);

export function LanguageProvider({ children }: { children?: ReactNode }): JSX.Element {
  const [account, setAccount] = useState<string | undefined>();
  const setAccountLanguage = useCallback<SetAccountLanguage>((language) => setAccount(language), []);
  const language = pickLanguage(account, [browserLanguage()], Object.keys(catalogs));
  const translate = useMemo(() => createTranslate(language), [language]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  return (
    <SetAccountLanguageContext value={setAccountLanguage}>
      <LanguageContext value={language}>
        <TranslateContext value={translate}>{children}</TranslateContext>
      </LanguageContext>
    </SetAccountLanguageContext>
  );
}

export function useT(): Translate {
  return useContext(TranslateContext);
}

export function useLanguage(): string {
  return useContext(LanguageContext);
}

export function useSetAccountLanguage(): SetAccountLanguage {
  return useContext(SetAccountLanguageContext);
}
