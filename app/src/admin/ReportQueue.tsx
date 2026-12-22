import { parseKey } from '@repentitor/core/entry/key';
import { type JSX, type RefObject, useEffect, useRef, useState } from 'react';
import { ANNOUNCE_AFTER_MS, Loading } from '../auth/auth.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { formatRemovalDate } from '../lessons/lessons.ts';
import { useOnline } from '../model/ModelCalls.tsx';
import { ChevronIcon, OfflineIcon } from '../nav/icons.tsx';
import { hidden } from '../training/session.css.ts';
import * as form from '../views/form.css.ts';
import * as library from '../views/library.css.ts';
import * as reports from '../views/reports.css.ts';
import * as styles from './admin.css.ts';
import { ShowOlder, usePages } from './pages.tsx';
import type { AdminReport, Cursor } from './port.ts';
import { ReportView } from './ReportView.tsx';

type Rows = AdminReport[] | 'failed' | null;

const keyOf = (report: AdminReport): string => `${report.uid}/${report.id}`;

const NO_ROW = '';

const COLUMNS = ['target', 'status', 'resolution', 'sent', 'answered'] as const;

type Focus = { key: string; ref: RefObject<HTMLButtonElement | null> };

function Target({ reportKey }: { reportKey: string }): JSX.Element {
  const t = useT();
  const entry = parseKey(reportKey);
  return (
    <span className={`${library.title} ${styles.column.target}`}>
      {entry.kind === 'own' ? t('admin.reports.own') : t('admin.reports.target', { lesson: entry.lessonId, entry: entry.id })}
    </span>
  );
}

function Mark(): JSX.Element {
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
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function Item({
  report,
  onSelect,
  focusRef,
}: {
  report: AdminReport;
  onSelect?: ((report: AdminReport) => void) | undefined;
  focusRef?: RefObject<HTMLButtonElement | null> | undefined;
}): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const { resolution } = report;
  const date = (at: number): string => formatRemovalDate(at, timeZone, language);
  const body = (
    <>
      <span className={styles.itemText}>
        <Target reportKey={report.key} />
        <span className={`${reports.chips} ${styles.column.status}`}>
          <span className={report.status === 'limited' ? styles.state.warn : styles.state.plain}>
            {report.status === 'limited' && <Mark />}
            {t(`report.status.${report.status}`)}
          </span>
        </span>
        {resolution !== undefined && (
          <span className={styles.resolution}>
            {resolution.code !== undefined && <span className={reports.code}>{t(`report.code.${resolution.code}`)}</span>}
            {resolution.issue !== undefined && <span className={reports.code}>{t('admin.reports.issue', { number: resolution.issue })}</span>}
            {resolution.note !== undefined && (
              <span className={reports.note} lang={report.nativeLanguage} dir="auto">
                {resolution.note}
              </span>
            )}
          </span>
        )}
        <span className={styles.phoneDate}>{t('reports.sent', { date: date(report.createdAt) })}</span>
        <span className={styles.date.sent}>
          <span className={hidden}>{t('admin.reports.col.sent')} </span>
          {date(report.createdAt)}
        </span>
        {resolution !== undefined && (
          <>
            <span className={styles.phoneDate}>{t('reports.answered', { date: date(resolution.at) })}</span>
            <span className={styles.date.answered}>
              <span className={hidden}>{t('admin.reports.col.answered')} </span>
              {date(resolution.at)}
            </span>
          </>
        )}
      </span>
      {onSelect !== undefined && (
        <span className={`${library.chevron} ${styles.reportChevron}`}>
          <ChevronIcon />
        </span>
      )}
    </>
  );
  return (
    <li className={styles.item}>
      {onSelect === undefined ? (
        <div className={styles.itemPlain}>{body}</div>
      ) : (
        <button type="button" ref={focusRef} className={styles.itemButton} onClick={() => onSelect(report)}>
          {body}
        </button>
      )}
    </li>
  );
}

function Failure({ text, held }: { text: 'admin.reports.failed' | 'admin.reports.olderFailed'; held?: boolean }): JSX.Element {
  const t = useT();
  return (
    <p className={form.status} aria-hidden={held || undefined}>
      <span className={form.statusIcon}>
        <OfflineIcon />
      </span>
      {t(text)}
    </p>
  );
}

