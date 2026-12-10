import type { AuditResult } from '@repentitor/core/store/audit-log';
import { type JSX, type ReactNode, type Ref, useEffect, useMemo, useRef, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { useOnline } from '../model/ModelCalls.tsx';
import { CheckIcon, OfflineIcon } from '../nav/icons.tsx';
import { spinner, textButton } from '../theme/button.css.ts';
import * as form from '../views/form.css.ts';
import * as library from '../views/library.css.ts';
import { useAdminPort } from './AdminData.tsx';
import * as styles from './admin.css.ts';
import type { AuditPage, AuditRow, Cursor } from './port.ts';

const COLUMNS = ['at', 'action', 'actor', 'details', 'result'] as const;

type Older = 'idle' | 'busy' | 'failed';

function Mark({ children }: { children: ReactNode }): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

function ResultChip({ result }: { result: AuditResult }): JSX.Element {
  const t = useT();
  if (result === 'ok') {
    return (
      <span className={styles.result.ok}>
        <CheckIcon />
        {t('admin.audit.result.ok')}
      </span>
    );
  }
  if (result === 'pending') {
    return (
      <span className={styles.result.pending}>
        <Mark>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </Mark>
        {t('admin.audit.result.pending')}
      </span>
    );
  }
  return (
    <span className={styles.result.failed}>
      <Mark>
        <path d="M6 6l12 12M18 6L6 18" />
      </Mark>
      {t('admin.audit.result.failed', { code: result.failed })}
    </span>
  );
}

function Entry({ row, format, focusRef }: { row: AuditRow; format: Intl.DateTimeFormat; focusRef?: Ref<HTMLLIElement> | undefined }): JSX.Element {
  const t = useT();
  const pairs = Object.entries(row.details);
  return (
    <li className={styles.row} ref={focusRef} tabIndex={focusRef === undefined ? undefined : -1}>
      <span className={`${library.title} ${styles.action}`}>{row.action}</span>
      <span className={styles.chips}>
        <span className={styles.actor}>{t(`admin.audit.actor.${row.actor}`)}</span>
        <ResultChip result={row.result} />
      </span>
      <time className={styles.time} dateTime={new Date(row.at).toISOString()}>
        {format.format(row.at)}
      </time>
      {pairs.length > 0 && (
        <span className={styles.details}>
          {pairs.map(([key, value]) => (
            <span key={key}>{`${key} ${value}`}</span>
          ))}
        </span>
      )}
    </li>
  );
}

function Failure(): JSX.Element {
  const t = useT();
  return (
    <div role="status">
      <p className={form.status}>
        <span className={form.statusIcon}>
          <OfflineIcon />
        </span>
        {t('admin.audit.failed')}
      </p>
    </div>
  );
}

export function AuditLog(): JSX.Element | null {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const port = useAdminPort();
  const online = useOnline();
  const [loaded, setLoaded] = useState<AuditPage | 'failed' | null>(null);
  const [older, setOlder] = useState<Older>('idle');
  const [focusId, setFocusId] = useState<string | null>(null);
  const focusTarget = useRef<HTMLLIElement>(null);
  const format = useMemo(() => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short', timeZone }), [language, timeZone]);

  useEffect(() => {
    if (port === undefined || !online || loaded !== null) return undefined;
    let live = true;
    port.auditLog().then(
      (page) => {
        if (live) setLoaded(page);
      },
      () => {
        if (live) setLoaded('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [port, online, loaded]);

  useEffect(() => {
    if (focusId !== null) focusTarget.current?.focus();
  }, [focusId]);

  async function showOlder(after: Cursor): Promise<void> {
    if (port === undefined) return;
    setOlder('busy');
    try {
      const page = await port.auditLog(after);
      setLoaded((current) =>
        current === null || current === 'failed' ? current : { entries: [...current.entries, ...page.entries], next: page.next },
      );
      setFocusId(page.entries[0]?.id ?? null);
      setOlder('idle');
    } catch {
      setOlder('failed');
    }
  }

  if (port === undefined || loaded === 'failed') return <Failure />;
  if (loaded === null) return online ? <Loading /> : null;
  if (loaded.entries.length === 0) {
    return (
      <p role="status" className={library.empty}>
        {t('admin.audit.empty')}
      </p>
    );
  }
  const { next } = loaded;
  return (
    <>
      <div className={styles.head} aria-hidden="true">
        {COLUMNS.map((column) => (
          <span key={column}>{t(`admin.audit.col.${column}`)}</span>
        ))}
      </div>
      <ul className={styles.list}>
        {loaded.entries.map((row) => (
          <Entry key={row.id} row={row} format={format} focusRef={row.id === focusId ? focusTarget : undefined} />
        ))}
      </ul>
      {(next !== null || older === 'failed') && (
        <div className={styles.more}>
          {older === 'failed' && <Failure />}
          {next !== null && (
            <button
              type="button"
              className={`${textButton} ${styles.older}`}
              disabled={!online || older === 'busy'}
              aria-busy={older === 'busy' ? true : undefined}
              onClick={() => void showOlder(next)}
            >
              {older === 'busy' && <span className={spinner} aria-hidden="true" />}
              {t('admin.audit.older')}
            </button>
          )}
        </div>
      )}
    </>
  );
}
