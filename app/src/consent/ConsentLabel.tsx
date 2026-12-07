import type { JSX } from 'react';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { type LegalText, legalHref } from '../legal/links.ts';
import { hidden } from '../training/session.css.ts';
import * as styles from './consent.css.ts';

const TERMS = '';
const PRIVACY = '';
const MARKERS: Readonly<Record<string, LegalText>> = { [TERMS]: 'terms', [PRIVACY]: 'privacy' };

export function ConsentLabel(): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const message = t('consent.label', { terms: TERMS, privacy: PRIVACY });
  return (
    <span>
      {message.split(new RegExp(`(${TERMS}|${PRIVACY})`)).map((part) => {
        const text = MARKERS[part];
        if (text === undefined) return part;
        return (
          <a key={text} className={styles.link} href={legalHref(text, language)} target="_blank" rel="noopener noreferrer">
            {t(`consent.${text}`)}
            <span className={hidden}> {t('legal.newTab')}</span>
          </a>
        );
      })}
    </span>
  );
}
