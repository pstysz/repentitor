import { AlertDialog } from '@base-ui/react/alert-dialog';
import { type JSX, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useAuthPort, useAuthUser } from '../auth/auth.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { deviceStorage, useLearnerPort, useUnsyncedCount } from '../learner/LearnerData.tsx';
import { usePush } from '../push/PushContext.tsx';
import { destructive, primary, spinner } from '../theme/button.css.ts';
import { pressProps } from '../theme/press.ts';
import { SyncNote } from './SyncNote.tsx';
import * as styles from './sign-out.css.ts';
import { leave, reloadTab, SIGN_OUT_WAIT_MS, settlesWithin } from './sign-out.ts';

export function SignOut({ className = styles.wrapper }: { className?: string }): JSX.Element {
  const t = useT();
  const auth = useAuthPort();
  const { uid } = useAuthUser();
  const { push } = usePush();
  const learner = useLearnerPort();
  const count = useUnsyncedCount();
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState(false);
  const stay = useRef<HTMLButtonElement>(null);
  const watched = useRef<Promise<void> | null>(null);
  const leaving = useRef(false);
  const unmounted = useRef(false);
  const forgotten = useRef(false);

  function abandon(): void {
    if (!forgotten.current || leaving.current) return;
    forgotten.current = false;
    push?.restore(uid);
  }

  const abandonAtUnmount = useEffectEvent(abandon);

  useEffect(() => {
    unmounted.current = false;
    return () => {
      unmounted.current = true;
      abandonAtUnmount();
    };
  }, []);

  async function exit(): Promise<void> {
    if (leaving.current) return;
    leaving.current = true;
    watched.current = null;
    setWarning(false);
    try {
      await leave({
        close: () => learner.close(),
        release: push && (() => push.release()),
        signOut: () => auth.signOut(),
        storage: deviceStorage(),
      });
    } catch {
      reloadTab();
    }
  }

  async function start(): Promise<void> {
    if (busy) return;
    setBusy(true);
    forgotten.current = true;
    push?.forget(uid).catch(() => undefined);
    const pending = Promise.resolve().then(() => learner.pendingWrites());
    const settled = await settlesWithin(pending, SIGN_OUT_WAIT_MS);
    if (unmounted.current) {
      abandon();
      return;
    }
    if (settled) return exit();
    watched.current = pending;
    setWarning(true);
    pending.then(
      () => {
        if (!unmounted.current && watched.current === pending) void exit();
      },
      () => undefined,
    );
  }

  function cancel(): void {
    abandon();
    watched.current = null;
    setWarning(false);
    setBusy(false);
  }

  return (
    <div className={className}>
      <SyncNote />
      <button type="button" className={styles.trigger} aria-busy={busy || undefined} {...pressProps(busy, start)}>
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
