import type { AuditResult } from '@repentitor/core/store/audit-log';
import { type JSX, type ReactNode, type Ref, useEffect, useMemo, useRef, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { useOnline } from '../model/ModelCalls.tsx';
import { CheckIcon, OfflineIcon } from '../nav/icons.tsx';
import * as form from '../views/form.css.ts';
import * as library from '../views/library.css.ts';
import * as styles from './admin.css.ts';
import { ShowOlder, usePages } from './pages.tsx';
import type { AuditRow, Cursor } from './port.ts';

const COLUMNS = ['at', 'action', 'actor', 'details', 'result'] as const;

const NO_ROW = '';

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

function Failure({ text }: { text: 'admin.audit.failed' | 'admin.audit.olderFailed' }): JSX.Element {
  const t = useT();
  return (
    <p className={form.status}>
      <span className={form.statusIcon}>
        <OfflineIcon />
      </span>
      {t(text)}
    </p>
  );
}

export function AuditLog(): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const online = useOnline();
  const { page: loaded, older, showOlder } = usePages((port, ...after) => port.auditLog(...after));
  const [focusId, setFocusId] = useState<string | null>(null);
  const focusTarget = useRef<HTMLLIElement>(null);
  const format = useMemo(() => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short', timeZone }), [language, timeZone]);

  useEffect(() => {
    if (focusId !== null) focusTarget.current?.focus();
  }, [focusId]);

  async function appendOlder(after: Cursor): Promise<void> {
    setFocusId(null);
    const [first] = await showOlder(after);
    setFocusId(first?.id ?? NO_ROW);
  }

  const page = loaded === null || loaded === 'failed' ? undefined : loaded;
  const next = page?.next ?? null;
  const target = focusId === NO_ROW && next === null ? page?.entries.at(-1)?.id : focusId;
  return (
    <>
      <div role="status">
        {loaded === 'failed' && <Failure text="admin.audit.failed" />}
        {page?.entries.length === 0 && <p className={library.empty}>{t('admin.audit.empty')}</p>}
      </div>
      {loaded === null && online && <Loading />}
      {page !== undefined && page.entries.length > 0 && (
        <>
          <div className={styles.head} aria-hidden="true">
            {COLUMNS.map((column) => (
              <span key={column}>{t(`admin.audit.col.${column}`)}</span>
            ))}
          </div>
          <ul className={styles.list}>
            {page.entries.map((row) => (
              <Entry key={row.id} row={row} format={format} focusRef={row.id === target ? focusTarget : undefined} />
            ))}
          </ul>
          {next !== null && <ShowOlder older={older} error={<Failure text="admin.audit.olderFailed" />} onShow={() => void appendOlder(next)} />}
        </>
      )}
    </>
  );
}