export function ReportRows({
  rows,
  empty,
  more = false,
  onSelect,
  focus,
  emptyRef,
}: {
  rows: Rows;
  empty: string;
  more?: boolean;
  onSelect?: ((report: AdminReport) => void) | undefined;
  focus?: Focus | undefined;
  emptyRef?: RefObject<HTMLParagraphElement | null> | undefined;
}): JSX.Element {
  const t = useT();
  const online = useOnline();
  const list = Array.isArray(rows) ? rows : undefined;
  return (
    <>
      <div role="status" className={styles.statusSlot}>
        {rows === 'failed' && <Failure text="admin.reports.failed" />}
        {list?.length === 0 && !more && (
          <p ref={emptyRef} className={library.empty}>
            {empty}
          </p>
        )}
      </div>
      {rows === null && online && <Loading />}
      {list !== undefined && list.length > 0 && (
        <>
          <div className={styles.reportHead} aria-hidden="true">
            {COLUMNS.map((column) => (
              <span key={column}>{t(`admin.reports.col.${column}`)}</span>
            ))}
          </div>
          <ul className={styles.reportList}>
            {list.map((report) => (
              <Item key={keyOf(report)} report={report} onSelect={onSelect} focusRef={focus?.key === keyOf(report) ? focus.ref : undefined} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export function ReportQueue(): JSX.Element | null {
  const t = useT();
  const online = useOnline();
  const { page, older, reload, showOlder } = usePages((port, ...after) => port.reportQueue(...after));
  const [selected, setSelected] = useState<AdminReport | null>(null);
  const [resolved, setResolved] = useState<string[]>([]);
  const [returned, setReturned] = useState<string | null>(null);
  const [rowless, setRowless] = useState(false);
  const [held, setHeld] = useState(false);
  const returnTarget = useRef<HTMLButtonElement>(null);
  const emptyLine = useRef<HTMLParagraphElement>(null);
  const opened = useRef(0);

  useEffect(() => {
    if (returned === null) return undefined;
    if (emptyLine.current !== null) emptyLine.current.tabIndex = -1;
    (returnTarget.current ?? emptyLine.current)?.focus();
    setReturned(null);
    return undefined;
  }, [returned]);

  useEffect(() => {
    if (!held || selected !== null || !online) return undefined;
    const timer = setTimeout(() => setHeld(false), ANNOUNCE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [held, selected, online]);

  const visible = (report: AdminReport): boolean => !resolved.includes(keyOf(report));

  async function appendOlder(after: Cursor): Promise<void> {
    const openedBefore = opened.current;
    setRowless(false);
    const first = (await showOlder(after, (added) => setRowless(!added.some(visible)))).find(visible);
    if (opened.current !== openedBefore) return;
    setReturned(first === undefined ? NO_ROW : keyOf(first));
  }

  function open(report: AdminReport): void {
    opened.current += 1;
    setHeld((current) => current || older !== 'failed');
    setRowless(false);
    setSelected(report);
  }

  if (selected !== null) {
    return (
      <ReportView
        report={selected}
        onBack={() => {
          setReturned(keyOf(selected));
          setSelected(null);
        }}
        onDone={() => {
          setResolved((keys) => [...keys, keyOf(selected)]);
          setRowless(false);
          setSelected(null);
          reload();
        }}
      />
    );
  }
  const loaded = page !== null && page !== 'failed';
  const rows = loaded ? page.entries.filter(visible) : page;
  const next = loaded ? page.next : null;
  const target =
    returned === null || !Array.isArray(rows)
      ? undefined
      : (rows.find((report) => keyOf(report) === returned) ?? (next === null ? rows.at(-1) : undefined));
  return (
    <>
      <ReportRows
        rows={rows}
        empty={t('admin.reports.empty')}
        more={next !== null}
        onSelect={open}
        focus={target === undefined ? undefined : { key: keyOf(target), ref: returnTarget }}
        emptyRef={emptyLine}
      />
      {next !== null && (
        <ShowOlder
          older={older}
          error={<Failure text="admin.reports.olderFailed" held={held} />}
          note={
            rowless && (
              <p className={form.status} aria-hidden={held || undefined}>
                {t('admin.reports.olderNone')}
              </p>
            )
          }
          onShow={() => void appendOlder(next)}
        />
      )}
    </>
  );
}
