import type { JSX, ReactNode } from 'react';
import { Link } from 'wouter';
import { useT } from '../i18n/LanguageProvider.tsx';
import { BackIcon } from '../nav/icons.tsx';
import { FlashSlot } from '../notices/flash.tsx';
import * as styles from './frame.css.ts';

export function ViewFrame({ title, back, children }: { title: string; back?: string; children?: ReactNode }): JSX.Element {
  const t = useT();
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
      <FlashSlot />
      <div className={styles.column}>{children}</div>
    </>
  );
}
