import type { JSX } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import * as styles from './banner.css.ts';
import { useServiceState } from './ServiceState.tsx';

const icons = {
  maintenance: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 8h.01" />
    </>
  ),
  hardStop: (
    <>
      <path d="M12 3.5 2.5 20h19z" />
      <path d="M12 10v4" />
      <path d="M12 17h.01" />
    </>
  ),
};

export function ServiceBanner({ wide = false }: { wide?: boolean }): JSX.Element | null {
  const t = useT();
  const state = useServiceState();
  if (state === 'normal') return null;
  return (
    <div className={styles.banner[state]}>
      <div className={wide ? `${styles.inner} ${styles.innerWide}` : styles.inner}>
        <span className={styles.icon[state]}>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="24"
            height="24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {icons[state]}
          </svg>
        </span>
        <div className={styles.content}>
          <p className={styles.title}>{t(`service.${state}.title`)}</p>
          <p className={styles.text}>{t(`service.${state}.text`)}</p>
        </div>
      </div>
    </div>
  );
}
