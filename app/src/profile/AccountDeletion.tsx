import { AlertDialog } from '@base-ui/react/alert-dialog';
import { createContext, type JSX, type ReactNode, useCallback, useContext, useId, useMemo, useRef, useState } from 'react';
import { useHashLocation } from 'wouter/use-hash-location';
import { useAuthPort } from '../auth/auth.tsx';
import type { MessageKey } from '../i18n/catalogs.ts';
import { useT } from '../i18n/LanguageProvider.tsx';
import { deviceStorage } from '../learner/LearnerData.tsx';
import type { LearnerPort } from '../learner/port.ts';
import { useCallable } from '../model/ModelCalls.tsx';
import { ChevronIcon, OfflineIcon } from '../nav/icons.tsx';
import * as sheet from '../offline/sign-out.css.ts';
import { leave, reloadTab } from '../offline/sign-out.ts';
import { usePush } from '../push/PushContext.tsx';
import { destructive, primary, spinner, textButton } from '../theme/button.css.ts';
import * as form from '../views/form.css.ts';
import * as styles from './account-deletion.css.ts';

const DELETE_ACCOUNT_TIMEOUT_MS = 70_000;

const REFUSED_BEFORE_DELETE = new Set([
  'functions/failed-precondition',
  'functions/unauthenticated',
  'functions/invalid-argument',
  'functions/permission-denied',
]);

type Step = 'first' | 'confirm' | 'signIn' | 'deleting' | 'failed';

const TITLES: Record<Step, MessageKey> = {
  first: 'accountDeletion.title',
  confirm: 'accountDeletion.title',
  signIn: 'accountDeletion.signIn.title',
  deleting: 'accountDeletion.deleting.title',
  failed: 'accountDeletion.failed.title',
};

const AccountDeletionContext = createContext<{ open(): void }>({ open: () => undefined });

export function useAccountDeletion(): { open(): void } {
  return useContext(AccountDeletionContext);
}

export function AccountDeletionProvider({ learner, children }: { learner: LearnerPort; children?: ReactNode }): JSX.Element {
  const t = useT();
  const auth = useAuthPort();
  const { push } = usePush();
  const { online, call } = useCallable('deleteAccount', DELETE_ACCOUNT_TIMEOUT_MS);
  const [, navigate] = useHashLocation();
  const offlineId = useId();
  const noteId = useId();
  const [shown, setShown] = useState(false);
  const [step, setStep] = useState<Step>('first');
  const [signInFailed, setSignInFailed] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const attempt = useRef(0);
  const leaving = useRef(false);
  const heading = TITLES[step];
  const value = useMemo(
    () => ({
      open: () => {
        attempt.current++;
        setStep('first');
        setSignInFailed(false);
        setShown(true);
      },
    }),
    [],
  );

  const focusTitle = useCallback((node: HTMLHeadingElement | null) => {
    titleRef.current = node;
    node?.focus();
  }, []);

  function close(): void {
    attempt.current++;
    setShown(false);
  }

  function openExport(): void {
    close();
    navigate('/export');
  }

  async function exit(): Promise<void> {
    if (leaving.current) return;
    leaving.current = true;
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

  function refuseSignIn(): void {
    setSignInFailed(true);
    setStep('first');
  }

  async function confirm(): Promise<void> {
    if (call === null) return;
    const current = ++attempt.current;
    setSignInFailed(false);
    setStep('signIn');
    try {
      await auth.reauthenticate();
    } catch {
      if (current === attempt.current) refuseSignIn();
      return;
    }
    if (current !== attempt.current) return;
    setStep('deleting');
    try {
      await call({});
    } catch (error) {
      if (REFUSED_BEFORE_DELETE.has((error as { code?: unknown }).code as string)) refuseSignIn();
      else setStep('failed');
      return;
    }
    await exit();
  }

  const available = online && call !== null;
  const choosing = step === 'first' || step === 'confirm';
  const describedBy = [step === 'confirm' ? noteId : undefined, online ? undefined : offlineId].filter(Boolean).join(' ') || undefined;

  return (
    <AccountDeletionContext value={value}>
      {children}
      <AlertDialog.Root open={shown} onOpenChange={(next) => !next && (choosing || step === 'signIn') && close()}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className={sheet.scrim} />
          <AlertDialog.Viewport className={sheet.viewport}>
            <AlertDialog.Popup className={sheet.dialog} initialFocus={titleRef}>
              <AlertDialog.Title key={heading} ref={focusTitle} tabIndex={-1} className={styles.title}>
                {t(heading)}
              </AlertDialog.Title>
              {choosing && (
                <>
                  <AlertDialog.Description render={<div />} className={styles.paragraphs}>
                    <p className={sheet.text}>{t('accountDeletion.text')}</p>
                    <p className={sheet.text}>{t('accountDeletion.warning')}</p>
                  </AlertDialog.Description>
                  <button type="button" className={`${textButton} ${styles.exportLink}`} onClick={openExport}>
                    {t('accountDeletion.export')}
                    <span className={styles.exportChevron}>
                      <ChevronIcon />
                    </span>
                  </button>
                  <div role="alert">{signInFailed && <p className={styles.failed}>{t('accountDeletion.signInFailed')}</p>}</div>
                  <div role="status">
                    {!online && (
                      <p id={offlineId} className={form.status}>
                        <span className={form.statusIcon}>
                          <OfflineIcon />
                        </span>
                        {t('accountDeletion.offline')}
                      </p>
                    )}
                  </div>
                  {step === 'confirm' && (
                    <p id={noteId} className={form.status}>
                      {t('accountDeletion.confirmNote')}
                    </p>
                  )}
                  <div className={sheet.actions}>
                    <button type="button" className={primary} onClick={close}>
                      {t('accountDeletion.keep')}
                    </button>
                    <button
                      type="button"
                      className={destructive}
                      disabled={!available}
                      aria-describedby={describedBy}
                      onClick={step === 'first' ? () => setStep('confirm') : confirm}
                    >
                      {t(step === 'first' ? 'accountDeletion.delete' : 'accountDeletion.confirm')}
                    </button>
                  </div>
                </>
              )}
              {step === 'signIn' && (
                <>
                  <p role="status" className={form.status}>
                    <span className={spinner} aria-hidden="true" />
                    {t('accountDeletion.signIn.busy')}
                  </p>
                  <AlertDialog.Description className={sheet.text}>{t('accountDeletion.signIn.text')}</AlertDialog.Description>
                  <div className={sheet.actions}>
                    <button type="button" className={`${textButton} ${styles.plain}`} onClick={close}>
                      {t('accountDeletion.cancel')}
                    </button>
                  </div>
                </>
              )}
              {step === 'deleting' && (
                <>
                  <p role="status" className={form.status}>
                    <span className={spinner} aria-hidden="true" />
                    {t('accountDeletion.deleting.busy')}
                  </p>
                  <AlertDialog.Description className={sheet.text}>{t('accountDeletion.deleting.text')}</AlertDialog.Description>
                </>
              )}
              {step === 'failed' && (
                <>
                  <AlertDialog.Description className={sheet.text}>{t('accountDeletion.failed.text')}</AlertDialog.Description>
                  <div className={sheet.actions}>
                    <button type="button" className={`${textButton} ${styles.plain}`} onClick={exit}>
                      {t('signOut.button')}
                    </button>
                  </div>
                </>
              )}
            </AlertDialog.Popup>
          </AlertDialog.Viewport>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </AccountDeletionContext>
  );
}
