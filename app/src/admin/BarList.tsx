import type { JSX } from 'react';
import { useLanguage } from '../i18n/LanguageProvider.tsx';
import * as styles from './telemetry.css.ts';

export function BarList({ rows, max, percent }: { rows: readonly { label: string; value: number }[]; max: number; percent: boolean }): JSX.Element {
  const language = useLanguage();
  const number = new Intl.NumberFormat(language);
  const share = (value: number): number => (max > 0 ? Math.min(1, value / max) : 0);
  const percentOf = new Intl.NumberFormat(language, { style: 'percent' });
  return (
    <ul className={styles.list}>
      {rows.map(({ label, value }) => (
        <li key={label} className={styles.row}>
          <span className={styles.label}>{label}</span>
          <span className={styles.track} aria-hidden="true">
            <span className={styles.fill} style={{ width: `${share(value) * 100}%` }} />
          </span>
          <span className={styles.figures}>
            <span className={styles.value}>{number.format(value)}</span>
            {percent && max > 0 && <span className={styles.percent}>{percentOf.format(share(value))}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
