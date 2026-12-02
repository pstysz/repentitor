import { Dialog } from '@base-ui/react/dialog';
import { type JSX, useRef } from 'react';
import type { Line } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import * as styles from './session.css.ts';

type Props = {
  open: boolean;
  line: Line;
  onSkip: () => void;
  onRemove?: (() => void) | undefined;
  onCancel: () => void;
};

export function SkipDialog({ open, line, onSkip, onRemove, onCancel }: Props): JSX.Element {
  const t = useT();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const skipped = useRef(false);
  const restoreFocus = (): boolean => {
    const keep = !skipped.current;
    skipped.current = false;
    return keep;
  };
  const skip = (): void => {
    skipped.current = true;
    onSkip();
  };
  const remove = (): void => {
    skipped.current = true;
    onRemove?.();
  };
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onCancel()}>
      <Dialog.Portal>
        <Dialog.Backdrop className={styles.scrim} />
        <Dialog.Viewport className={styles.dialogViewport}>
          <Dialog.Popup className={styles.dialog} data-line={line} initialFocus={cancelRef} finalFocus={restoreFocus}>
            <Dialog.Title className={styles.dialogTitle}>{t('session.skipDialog.title')}</Dialog.Title>
            <button type="button" className={styles.dialogPrimary} onClick={skip}>
              {t('session.skipDialog.session')}
            </button>
            <p className={styles.dialogNote}>{t('session.skipDialog.sessionNote')}</p>
            {onRemove && (
              <>
                <button type="button" className={styles.dialogDestructive} onClick={remove}>
                  {t('session.skipDialog.remove')}
                </button>
                <p className={styles.dialogNote}>{t('session.skipDialog.removeNote')}</p>
              </>
            )}
            <button ref={cancelRef} type="button" className={styles.plain} onClick={onCancel}>
              {t('session.skipDialog.cancel')}
            </button>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
