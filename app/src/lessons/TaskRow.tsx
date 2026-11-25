import type { JSX, ReactNode } from 'react';
import * as styles from './task-row.css.ts';

export type RowState = { expanded: boolean; onToggle: () => void };

export function TaskRow({
  title,
  sub,
  expanded,
  onToggle,
  children,
}: { title: ReactNode; sub?: ReactNode; children: ReactNode } & RowState): JSX.Element {
  return (
    <li className={expanded ? styles.open : styles.item}>
      <button type="button" className={styles.row} aria-expanded={expanded} onClick={onToggle}>
        <span className={styles.title}>{title}</span>
        {sub !== undefined && <span className={styles.sub}>{sub}</span>}
      </button>
      {expanded && <div className={styles.detail}>{children}</div>}
    </li>
  );
}

export function Field({ label, children }: { label?: string; children: ReactNode }): JSX.Element {
  return (
    <p className={styles.field}>
      {label !== undefined && <span className={styles.label}>{label}</span>}
      <span className={styles.value}>{children}</span>
    </p>
  );
}
