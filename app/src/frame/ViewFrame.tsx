import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { JSX, ReactNode } from 'react';
import { Link } from 'wouter';
import { useT } from '../i18n/LanguageProvider.tsx';
import { Roundel } from '../lessons/Roundel.tsx';
import { BackIcon } from '../nav/icons.tsx';
import { FlashSlot } from '../notices/flash.tsx';
import { ServiceBanner } from '../service/ServiceBanner.tsx';
import * as styles from './frame.css.ts';

export type Line = 'items' | 'grammar' | 'translations';

type Props = {
  title: string;
  back?: string;
  line?: Line;
  roundel?: Pick<LessonDoc, 'kind' | 'number'>;
  action?: ReactNode;
  wide?: boolean;
  banner?: boolean;
  children?: ReactNode;
};

export function ViewFrame({ title, back, line = 'items', roundel, action, wide = false, banner = true, children }: Props): JSX.Element {
  const t = useT();
  return (
    <>
      <header className={styles.band} data-line={line}>
        <div className={wide ? `${styles.bandInner} ${styles.bandInnerWide}` : styles.bandInner}>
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
      {banner && <ServiceBanner wide={wide} />}
      <FlashSlot />
      <div className={wide ? `${styles.insetColumn} ${styles.columnWide}` : styles.insetColumn}>{children}</div>
    </>
  );
}
