import { AlertDialog } from '@base-ui/react/alert-dialog';
import { type JSX, useRef, useState } from 'react';
import { useAuthPort } from '../auth/auth.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useLearnerPort, useUnsyncedCount } from '../learner/LearnerData.tsx';
import { useToast } from '../notices/toast.tsx';
import { destructive, primary, spinner } from '../theme/button.css.ts';
import { SyncNote } from './SyncNote.tsx';
import * as styles from './sign-out.css.ts';
import { leave, SIGN_OUT_WAIT_MS, settlesWithin } from './sign-out.ts';

function deviceStorage(): Storage {
  try {
    return localStorage;
  } catch {
    return { length: 0 } as Storage;
  }
}

export function SignOut(): JSX.Element {
  const t = useT();
  const toast = useToast();
  const auth = useAuthPort();
  const learner = useLearnerPort();
  const count = useUnsyncedCount();
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState(false);
  const stay = useRef<HTMLButtonElement>(null);

  async function exit(): Promise<void> {
    setWarning(false);
    try {
      await leave({ close: () => learner.close(), signOut: () => auth.signOut(), storage: deviceStorage() });
    } catch {
      setBusy(false);
      toast(t('signOut.error'));
    }
  }

  async function start(): Promise<void> {
    if (busy) return;
    setBusy(true);
    const pending = Promise.resolve().then(() => learner.pendingWrites());
    if (await settlesWithin(pending, SIGN_OUT_WAIT_MS)) return exit();
    setWarning(true);
  }

  function cancel(): void {
    setWarning(false);
    setBusy(false);
  }

  return (
    <div className={styles.wrapper}>
      <SyncNote />
      <button type="button" className={destructive} disabled={busy} aria-busy={busy || undefined} onClick={start}>
        {busy && <span className={spinner} data-testid="spinner" aria-hidden="true" />}
        {t('signOut.button')}
      </button>
      <AlertDialog.Root open={warning} onOpenChange={(next) => !next && cancel()}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className={styles.scrim} />
          <AlertDialog.Viewport className={styles.viewport}>
            <AlertDialog.Popup className={styles.dialog} initialFocus={stay}>
              <AlertDialog.Title className={styles.title}>{t('signOut.dialog.title')}</AlertDialog.Title>
              <AlertDialog.Description className={styles.text}>
                {count > 0 ? t('signOut.dialog.text', { count }) : t('signOut.dialog.generic')}
              </AlertDialog.Description>
              <div className={styles.actions}>
                <button type="button" ref={stay} className={primary} onClick={cancel}>
                  {t('signOut.stay')}
                </button>
                <button type="button" className={destructive} onClick={exit}>
                  {t('signOut.anyway')}
                </button>
              </div>
            </AlertDialog.Popup>
          </AlertDialog.Viewport>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}
