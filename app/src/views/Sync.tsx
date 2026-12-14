import { type JSX, type ReactNode, useEffect, useId, useReducer, useState } from 'react';
import { Link } from 'wouter';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { useCallable } from '../model/ModelCalls.tsx';
import { CheckIcon, NewTabIcon, OfflineIcon } from '../nav/icons.tsx';
import { Notice } from '../notices/Notice.tsx';
import { AlertIcon, ClockIcon, CrossIcon, DashedCircleIcon, LinkIcon, MinusIcon, PauseIcon, RefreshIcon, RulerIcon } from '../sync/icons.tsx';
import { useSources } from '../sync/SourcesContext.tsx';
import { docUrl, formatRunTime, inProgress, progressEnds, type SectionChip, type Source } from '../sync/source.ts';
import { secondary, spinner, textButton } from '../theme/button.css.ts';
import { hidden } from '../training/session.css.ts';
import * as form from './form.css.ts';
import * as styles from './sync.css.ts';

const REFRESH_TIMEOUT_MS = 30_000;

type Cause = NonNullable<Source['cause']>;
type ResultKey = NonNullable<Source['result']> | 'paused' | 'running';
type ChipState = SectionChip['state'];

const CAUSE_TONE: Record<Cause, 'warn' | 'bad'> = {
  readError: 'bad',
  emptyBody: 'warn',
  noSections: 'warn',
  duplicateHeadings: 'warn',
  error: 'bad',
  pipeline: 'warn',
};

const RESULT_LINES: Record<ResultKey, { icon: ReactNode; tone: keyof typeof styles.resultIcon }> = {
  ok: { icon: <CheckIcon />, tone: 'ok' },
  noChanges: { icon: <CheckIcon />, tone: 'ok' },
  waiting: { icon: <ClockIcon />, tone: 'quiet' },
  limited: { icon: <ClockIcon />, tone: 'quiet' },
  deferred: { icon: <ClockIcon />, tone: 'quiet' },
  running: { icon: <span className={spinner} aria-hidden="true" />, tone: 'quiet' },
  failed: { icon: <AlertIcon />, tone: 'bad' },
  paused: { icon: <PauseIcon />, tone: 'warn' },
};

const CHIPS: Record<ChipState, { icon: ReactNode; look: keyof typeof styles.chipLook; mark: keyof typeof styles.mark }> = {
  hasLesson: { icon: <CheckIcon />, look: 'plain', mark: 'ok' },
  notImported: { icon: <DashedCircleIcon />, look: 'dashed', mark: 'plain' },
  waiting: { icon: <ClockIcon />, look: 'plain', mark: 'plain' },
  short: { icon: <RulerIcon />, look: 'plain', mark: 'plain' },
  held: { icon: <PauseIcon />, look: 'held', mark: 'warn' },
  failed: { icon: <CrossIcon />, look: 'failed', mark: 'bad' },
  missing: { icon: <MinusIcon />, look: 'missing', mark: 'plain' },
  inOtherSource: { icon: <LinkIcon />, look: 'elsewhere', mark: 'plain' },
};

function boldFigures(text: string): ReactNode[] {
  let offset = 0;
  return text.split(/(\d+)/).map((part, index) => {
    const key = offset;
    offset += part.length;
    return index % 2 === 1 ? <strong key={key}>{part}</strong> : part;
  });
}

function LinkAgain(): JSX.Element {
  const t = useT();
  return (
    <Link href="/profile" className={`${textButton} ${styles.linkAgain}`}>
      <LinkIcon />
      {t('sync.linkAgain')}
    </Link>
  );
}

const isQueued = ({ deferredAt, paused }: Source): boolean => deferredAt !== undefined && !paused;

function SourceNotice({ source }: { source: Source }): JSX.Element | null {
  const t = useT();
  const { cause, paused } = source;
  const actions = cause === 'readError' ? <LinkAgain /> : undefined;
  if (paused) {
    return (
      <div className={styles.notice}>
        <Notice tone="warn" title={t('sync.paused.title')} actions={actions}>
          {t('sync.paused.text', { cause: t(`sync.cause.${cause ?? 'error'}.title`) })}
        </Notice>
      </div>
    );
  }
  if (isQueued(source)) {
    return (
      <div className={styles.notice}>
        <Notice tone="info" title={t('sync.queued.title')}>
          {t('sync.queued.text')}
        </Notice>
      </div>
    );
  }
  if (cause === undefined) return null;
  return (
    <div className={styles.notice}>
      <Notice tone={CAUSE_TONE[cause]} title={t(`sync.cause.${cause}.title`)} actions={actions}>
        {t(`sync.cause.${cause}.text`)}
      </Notice>
    </div>
  );
}

function resultKeyOf(source: Source, running: boolean): ResultKey | undefined {
  if (running) return 'running';
  if (source.paused) return 'paused';
  if (isQueued(source)) return 'deferred';
  return source.lastRunAt === undefined ? undefined : source.result;
}

type BlockProps = {
  source: Source;
  running: boolean;
  refreshable: boolean;
  disabled: boolean;
  busy: boolean;
  failed: boolean;
  describedBy: string | undefined;
  onRefresh: () => Promise<void>;
};

