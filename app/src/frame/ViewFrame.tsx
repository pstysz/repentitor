import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { JSX, ReactNode } from 'react';
import { Link } from 'wouter';
import { useT } from '../i18n/LanguageProvider.tsx';
import { Roundel } from '../lessons/Roundel.tsx';
import { BackIcon } from '../nav/icons.tsx';
import { FlashSlot } from '../notices/flash.tsx';
import * as styles from './frame.css.ts';

export type Line = 'items' | 'grammar' | 'translations';

type Props = {
  title: string;
  back?: string;
  line?: Line;
  roundel?: Pick<LessonDoc, 'kind' | 'number'>;
  action?: ReactNode;
  children?: ReactNode;
};

export function ViewFrame({ title, back, line = 'items', roundel, action, children }: Props): JSX.Element {
  const t = useT();
  return (
    <>
      <header className={styles.band} data-line={line}>
        <div className={styles.bandInner}>
          {back && (
            <Link href={back} className={styles.back}>
              <BackIcon />
              {t('frame.back')}
            </Link>
          )}
          {roundel && <Roundel lesson={roundel} band />}
          <h1 className={styles.title}>{title}</h1>
          {action && <div className={styles.action}>{action}</div>}
        </div>
      </header>
      <FlashSlot />
      <div className={styles.column}>{children}</div>
    </>
  );
}
