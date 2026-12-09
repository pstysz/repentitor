import { type JSX, useEffect, useId, useRef, useState } from 'react';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import * as links from '../legal/legal-links.css.ts';
import { legalHref } from '../legal/links.ts';
import { NewTabIcon } from '../nav/icons.tsx';
import { primary, secondary } from '../theme/button.css.ts';
import { hidden } from '../training/session.css.ts';
import * as styles from './storage-consent.css.ts';

export function StorageConsent({ onAccept }: { onAccept(): void }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const [refused, setRefused] = useState(false);
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const shown = useRef(refused);

  useEffect(() => {
    if (shown.current === refused) return;
    shown.current = refused;
    title.current?.focus();
  }, [refused]);

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby={titleId}>
        <div className={styles.line} aria-hidden="true">
          <span className={styles.stop} />
          <span className={styles.bar} />
          <span className={styles.stop} />
        </div>
        <h1 id={titleId} ref={title} tabIndex={-1} className={styles.title}>
          {t(refused ? 'storageConsent.refused.title' : 'storageConsent.title')}
        </h1>
        <p className={styles.text}>{t(refused ? 'storageConsent.refused.text' : 'storageConsent.text')}</p>
        <a className={`${links.link} ${styles.link}`} href={legalHref('privacy', language)} target="_blank" rel="noopener noreferrer">
          {t('legal.privacy')}{' '}
          <span className={links.icon}>
            <NewTabIcon />
          </span>{' '}
          <span className={hidden}>{t('legal.newTab')}</span>
        </a>
        <div className={styles.actions}>
          {refused ? (
            <button type="button" className={primary} onClick={() => setRefused(false)}>
              {t('storageConsent.back')}
            </button>
          ) : (
            <>
              <button type="button" className={primary} onClick={onAccept}>
                {t('storageConsent.accept')}
              </button>
              <button type="button" className={secondary} onClick={() => setRefused(true)}>
                {t('storageConsent.refuse')}
              </button>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
