import type { JSX } from 'react';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { NewTabIcon } from '../nav/icons.tsx';
import { hidden } from '../training/session.css.ts';
import * as styles from './legal-links.css.ts';
import { type LegalText, legalHref } from './links.ts';

const ORDER: readonly LegalText[] = ['terms', 'privacy'];

export function LegalLinks(): JSX.Element {
  const t = useT();
  const language = useLanguage();
  return (
    <div className={styles.row}>
      {ORDER.map((text) => (
        <a key={text} className={styles.link} href={legalHref(text, language)} target="_blank" rel="noopener noreferrer">
          {t(`legal.${text}`)}{' '}
          <span className={styles.icon}>
            <NewTabIcon />
          </span>{' '}
          <span className={hidden}>{t('legal.newTab')}</span>
        </a>
      ))}
    </div>
  );
}
