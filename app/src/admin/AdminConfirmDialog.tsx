import { AlertDialog } from '@base-ui/react/alert-dialog';
import type { JSX } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import * as sheet from '../offline/sign-out.css.ts';
import { primary, spinner, textButton } from '../theme/button.css.ts';
import * as styles from './admin-confirm.css.ts';

type Props = {
  open: boolean;
  title: string;
  subjectLabel: string;
  subject: string;
  effects: string;
  verb: string;
  busyVerb: string;
  busy: boolean;
  failure: string | undefined;
  onConfirm: () => void;
  onCancel: () => void;
};

export function AdminConfirmDialog({
  open,
  title,
  subjectLabel,
  subject,
  effects,
  verb,
  busyVerb,
  busy,
  failure,
  onConfirm,
  onCancel,
}: Props): JSX.Element {
  const t = useT();
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && !busy && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={sheet.scrim} />
        <AlertDialog.Viewport className={sheet.viewport}>
          <AlertDialog.Popup className={sheet.dialog}>
            <AlertDialog.Title className={sheet.title}>{title}</AlertDialog.Title>
            <div className={styles.subject}>
              <span className={styles.subjectLabel}>{subjectLabel}</span>
              <span className={styles.subjectValue}>{subject}</span>
            </div>
            <AlertDialog.Description className={sheet.text}>{effects}</AlertDialog.Description>
            <div role="alert">{failure !== undefined && <p className={styles.failed}>{t('admin.confirm.failed', { code: failure })}</p>}</div>
            <div className={sheet.actions}>
              <button type="button" className={`${primary} ${styles.confirm}`} disabled={busy} aria-busy={busy || undefined} onClick={onConfirm}>
                {busy && <span className={spinner} aria-hidden="true" />}
                {busy ? busyVerb : verb}
              </button>
              <button type="button" className={`${textButton} ${styles.cancel}`} disabled={busy} onClick={onCancel}>
                {t('admin.confirm.cancel')}
              </button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Viewport>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
