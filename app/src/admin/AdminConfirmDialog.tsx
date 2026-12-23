import { AlertDialog } from '@base-ui/react/alert-dialog';
import { type JSX, type ReactNode, useId, useRef } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useOnline } from '../model/ModelCalls.tsx';
import { OfflineIcon } from '../nav/icons.tsx';
import * as sheet from '../offline/sign-out.css.ts';
import { destructive, primary, spinner, textButton } from '../theme/button.css.ts';
import { focusOffset, focusRing } from '../theme/constants.ts';
import { pressProps } from '../theme/press.ts';
import * as form from '../views/form.css.ts';
import * as styles from './admin-confirm.css.ts';

const ringRoom = Number.parseFloat(focusRing) + Number.parseFloat(focusOffset);

type Props = {
  open: boolean;
  title: string;
  subjectLabel: string;
  subject: string;
  detail?: string;
  effects: string;
  verb: string;
  busyVerb: string;
  keep?: string;
  cancel?: string | undefined;
  busy: boolean;
  invalid?: string | undefined;
  failure: string | undefined;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
};

export const codeOf = (error: unknown): string => {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return typeof code === 'string' ? code.replace(/^functions\//, '') : 'unknown';
};

export function AdminConfirmDialog({
  open,
  title,
  subjectLabel,
  subject,
  detail,
  effects,
  verb,
  busyVerb,
  keep,
  cancel,
  busy,
  invalid,
  failure,
  onConfirm,
  onCancel,
  children,
}: Props): JSX.Element {
  const t = useT();
  const online = useOnline();
  const lead = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const focusLead = (): false => {
    const button = lead.current;
    const box = popup.current;
    if (button === null || box === null) return false;
    button.focus({ preventScroll: true });
    const below = button.getBoundingClientRect().bottom + ringRoom - box.getBoundingClientRect().bottom;
    box.scrollTop = Math.max(0, Math.min(below, Number.parseFloat(getComputedStyle(box).paddingTop)));
    return false;
  };
  const offlineId = useId();
  const describedBy = [invalid, online ? undefined : offlineId].filter((id) => id !== undefined).join(' ');
  const action = (
    <button
      type="button"
      ref={keep === undefined ? lead : undefined}
      className={`${keep === undefined ? primary : destructive} ${styles.confirm}`}
      aria-describedby={describedBy || undefined}
      aria-busy={busy || undefined}
      {...pressProps(busy || !online || invalid !== undefined, onConfirm)}
    >
      {busy && <span className={spinner} aria-hidden="true" />}
      {busy ? busyVerb : verb}
    </button>
  );
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && !busy && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={sheet.scrim} />
        <AlertDialog.Viewport className={sheet.viewport}>
          <AlertDialog.Popup ref={popup} className={sheet.dialog} initialFocus={focusLead}>
            <AlertDialog.Title className={sheet.title}>{title}</AlertDialog.Title>
            <div className={styles.subject}>
              <span className={styles.subjectLabel}>{subjectLabel}</span>
              <span className={styles.subjectValue}>{subject}</span>
              {detail !== undefined && <span className={styles.detail}>{detail}</span>}
            </div>
            <AlertDialog.Description className={sheet.text}>{effects}</AlertDialog.Description>
            {children !== undefined && <div className={styles.fields}>{children}</div>}
            <div role="alert">{failure !== undefined && <p className={styles.failed}>{t('admin.confirm.failed', { code: failure })}</p>}</div>
            <div role="status">
              {!online && (
                <p id={offlineId} className={form.status}>
                  <span className={form.statusIcon}>
                    <OfflineIcon />
                  </span>
                  {t('admin.offline')}
                </p>
              )}
            </div>
            <div className={sheet.actions} data-reveal>
              {keep === undefined ? (
                <>
                  {action}
                  <button type="button" className={`${textButton} ${styles.cancel}`} disabled={busy} onClick={onCancel}>
                    {cancel ?? t('admin.confirm.cancel')}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" ref={lead} className={primary} disabled={busy} onClick={onCancel}>
                    {keep}
                  </button>
                  {action}
                </>
              )}
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Viewport>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