function SourceBlock({ source, running, refreshable, disabled, busy, failed, describedBy, onRefresh }: BlockProps): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const labelId = useId();
  const { docId, lastRunAt, deferredAt, counts, chips } = source;
  const queued = isQueued(source);
  const name = source.title ?? t('profile.docLink.untitled');
  const resultKey = resultKeyOf(source, running);
  const line = resultKey === undefined ? undefined : RESULT_LINES[resultKey];

  return (
    <li className={styles.item}>
      <h2 className={styles.title}>
        {docId === undefined ? (
          name
        ) : (
          <a className={styles.titleLink} href={docUrl(docId)} target="_blank" rel="noopener noreferrer">
            {name}
            <span className={styles.titleIcon}>
              <NewTabIcon />
            </span>{' '}
            <span className={hidden}>{t('legal.newTab')}</span>
          </a>
        )}
      </h2>
      <div role="status" className={styles.resultStatus}>
        {resultKey !== undefined && line !== undefined && (
          <p className={styles.result}>
            <span className={styles.resultIcon[line.tone]}>{line.icon}</span>
            {t(`sync.result.${resultKey}`)}
          </p>
        )}
      </div>
      {queued && deferredAt !== undefined && (
        <p className={styles.meta}>
          <span>{t('sync.queuedAt', { time: formatRunTime(deferredAt, language, timeZone) })}</span>
        </p>
      )}
      {!queued && lastRunAt !== undefined && (
        <p className={styles.meta}>
          <span>{t('sync.lastRun', { time: formatRunTime(lastRunAt, language, timeZone) })}</span>
          {source.result === 'failed' && source.failedRuns > 0 && <span>{t('sync.failedRuns', { count: source.failedRuns })}</span>}
        </p>
      )}
      {!queued && lastRunAt !== undefined && counts !== undefined && <p className={styles.counts}>{boldFigures(t('sync.sections', counts))}</p>}
      <SourceNotice source={source} />
      {docId !== undefined && refreshable && (
        <div className={styles.actions}>
          <button
            type="button"
            className={`${secondary} ${styles.refresh}`}
            disabled={disabled || queued}
            aria-busy={busy ? true : undefined}
            aria-describedby={describedBy}
            onClick={onRefresh}
          >
            {busy ? <span className={spinner} aria-hidden="true" /> : <RefreshIcon />}
            {t('sync.refresh')}
          </button>
          <div role="status">{failed && <p className={form.status}>{t('sync.refreshFailed')}</p>}</div>
        </div>
      )}
      {!queued && chips.length > 0 && (
        <>
          <p id={labelId} className={styles.sectionsLabel}>
            {t('sync.sectionsLabel')}
          </p>
          <ul className={styles.chips} aria-labelledby={labelId}>
            {chips.map(({ id, state }) => (
              <li key={id} className={styles.chipLook[CHIPS[state].look]}>
                <span className={styles.mark[CHIPS[state].mark]}>{CHIPS[state].icon}</span>
                {id}
                {state !== 'hasLesson' && ` · ${t(`sync.chip.${state}`)}`}
              </li>
            ))}
          </ul>
        </>
      )}
    </li>
  );
}

export function Sync(): JSX.Element {
  const t = useT();
  const sources = useSources();
  const { online, call } = useCallable('refreshSync', REFRESH_TIMEOUT_MS);
  const lineId = useId();
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState<string[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [held, setHeld] = useState<Record<string, number | null>>({});
  const [, rerender] = useReducer((count: number) => count + 1, 0);

  const now = Date.now();
  const ends = (sources ?? []).flatMap((source) => progressEnds(source, now) ?? []);
  const nextEnd = ends.length === 0 ? undefined : Math.min(...ends);

  useEffect(() => {
    if (nextEnd === undefined) return undefined;
    const timer = setTimeout(rerender, Math.max(0, nextEnd - Date.now()));
    return () => clearTimeout(timer);
  }, [nextEnd]);

  async function refresh(source: Source): Promise<void> {
    if (call === null) return;
    setBusy((current) => [...current, source.id]);
    setFailed((current) => current.filter((id) => id !== source.id));
    try {
      await call({ sourceId: source.id });
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (code === 'functions/unavailable') setOff(true);
      else if (code === 'functions/already-exists') setHeld((current) => ({ ...current, [source.id]: source.lastRunAt ?? null }));
      else setFailed((current) => [...current, source.id]);
    } finally {
      setBusy((current) => current.filter((id) => id !== source.id));
    }
  }

  const lineText = !online ? t('sync.offline') : off ? t('sync.off') : null;
  const describedBy = lineText === null ? undefined : lineId;

  return (
    <ViewFrame title={t('view.sync.title')} back="/profile">
      <p className={styles.lead}>{t('sync.lead')}</p>
      {sources === null ? (
        <Loading />
      ) : (
        <>
          <div role="status" className={styles.lines}>
            {call !== null && lineText !== null && (
              <p id={lineId} className={form.status}>
                <span className={form.statusIcon}>{online ? <PauseIcon size={24} /> : <OfflineIcon />}</span>
                {lineText}
              </p>
            )}
          </div>
          <ul className={styles.list}>
            {sources.map((source) => {
              const running = inProgress(source, now) || (source.id in held && held[source.id] === (source.lastRunAt ?? null));
              const isBusy = busy.includes(source.id);
              return (
                <SourceBlock
                  key={source.id}
                  source={source}
                  running={running}
                  refreshable={call !== null}
                  disabled={!online || off || isBusy || running}
                  busy={isBusy}
                  failed={failed.includes(source.id)}
                  describedBy={describedBy}
                  onRefresh={() => refresh(source)}
                />
              );
            })}
          </ul>
        </>
      )}
    </ViewFrame>
  );
}
