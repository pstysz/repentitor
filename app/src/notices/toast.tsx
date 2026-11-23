import { Toast } from '@base-ui/react/toast';
import { type ComponentProps, type JSX, type ReactNode, useCallback } from 'react';
import { t } from '../i18n/t.ts';
import { useSession } from '../session.tsx';
import { TOAST_MS } from './durations.ts';
import { Notice } from './Notice.tsx';
import * as styles from './notice.css.ts';

function StatusRoot({ 'aria-modal': _dialogOnly, ...props }: ComponentProps<'div'>): JSX.Element {
  return <div {...props} role="status" />;
}

function Toasts(): JSX.Element {
  const { toasts } = Toast.useToastManager();
  const { active } = useSession();
  return (
    <Toast.Portal>
      <Toast.Viewport className={active ? styles.toastViewportBare : styles.toastViewport} aria-label={t('toast.label')}>
        {toasts.map((toast) => (
          <Toast.Root key={toast.id} toast={toast} render={<StatusRoot />} className={styles.toastRoot}>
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

export function useToast(): (message: string) => void {
  const { add } = Toast.useToastManager();
  return useCallback((message: string) => add({ title: message }), [add]);
}
