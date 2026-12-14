import { parseKey } from '@repentitor/core/entry/key';
import { type JSX, useEffect, useEffectEvent, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { formatRemovalDate } from '../lessons/lessons.ts';
import { useOnline } from '../model/ModelCalls.tsx';
import { ChevronIcon, OfflineIcon } from '../nav/icons.tsx';
import * as form from '../views/form.css.ts';
import * as library from '../views/library.css.ts';
import * as removed from '../views/removed.css.ts';
import * as reports from '../views/reports.css.ts';
import { useAdminPort } from './AdminData.tsx';
import * as styles from './admin.css.ts';
import type { AdminPort, AdminReport } from './port.ts';
import { ReportView } from './ReportView.tsx';

type Rows = AdminReport[] | 'failed' | null;

export function useReportRows(read: (port: AdminPort) => Promise<AdminReport[]>): { rows: Rows; reload: () => void } {
  const port = useAdminPort();
  const online = useOnline();
  const [loaded, setLoaded] = useState<Rows>(null);
  const start = useEffectEvent(read);

  useEffect(() => {
    if (port === undefined || !online || loaded !== null) return undefined;
    let live = true;
    start(port).then(
      (rows) => {
        if (live) setLoaded(rows);
      },
      () => {
        if (live) setLoaded('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [port, online, loaded]);

  return { rows: port === undefined ? 'failed' : loaded, reload: () => setLoaded(null) };
}

function Target({ reportKey }: { reportKey: string }): JSX.Element {
  const t = useT();
  const entry = parseKey(reportKey);
  return (
    <span className={library.title}>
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

function Item({ report, onSelect }: { report: AdminReport; onSelect?: ((report: AdminReport) => void) | undefined }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const { resolution } = report;
  const date = (at: number): string => formatRemovalDate(at, timeZone, language);
  const body = (
    <>
      <span className={styles.itemText}>
        <Target reportKey={report.key} />
        <span className={reports.chips}>
          <span className={report.status === 'limited' ? styles.state.warn : styles.state.plain}>
            {report.status === 'limited' && <Mark />}
            {t(`report.status.${report.status}`)}
          </span>
        </span>
        {resolution?.code !== undefined && <span className={reports.code}>{t(`report.code.${resolution.code}`)}</span>}
        {resolution?.issue !== undefined && <span className={reports.code}>{t('admin.reports.issue', { number: resolution.issue })}</span>}
        {resolution?.note !== undefined && <span className={reports.note}>{resolution.note}</span>}
        <span className={removed.meta}>{t('reports.sent', { date: date(report.createdAt) })}</span>
        {resolution !== undefined && <span className={removed.meta}>{t('reports.answered', { date: date(resolution.at) })}</span>}
      </span>
      {onSelect !== undefined && (
        <span className={library.chevron}>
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
        <button type="button" className={styles.itemButton} onClick={() => onSelect(report)}>
          {body}
        </button>
      )}
    </li>
  );
}

export function ReportRows({
  rows,
  empty,
  onSelect,
}: {
  rows: Rows;
  empty: string;
  onSelect?: ((report: AdminReport) => void) | undefined;
}): JSX.Element | null {
  const t = useT();
  const online = useOnline();
  if (rows === 'failed') {
    return (
      <div role="status">
        <p className={form.status}>
          <span className={form.statusIcon}>
            <OfflineIcon />
          </span>
          {t('admin.reports.failed')}
        </p>
      </div>
    );
  }
  if (rows === null) return online ? <Loading /> : null;
  if (rows.length === 0) {
    return (
      <p role="status" className={library.empty}>
        {empty}
      </p>
    );
  }
  return (
    <ul className={library.list}>
      {rows.map((report) => (
        <Item key={`${report.uid}/${report.id}`} report={report} onSelect={onSelect} />
      ))}
    </ul>
  );
}

export function ReportQueue(): JSX.Element | null {
  const t = useT();
  const { rows, reload } = useReportRows((port) => port.reportQueue());
  const [selected, setSelected] = useState<AdminReport | null>(null);

  if (selected !== null) {
    return (
      <ReportView
        report={selected}
        onBack={() => setSelected(null)}
        onDone={() => {
          setSelected(null);
          reload();
        }}
      />
    );
  }
  return <ReportRows rows={rows} empty={t('admin.reports.empty')} onSelect={setSelected} />;
}
