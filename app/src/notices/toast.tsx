import { Toast } from '@base-ui/react/toast';
import { type ComponentProps, type JSX, type ReactNode, useCallback } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useSession } from '../session.tsx';
import { TOAST_MS } from './durations.ts';
import { Notice } from './Notice.tsx';
import * as styles from './notice.css.ts';

function PlainRoot({ role: _dialog, 'aria-modal': _dialogOnly, ...props }: ComponentProps<'div'>): JSX.Element {
  return <div {...props} />;
}

function Toasts(): JSX.Element {
  const { toasts } = Toast.useToastManager();
  const { active, toastSlot } = useSession();
  const t = useT();
  const slot = active ? toastSlot : null;
  const viewport = slot ? styles.toastViewportInSlot : active ? styles.toastViewportBare : styles.toastViewport;
  return (
    <Toast.Portal container={slot ?? undefined}>
      <Toast.Viewport className={viewport} aria-label={t('toast.label')}>
        {toasts.map((toast) => (
          <Toast.Root key={toast.id} toast={toast} render={<PlainRoot />} className={styles.toastRoot}>
            <Notice tone="info" title={String(toast.title)} />
          </Toast.Root>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  );
}

export function ToastProvider({ children }: { children?: ReactNode }): JSX.Element {
  return (
    <Toast.Provider timeout={TOAST_MS}>
      {children}
      <Toasts />
    </Toast.Provider>
  );
}

export function ToastSlot(): JSX.Element {
  const { setToastSlot } = useSession();
  return <div ref={setToastSlot} className={styles.toastSlot} />;
}

export function useToast(): (message: string) => void {
  const { add } = Toast.useToastManager();
  return useCallback((message: string) => add({ title: message }), [add]);
}
