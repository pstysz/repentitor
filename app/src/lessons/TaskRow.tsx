import type { JSX, ReactNode } from 'react';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { chip } from './chip.css.ts';
import { formatRemovalDate } from './lessons.ts';
import * as styles from './task-row.css.ts';

type RowRemoval = { at: number | null; ready: boolean; onRemove: () => void; onRestore: () => void };

export type RowProps = { expanded: boolean; onToggle: () => void; removal: RowRemoval };

export function TaskRow({
  title,
  sub,
  expanded,
  onToggle,
  removal,
  children,
}: { title: ReactNode; sub?: ReactNode; children: ReactNode } & RowProps): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  return (
    <li className={expanded ? styles.open : styles.item}>
      <button
        type="button"
        className={removal.at === null ? styles.row : `${styles.row} ${styles.removed}`}
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <span className={styles.title}>
          {title}
          {removal.at !== null && <span className={`${chip.plain} ${styles.mark}`}>{t('lesson.removed')}</span>}
        </span>
        {sub !== undefined && <span className={styles.sub}>{sub}</span>}
      </button>
      {expanded && (
        <div className={styles.detail}>
          {children}
          {removal.at !== null && (
            <p className={styles.note}>{t('lesson.removedSince', { date: formatRemovalDate(removal.at, timeZone, language) })}</p>
          )}
          <button
            type="button"
            className={removal.at === null ? styles.removeButton : styles.restoreButton}
            disabled={!removal.ready}
            onClick={removal.at === null ? removal.onRemove : removal.onRestore}
            onKeyDown={(event) => event.repeat && event.preventDefault()}
          >
            {t(removal.at === null ? 'lesson.remove' : 'lesson.restore')}
          </button>
        </div>
      )}
    </li>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <p className={styles.field}>
      <span className={styles.label}>{label}</span>
      <span className={styles.value}>{children}</span>
    </p>
  );
}
