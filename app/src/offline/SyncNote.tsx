import type { JSX } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useUnsyncedCount } from '../learner/LearnerData.tsx';
import * as styles from './offline.css.ts';

export function SyncNote(): JSX.Element | null {
  const t = useT();
  const count = useUnsyncedCount();
  if (count === 0) return null;
  return (
    <p className={styles.note}>
      <span className={styles.icon}>
        <svg aria-hidden="true" viewBox="0 0 28 28" width="16" height="16" fill="currentColor">
          <circle cx="14" cy="14" r="13" />
          <path className={styles.mark} d="M14 7.5v8.5M14 20.5v.01" strokeWidth="3" strokeLinecap="round" fill="none" />
        </svg>
      </span>
      {t('offline.unsynced', { count })}
    </p>
  );
}
