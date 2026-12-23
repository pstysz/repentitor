import { createContext, type JSX, type ReactNode, type RefObject, useContext, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useOnline } from '../model/ModelCalls.tsx';
import { spinner, textButton } from '../theme/button.css.ts';
import { pressProps } from '../theme/press.ts';
import { hidden } from '../training/session.css.ts';
import { useAdminPort } from './AdminData.tsx';
import * as styles from './admin.css.ts';
import type { AdminPort, Cursor, Page } from './port.ts';

type Older = 'idle' | 'busy' | 'failed';

export const offlineLineId = 'admin-offline-line';

export const PanelShown = createContext(true);

type Read<T> = (port: AdminPort, ...after: [Cursor?]) => Promise<Page<T>>;

export function usePages<T>(read: Read<T>): {
  page: Page<T> | 'failed' | null;
  older: Older;
  reload: () => void;
  showOlder: (after: Cursor, onAppend?: (entries: T[]) => void) => Promise<T[]>;
} {
  const port = useAdminPort();
  const online = useOnline();
  const [loaded, setLoaded] = useState<Page<T> | 'failed' | null>(null);
  const [older, setOlder] = useState<Older>('idle');
  const cursor = useRef<Cursor | null>(null);
  const start = useEffectEvent(read);
  const shown = useContext(PanelShown);

  useEffect(() => {
    if (shown && online) setLoaded((current) => (current === 'failed' ? null : current));
  }, [shown, online]);

  useEffect(() => {
    if (port === undefined || !online || loaded !== null) return undefined;
    let live = true;
    start(port).then(
      (page) => {
        if (!live) return;
        cursor.current = page.next;
        setLoaded(page);
      },
      () => {
        if (live) setLoaded('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [port, online, loaded]);

  function reload(): void {
    cursor.current = null;
    setLoaded(null);
    setOlder('idle');
  }

  async function showOlder(after: Cursor, onAppend?: (entries: T[]) => void): Promise<T[]> {
    if (port === undefined) return [];
    setOlder('busy');
    try {
      const page = await read(port, after);
      if (cursor.current !== after) return [];
      cursor.current = page.next;
      setLoaded((current) =>
        current === null || current === 'failed' ? current : { entries: [...current.entries, ...page.entries], next: page.next },
      );
      setOlder('idle');
      onAppend?.(page.entries);
      return page.entries;
    } catch {
      if (cursor.current === after) setOlder('failed');
      return [];
    }
  }

  return { page: port === undefined ? 'failed' : loaded, older, reload, showOlder };
}

export function ShowOlder({
  older,
  error,
  note,
  held,
  onShow,
  buttonRef,
}: {
  older: Older;
  error: ReactNode;
  note?: ReactNode;
  held?: boolean;
  onShow: () => void;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}): JSX.Element {
  const t = useT();
  const online = useOnline();
  const off = !online || older === 'busy';
  return (
    <div className={styles.more}>
      <div role="status" className={older === 'busy' ? `${styles.statusSlot} ${hidden}` : styles.statusSlot}>
        {online && (older === 'failed' ? error : older === 'busy' ? <p aria-hidden={held || undefined}>{t('admin.audit.older.busy')}</p> : note)}
      </div>
      <button
        ref={buttonRef}
        type="button"
        className={`${textButton} ${styles.older}`}
        {...pressProps(off, onShow)}
        aria-busy={older === 'busy' ? true : undefined}
        aria-describedby={online ? undefined : offlineLineId}
      >
        {older === 'busy' && <span className={spinner} aria-hidden="true" />}
        {t('admin.audit.older')}
      </button>
    </div>
  );
}
