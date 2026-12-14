import { AlertDialog } from '@base-ui/react/alert-dialog';
import { type JSX, type ReactNode, type RefObject, useRef, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useOnline } from '../model/ModelCalls.tsx';
import * as dialog from '../offline/sign-out.css.ts';
import { destructive, primary, spinner } from '../theme/button.css.ts';
import { plain } from '../training/session.css.ts';
import * as styles from './admin.css.ts';

type Props = {
  open: boolean;
  title: string;
  subject: { label: string; value: string; detail?: string };
  effects: string[];
  action: string;
  busy: string;
  keep?: string;
  run: () => Promise<void>;
  onClose: () => void;
  onDone: () => void;
  children?: ReactNode;
};

const codeOf = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code.replace(/^functions\//, '') : 'unknown';
};

export function AdminConfirm(props: Props): JSX.Element {
  const lead = useRef<HTMLButtonElement>(null);
  return (
    <AlertDialog.Root open={props.open} onOpenChange={(next) => !next && props.onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={dialog.scrim} />
        <AlertDialog.Viewport className={dialog.viewport}>
          <AlertDialog.Popup className={dialog.dialog} initialFocus={lead}>
            <Body {...props} lead={lead} />
          </AlertDialog.Popup>
        </AlertDialog.Viewport>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

function Body({
  title,
  subject,
  effects,
  action,
  busy,
  keep,
  run,
  onClose,
  onDone,
  children,
  lead,
}: Props & { lead: RefObject<HTMLButtonElement | null> }): JSX.Element {
  const t = useT();
  const online = useOnline();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  async function confirm(): Promise<void> {
    setPending(true);
    setFailed(null);
    try {
      await run();
    } catch (error) {
      setFailed(codeOf(error));
      setPending(false);
      return;
    }
    onDone();
  }

  const act = (
    <button
      type="button"
      ref={keep === undefined ? lead : undefined}
      className={`${keep === undefined ? primary : destructive} ${styles.confirmAction}`}
      disabled={!online || pending}
      aria-busy={pending || undefined}
      onClick={confirm}
    >
      {pending && <span className={spinner} aria-hidden="true" />}
      {pending ? busy : action}
    </button>
  );

  return (
    <>
      <AlertDialog.Title className={dialog.title}>{title}</AlertDialog.Title>
      <div className={styles.subject}>
        <span className={styles.detail}>{subject.label}</span>
        <span className={styles.subjectValue}>{subject.value}</span>
        {subject.detail !== undefined && <span className={styles.detail}>{subject.detail}</span>}
      </div>
      <AlertDialog.Description render={<div />} className={styles.effects}>
        {effects.map((effect) => (
          <p key={effect} className={dialog.text}>
            {effect}
          </p>
        ))}
      </AlertDialog.Description>
      {children !== undefined && <div className={styles.fields}>{children}</div>}
      {failed !== null && (
        <p role="status" className={styles.confirmFailed}>
          {t('admin.confirm.failed', { code: failed })}
        </p>
      )}
      <div className={dialog.actions}>
        {keep === undefined ? (
          <>
            {act}
            <button type="button" className={plain} disabled={pending} onClick={onClose}>
              {t('admin.confirm.cancel')}
            </button>
          </>
        ) : (
          <>
            <button type="button" ref={lead} className={primary} disabled={pending} onClick={onClose}>
              {keep}
            </button>
            {act}
          </>
        )}
      </div>
    </>
  );
}
