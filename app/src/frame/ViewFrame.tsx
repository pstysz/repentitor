import type { JSX, ReactNode } from 'react';
import { Link } from 'wouter';
import { t } from '../i18n/t.ts';
import { BackIcon } from '../nav/icons.tsx';
import { FlashSlot } from '../notices/flash.tsx';
import * as styles from './frame.css.ts';

export function ViewFrame({ title, back, children }: { title: string; back?: string; children?: ReactNode }): JSX.Element {
  return (
    <>
      <header className={styles.band}>
        <div className={styles.bandInner}>
          {back && (
            <Link href={back} className={styles.back}>
              <BackIcon />
              {t('frame.back')}
            </Link>
          )}
          <h1 className={styles.title}>{title}</h1>
        </div>
      </header>
      <div className={styles.column}>
        <FlashSlot />
        {children}
      </div>
    </>
  );
}
