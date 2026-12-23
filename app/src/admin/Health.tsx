import { type JSX, type ReactNode, useEffect, useId, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { useOnline } from '../model/ModelCalls.tsx';
import { AlertIcon, CheckIcon, NewTabIcon, OfflineIcon } from '../nav/icons.tsx';
import { useToast } from '../notices/toast.tsx';
import { PauseIcon } from '../sync/icons.tsx';
import { formatRunTime } from '../sync/source.ts';
import { secondary } from '../theme/button.css.ts';
import { pressProps } from '../theme/press.ts';
import { hidden } from '../training/session.css.ts';
import * as form from '../views/form.css.ts';
import * as library from '../views/library.css.ts';
import { dataHeading } from '../views/profile.css.ts';
import { AdminConfirmDialog } from './AdminConfirmDialog.tsx';
import { useAdminPort } from './AdminData.tsx';
import { BarList } from './BarList.tsx';
import * as styles from './health.css.ts';
import { type ApiFigures, type HealthFigures, healthFiguresOf } from './health-figures.ts';
import { offlineLineId } from './pages.tsx';
import type { FailedSync, HealthInput } from './port.ts';
import { useRun } from './ReportView.tsx';

type Loaded = { input: HealthInput; figures: HealthFigures };

type CellState = 'ok' | 'alert' | undefined;

const CAUSES = ['readError', 'emptyBody', 'noSections', 'duplicateHeadings', 'error'] as const;

const isCause = (cause: string): cause is (typeof CAUSES)[number] => (CAUSES as readonly string[]).includes(cause);

const errorReportingUrl = (project: string): string => `https://console.cloud.google.com/errors?project=${encodeURIComponent(project)}`;

function Failure(): JSX.Element {
  const t = useT();
  return (
    <p className={form.status}>
      <span className={form.statusIcon}>
        <OfflineIcon />
      </span>
      {t('admin.health.failed')}
    </p>
  );
}

function Cell({ label, value, state, notes = [] }: { label: string; value: string; state?: CellState; notes?: string[] }): JSX.Element {
  return (
    <div className={styles.cell}>
      <dt className={styles.cellLabel}>{label}</dt>
      <dd className={styles.cellValue[state === 'ok' ? 'ok' : 'plain']}>
        {state === 'ok' && <CheckIcon />}
        {state === 'alert' && <AlertIcon />}
        {value}
      </dd>
      {notes.map((note) => (
        <dd key={note} className={styles.cellNote}>
          {note}
        </dd>
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section>
      <h2 className={dataHeading}>{title}</h2>
      {children}
    </section>
  );
}

const maxOf = (counts: readonly number[]): number => Math.max(0, ...counts);

function StatusCells({ input }: { input: HealthInput }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const time = (millis: number): string => formatRunTime(millis, language, timeZone);
  const { budget, oldestDeferredAt, dailySumAt } = input;
  return (
    <dl className={styles.cells}>
      <Cell
        label={t('admin.controls.service')}
        value={t(`admin.controls.service.state.${input.serviceState}`)}
        state={input.serviceState === 'normal' ? 'ok' : 'alert'}
      />
      <Cell
        label={t('admin.controls.modelFeatures.label')}
        value={t(`admin.health.modelFeatures.${input.modelFeatures}`)}
        state={input.modelFeatures === 'on' ? 'ok' : 'alert'}
      />
      <Cell
        label={t('admin.controls.registration.label')}
        value={t(`admin.health.registration.${input.registration}`)}
        state={input.registration === 'open' ? 'ok' : 'alert'}
      />
      <Cell
        label={t('admin.health.budget')}
        value={
          budget === undefined
            ? t('admin.health.budget.none')
            : t('admin.health.budget.value', { percent: new Intl.NumberFormat(language, { style: 'percent' }).format(budget.ratio) })
        }
        notes={budget === undefined ? [] : [t('admin.health.budget.at', { time: time(budget.at) })]}
      />
      <Cell
        label={t('admin.health.imports')}
        value={new Intl.NumberFormat(language).format(input.waiting)}
        notes={oldestDeferredAt === undefined ? [] : [t('admin.health.imports.oldest', { time: time(oldestDeferredAt) })]}
      />
      <Cell label={t('admin.health.dailySum')} value={dailySumAt === undefined ? t('admin.health.dailySum.none') : time(dailySumAt)} />
    </dl>
  );
}

function SyncRow({ row, retried, onRetried }: { row: FailedSync; retried: boolean; onRetried: () => void }): JSX.Element {
  const t = useT();
  const port = useAdminPort();
  const online = useOnline();
  const toast = useToast();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const [open, setOpen] = useState(false);
  const retriedId = useId();
  const { busy, failure, dismiss, run } = useRun(() => setOpen(false));
  const { uid, sourceId, cause } = row;
  return (
    <li className={styles.syncRow}>
      <span className={`${styles.syncCell.source} ${library.title}`}>{sourceId}</span>
      <span className={styles.syncCell.status}>
        {cause !== undefined && (
          <span className={styles.badChip}>
            <AlertIcon />
            {isCause(cause) ? t(`admin.health.cause.${cause}`) : cause}
          </span>
        )}
        {row.paused && (
          <span className={styles.plainChip}>
            <PauseIcon />
            {t('admin.health.sync.paused')}
          </span>
        )}
        {row.held > 0 && <span className={styles.plainChip}>{t('admin.health.sync.held', { count: row.held })}</span>}
      </span>
      <span className={styles.syncCell.account}>
        <span className={styles.syncLabel}>{t('admin.health.sync.col.account')} </span>
        {uid}
      </span>
      <span className={styles.syncCell.updated}>
        <span className={styles.syncLabel}>{t('admin.health.sync.col.updated')} </span>
        {row.at === undefined ? t('admin.statistics.none') : formatRunTime(row.at, language, timeZone)}
      </span>
      <span className={styles.syncCell.runs}>
        <span className={styles.syncLabel}>{t('admin.health.sync.col.runs')} </span>
        {row.failedRuns}
      </span>
      <span className={styles.syncCell.action}>
        <button
          type="button"
          className={secondary}
          aria-label={t('admin.health.retry.label', { source: sourceId })}
          aria-describedby={online ? (retried ? retriedId : undefined) : offlineLineId}
          {...pressProps(retried || !online || port === undefined, () => setOpen(true))}
        >
          {t('admin.health.retry')}
        </button>
        {retried && (
          <span id={retriedId} className={form.help}>
            {t('admin.health.retry.set')}
          </span>
        )}
      </span>
      <AdminConfirmDialog
        open={open}
        title={t('admin.health.retry.title')}
        subjectLabel={t('admin.health.retry.subject')}
        subject={sourceId}
        detail={t('admin.health.retry.account', { uid })}
        effects={t('admin.health.retry.effect')}
        verb={t('admin.health.retry.verb')}
        busyVerb={t('admin.health.retry.busy')}
        busy={busy}
        failure={failure}
        onConfirm={() =>
          void run(
            async () => {
              if (port === undefined) throw new Error('not ready');
              await port.retrySync({ uid, sourceId });
            },
            () => {
              dismiss();
              toast(t('admin.health.retry.set'));
              onRetried();
            },
          )
        }
        onCancel={dismiss}
      />
    </li>
  );
}

function FailedSyncs({ rows }: { rows: FailedSync[] }): JSX.Element {
  const t = useT();
  const [retried, setRetried] = useState<string[]>([]);
  if (rows.length === 0) return <p className={styles.emptyLine}>{t('admin.health.sync.none')}</p>;
  return (
    <>
      <div className={styles.syncHead} aria-hidden="true">
        <span>{t('admin.health.sync.col.updated')}</span>
        <span>{t('admin.health.sync.col.account')}</span>
        <span>{t('admin.health.sync.col.source')}</span>
        <span>{t('admin.health.sync.col.status')}</span>
        <span>{t('admin.health.sync.col.runs')}</span>
        <span />
      </div>
      <ul className={styles.syncList}>
        {rows.map((row) => {
          const key = `${row.uid}/${row.sourceId}`;
          return <SyncRow key={key} row={row} retried={retried.includes(key)} onRetried={() => setRetried((current) => [...current, key])} />;
        })}
      </ul>
    </>
  );
}

function ApiCell({ name, figures }: { name: 'anthropic' | 'docs' | 'fcm'; figures: ApiFigures }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const { calls, failures, lastFailureAt } = figures;
  return (
    <Cell
      label={t(`admin.health.api.${name}`)}
      value={failures === 0 ? t('admin.health.api.ok') : t('admin.health.api.failed', { count: failures })}
      state={failures === 0 ? 'ok' : 'alert'}
      notes={[
        t('admin.health.api.calls', { count: calls }),
        ...(lastFailureAt === undefined ? [] : [t('admin.health.api.last', { time: formatRunTime(lastFailureAt, language, timeZone) })]),
      ]}
    />
  );
}

function Content({ input, figures }: Loaded): JSX.Element {
  const t = useT();
  return (
    <div className={styles.health}>
      <Section title={t('admin.health.status')}>
        <StatusCells input={input} />
      </Section>

      <Section title={t('admin.health.errors')}>
        <BarList
          rows={figures.errors.map(({ fn, count }) => ({ label: t(`admin.health.fn.${fn}`), value: count }))}
          max={maxOf(figures.errors.map(({ count }) => count))}
          percent={false}
        />
        <a className={`${secondary} ${styles.errorLink}`} href={errorReportingUrl(input.project)} target="_blank" rel="noopener noreferrer">
          {t('admin.health.errors.open')}
          <NewTabIcon /> <span className={hidden}>{t('legal.newTab')}</span>
        </a>
      </Section>

      <Section title={t('admin.health.sync')}>
        <FailedSyncs rows={figures.failedSyncs} />
      </Section>

      <Section title={t('admin.health.syncResults')}>
        <BarList
          rows={figures.sync.map(({ result, count }) => ({ label: t(`admin.health.syncResult.${result}`), value: count }))}
          max={maxOf(figures.sync.map(({ count }) => count))}
          percent={false}
        />
      </Section>

      <Section title={t('admin.health.models')}>
        <p className={styles.requests}>{t('admin.health.models.requests', { count: figures.requests })}</p>
        <BarList
          rows={figures.failures.map(({ failureClass, count }) => ({ label: t(`admin.health.class.${failureClass}`), value: count }))}
          max={maxOf(figures.failures.map(({ count }) => count))}
          percent={false}
        />
      </Section>

      <Section title={t('admin.health.apis')}>
        <dl className={styles.cells}>
          <ApiCell name="anthropic" figures={figures.apis.anthropic} />
          <ApiCell name="docs" figures={figures.apis.docs} />
          <ApiCell name="fcm" figures={figures.apis.fcm} />
        </dl>
      </Section>
    </div>
  );
}

export function Health(): JSX.Element {
  const port = useAdminPort();
  const online = useOnline();
  const [loaded, setLoaded] = useState<Loaded | 'failed' | null>(null);

  useEffect(() => {
    if (port === undefined || !online || loaded !== null) return undefined;
    let live = true;
    const at = Date.now();
    port
      .health(at)
      .then((input) => ({ input, figures: healthFiguresOf(input, at) }))
      .then(
        (figures) => {
          if (live) setLoaded(figures);
        },
        () => {
          if (live) setLoaded('failed');
        },
      );
    return () => {
      live = false;
    };
  }, [port, online, loaded]);

  const failed = port === undefined || loaded === 'failed';
  return (
    <>
      <div role="status">{failed && <Failure />}</div>
      {!failed && (loaded === null ? online && <Loading /> : <Content input={loaded.input} figures={loaded.figures} />)}
    </>
  );
}
