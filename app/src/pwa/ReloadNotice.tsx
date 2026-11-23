import { type JSX, useEffect, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { Notice } from '../notices/Notice.tsx';
import { useSession } from '../session.tsx';
import { secondary } from '../theme/button.css.ts';
import * as styles from './reload.css.ts';
import type { Updater } from './update.ts';

export type ReloadNoticeProps = { updater: Updater; setSessionActive(active: boolean): void };

export function ReloadNotice({ updater, setSessionActive }: ReloadNoticeProps): JSX.Element {
  const { active } = useSession();
  const t = useT();
  const [waiting, setWaiting] = useState(false);

  useEffect(() => updater.onWaiting(() => setWaiting(true)), [updater]);

  useEffect(() => {
    setSessionActive(active);
    if (!active) updater.sessionEnded();
  }, [active, updater, setSessionActive]);

  return (
    <div role="status" className={styles.slot}>
      {waiting && !active && (
        <Notice
          tone="info"
          title={t('update.ready')}
          actions={
            <button type="button" className={secondary} onClick={() => updater.accept()}>
              {t('update.reload')}
            </button>
          }
        />
      )}
    </div>
  );
}
