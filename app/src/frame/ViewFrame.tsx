import type { JSX, ReactNode } from 'react';
import { Link } from 'wouter';
import { BackIcon } from '../nav/icons.tsx';
import * as styles from './frame.css.ts';

export function ViewFrame({ title, back, children }: { title: string; back?: string; children?: ReactNode }): JSX.Element {
  return (
    <>
      <header className={styles.band}>
        <div className={styles.bandInner}>
          {back && (
            <Link href={back} className={styles.back}>
              <BackIcon />
              Back
            </Link>
          )}
          <h1 className={styles.title}>{title}</h1>
        </div>
      </header>
      <div className={styles.column}>{children}</div>
    </>
  );
}
