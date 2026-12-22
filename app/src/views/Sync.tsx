import { type JSX, type ReactNode, type RefObject, useEffect, useId, useReducer, useRef, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import type { MessageKey } from '../i18n/catalogs.ts';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { useCallable } from '../model/ModelCalls.tsx';
import { CheckIcon, NewTabIcon, OfflineIcon } from '../nav/icons.tsx';
import { Notice } from '../notices/Notice.tsx';
import { type PickerConfig, pickDoc, pickerConfig, preloadPicker } from '../profile/picker.ts';
import { AlertIcon, ClockIcon, CrossIcon, DashedCircleIcon, LinkIcon, MinusIcon, PauseIcon, RefreshIcon, RulerIcon } from '../sync/icons.tsx';
import { useSources } from '../sync/SourcesContext.tsx';
import { docUrl, formatRunTime, inProgress, progressEnds, type SectionChip, type Source } from '../sync/source.ts';
import { secondary, spinner, textButton } from '../theme/button.css.ts';
import { pressProps } from '../theme/press.ts';
import { hidden } from '../training/session.css.ts';
import * as form from './form.css.ts';
import * as styles from './sync.css.ts';

const REFRESH_TIMEOUT_MS = 30_000;
const LINK_DOC_TIMEOUT_MS = 30_000;

const DOC_LINK_REFUSALS = new Map<string, MessageKey>([
  ['NOT_EDITOR', 'profile.docLink.notEditor'],
  ['LINKED_ELSEWHERE', 'profile.docLink.linkedElsewhere'],
  ['SOURCE_LIMIT', 'profile.docLink.sourceLimit'],
  ['NOT_A_DOC', 'profile.docLink.notADoc'],
  ['NO_ACCESS', 'profile.docLink.noAccess'],
  ['NO_GRANT', 'profile.docLink.noGrant'],
]);

function docLinkFailure(error: unknown): MessageKey {
  const { code, message } = error as { code?: unknown; message?: unknown };
  const refusal = typeof message === 'string' ? DOC_LINK_REFUSALS.get(message.replace(/ \[\d+\]$/, '')) : undefined;
  if (refusal !== undefined) return refusal;
  return code === 'functions/unavailable' ? 'profile.docLink.unavailable' : 'profile.docLink.failed';
}

type Call = (data: unknown) => Promise<unknown>;
type Cause = NonNullable<Source['cause']>;
type ResultKey = NonNullable<Source['result']> | 'paused' | 'running' | 'notRun';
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
  notRun: { icon: <ClockIcon />, tone: 'idle' },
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

function boldValue(text: string, value: string): ReactNode[] {
  const at = text.indexOf(value);
  if (at < 0) return [text];
  return [text.slice(0, at), <strong key="value">{value}</strong>, text.slice(at + value.length)];
}

function LinkAgain({ onClick }: { onClick: () => void }): JSX.Element {
  const t = useT();
  return (
    <button type="button" className={`${textButton} ${styles.linkAgain}`} onClick={onClick}>
      <LinkIcon />
      {t('sync.linkAgain')}
    </button>
  );
}

const isQueued = ({ deferredAt, paused }: Source): boolean => deferredAt !== undefined && !paused;

function SourceNotice({ source, onLinkAgain }: { source: Source; onLinkAgain: (() => void) | undefined }): JSX.Element | null {
  const t = useT();
  const { cause, paused } = source;
  const actions = cause === 'readError' && onLinkAgain !== undefined ? <LinkAgain onClick={onLinkAgain} /> : undefined;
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
  return source.lastRunAt === undefined ? 'notRun' : source.result;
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
  onLinkAgain: (() => void) | undefined;
};

function SourceBlock({ source, running, refreshable, disabled, busy, failed, describedBy, onRefresh, onLinkAgain }: BlockProps): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const labelId = useId();
  const { docId, linkedAt, lastRunAt, deferredAt, counts, chips } = source;
  const queued = isQueued(source);
  const name = source.title ?? t('profile.docLink.untitled');
  const resultKey = resultKeyOf(source, running);
  const line = resultKey === undefined ? undefined : RESULT_LINES[resultKey];
  const timed = (key: 'sync.linkedAt' | 'sync.queuedAt' | 'sync.lastRun', millis: number): ReactNode[] => {
    const time = formatRunTime(millis, language, timeZone);
    return boldValue(t(key, { time }), time);
  };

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
      {linkedAt !== undefined && (
        <p className={styles.meta}>
          <span>{timed('sync.linkedAt', linkedAt)}</span>
        </p>
      )}
      {queued && deferredAt !== undefined && (
        <p className={styles.meta}>
          <span>{timed('sync.queuedAt', deferredAt)}</span>
        </p>
      )}
      {!queued && lastRunAt !== undefined && (
        <p className={styles.meta}>
          <span>{timed('sync.lastRun', lastRunAt)}</span>
          {source.result === 'failed' && source.failedRuns > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{boldFigures(t('sync.failedRuns', { count: source.failedRuns }))}</span>
            </>
          )}
        </p>
      )}
      {!queued && lastRunAt !== undefined && counts !== undefined && <p className={styles.counts}>{boldFigures(t('sync.sections', counts))}</p>}
      <SourceNotice source={source} onLinkAgain={onLinkAgain} />
      {docId !== undefined && refreshable && (
        <div className={styles.actions}>
          <button
            type="button"
            className={`${secondary} ${styles.refresh}`}
            aria-busy={busy ? true : undefined}
            aria-describedby={describedBy}
            {...pressProps(disabled || queued, onRefresh)}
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

type LinkProps = {
  config: PickerConfig;
  call: Call;
  storeGrant: Call;
  online: boolean;
  docs: Source[];
  buttonRef: RefObject<HTMLButtonElement | null>;
};

function LinkDoc({ config, call, storeGrant, online, docs, buttonRef }: LinkProps): JSX.Element {
  const linked = docs.length > 0;
  const t = useT();
  const offlineId = useId();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<MessageKey | null>(null);

  useEffect(() => {
    preloadPicker().catch(() => undefined);
  }, []);

  async function exchange(code: string): Promise<string> {
    const { token } = (await storeGrant({ code })) as { token?: unknown };
    if (typeof token !== 'string' || token === '') throw new Error('storeGrant returned no token');
    return token;
  }

  async function link(): Promise<void> {
    setBusy(true);
    setOutcome(null);
    try {
      const picked = await pickDoc(config, exchange);
      if (picked === null) return;
      const lost = docs.some((source) => source.docId === picked.docId && source.cause === 'readError');
      const answer = (await call(picked)) as { relinked?: unknown } | null | undefined;
      if (answer?.relinked !== true) setOutcome('profile.docLink.linked');
      else setOutcome(lost ? 'profile.docLink.accessRestored' : 'profile.docLink.alreadyLinked');
    } catch (error) {
      setOutcome(docLinkFailure(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={linked ? styles.link.docs : styles.link.empty}>
      <button
        ref={buttonRef}
        type="button"
        className={`${secondary} ${styles.linkButton}`}
        aria-busy={busy ? true : undefined}
        aria-describedby={online ? undefined : offlineId}
        {...pressProps(!online || busy, link)}
      >
        {busy && <span className={spinner} aria-hidden="true" />}
        {t(linked ? 'sync.linkAnotherDoc' : 'sync.linkDoc')}
      </button>
      <div role="status">
        {!online && (
          <p id={offlineId} className={form.status}>
            <span className={form.statusIcon}>
              <OfflineIcon />
            </span>
            {t('profile.docLink.offline')}
          </p>
        )}
        {busy && <p className={form.status}>{t('profile.docLink.busy')}</p>}
        {outcome !== null && <p className={styles.linkMessage}>{t(outcome)}</p>}
      </div>
    </div>
  );
}

export function Sync(): JSX.Element {
  const t = useT();
  const sources = useSources();
  const { online, call } = useCallable('refreshSync', REFRESH_TIMEOUT_MS);
  const [docLinkConfig] = useState(() => pickerConfig(import.meta.env));
  const linkDoc = useCallable('linkDoc', LINK_DOC_TIMEOUT_MS);
  const storeGrant = useCallable('storeGrant', LINK_DOC_TIMEOUT_MS);
  const linkRef = useRef<HTMLButtonElement>(null);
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
  const linkable = docLinkConfig !== null && linkDoc.call !== null && storeGrant.call !== null;
  const linkedDocs = (sources ?? []).filter((source) => source.docId !== undefined);

  function linkAgain(): void {
    linkRef.current?.scrollIntoView?.({ block: 'center' });
    linkRef.current?.focus();
  }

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
          {sources.length > 0 && (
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
                    onLinkAgain={linkable ? linkAgain : undefined}
                  />
                );
              })}
            </ul>
          )}
          {linkedDocs.length === 0 && <p className={styles.empty}>{t('sync.empty')}</p>}
          {docLinkConfig !== null && linkDoc.call !== null && storeGrant.call !== null && (
            <LinkDoc
              config={docLinkConfig}
              call={linkDoc.call}
              storeGrant={storeGrant.call}
              online={linkDoc.online}
              docs={linkedDocs}
              buttonRef={linkRef}
            />
          )}
        </>
      )}
    </ViewFrame>
  );
}
