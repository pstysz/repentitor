import { HOLD_AFTER } from '@repentitor/pipeline/hold';
import { type DocumentData, Timestamp } from 'firebase/firestore';

export const SYNC_TIMEOUT_MS = 1_800_000;

const GOOGLE_DOCS_ORIGIN = 'https://docs.google.com';

const SYNC_RESULTS = ['ok', 'noChanges', 'waiting', 'limited', 'deferred', 'failed'] as const;
const SYNC_CAUSES = ['readError', 'emptyBody', 'noSections', 'duplicateHeadings', 'error', 'pipeline'] as const;

type SyncResult = (typeof SYNC_RESULTS)[number];
type SyncCause = (typeof SYNC_CAUSES)[number];
type ChipState = 'hasLesson' | 'notImported' | 'waiting' | 'short' | 'held' | 'failed' | 'missing' | 'inOtherSource';
export type SectionChip = { id: string; state: ChipState };

export type Source = {
  id: string;
  docId?: string;
  title?: string;
  linkedAt?: number;
  lastRunAt?: number;
  requestedAt?: number;
  deferredAt?: number;
  leaseAt?: number;
  result?: SyncResult;
  cause?: SyncCause;
  failedRuns: number;
  paused: boolean;
  regenerationDropped?: number;
  counts?: { inDoc: number; withLesson: number };
  chips: SectionChip[];
};

type Record_ = Record<string, unknown>;

const isRecord = (value: unknown): value is Record_ => typeof value === 'object' && value !== null && !Array.isArray(value);

const recordOf = (value: unknown): Record_ => (isRecord(value) ? value : {});

const millisOf = (value: unknown): number | undefined => (value instanceof Timestamp ? value.toMillis() : undefined);

const oneOf = <T extends string>(list: readonly T[], value: unknown): T | undefined => list.find((each) => each === value);

const idOrder = new Intl.Collator('en', { numeric: true });

const chipState = (state: Record_, waiting: boolean): ChipState => {
  if (state.missing === true) return 'missing';
  if (state.inOtherSource === true) return 'inOtherSource';
  if (waiting) return 'waiting';
  const failures = recordOf(state.failures);
  if (typeof failures.count === 'number' && failures.count >= HOLD_AFTER) return 'held';
  if (isRecord(state.failures)) return 'failed';
  if (state.notImported === true) return 'notImported';
  if (state.short === true) return 'short';
  return typeof state.hash === 'string' ? 'hasLesson' : 'notImported';
};

const chipsOf = (data: DocumentData): SectionChip[] => {
  const sections = recordOf(data.sections);
  const batched = recordOf(recordOf(data.batch).sections);
  const ids = new Set([...Object.keys(sections), ...Object.keys(batched)]);
  return [...ids].sort(idOrder.compare).map((id) => ({ id, state: chipState(recordOf(sections[id]), id in batched) }));
};

const countsOf = (value: unknown): Source['counts'] => {
  const { inDoc, withLesson } = recordOf(value);
  return typeof inDoc === 'number' && typeof withLesson === 'number' ? { inDoc, withLesson } : undefined;
};

export function sourceOf(id: string, data: DocumentData): Source {
  const sync = recordOf(data.sync);
  const docId = typeof data.docId === 'string' ? data.docId : undefined;
  const title = typeof sync.title === 'string' ? sync.title : undefined;
  const linkedAt = millisOf(data.linkedAt);
  const lastRunAt = millisOf(sync.lastRunAt);
  const requestedAt = millisOf(sync.requestedAt);
  const deferredAt = millisOf(sync.deferredAt);
  const leaseAt = recordOf(data.lease).at;
  const result = oneOf(SYNC_RESULTS, sync.result);
  const cause = oneOf(SYNC_CAUSES, sync.cause);
  const counts = countsOf(sync.sections);
  const { regenerationDropped } = sync;
  return {
    id,
    ...(docId === undefined ? {} : { docId }),
    ...(title === undefined ? {} : { title }),
    ...(linkedAt === undefined ? {} : { linkedAt }),
    ...(lastRunAt === undefined ? {} : { lastRunAt }),
    ...(requestedAt === undefined ? {} : { requestedAt }),
    ...(deferredAt === undefined ? {} : { deferredAt }),
    ...(typeof leaseAt === 'number' ? { leaseAt } : {}),
    ...(result === undefined ? {} : { result }),
    ...(cause === undefined ? {} : { cause }),
    failedRuns: typeof sync.failedRuns === 'number' ? sync.failedRuns : 0,
    paused: sync.paused === true,
    ...(typeof regenerationDropped === 'number' ? { regenerationDropped } : {}),
    ...(counts === undefined ? {} : { counts }),
    chips: chipsOf(data),
  };
}

type Timing = Pick<Source, 'leaseAt' | 'requestedAt' | 'lastRunAt'>;

const endsOf = ({ leaseAt, requestedAt, lastRunAt }: Timing, now: number): number[] => {
  const ends: number[] = [];
  if (leaseAt !== undefined && now - leaseAt < SYNC_TIMEOUT_MS) ends.push(leaseAt + SYNC_TIMEOUT_MS);
  if (requestedAt !== undefined && (lastRunAt === undefined || requestedAt > lastRunAt) && now - requestedAt < SYNC_TIMEOUT_MS) {
    ends.push(requestedAt + SYNC_TIMEOUT_MS);
  }
  return ends;
};

export const progressEnds = (source: Timing, now: number): number | undefined => {
  const ends = endsOf(source, now);
  return ends.length === 0 ? undefined : Math.min(...ends);
};

export const inProgress = (source: Timing, now: number): boolean => progressEnds(source, now) !== undefined;

export const docUrl = (docId: string): string => new URL(`/document/d/${encodeURIComponent(docId)}/edit`, GOOGLE_DOCS_ORIGIN).href;

export const formatRunTime = (millis: number, locale: string, timeZone: string): string =>
  new Intl.DateTimeFormat(locale, { timeZone, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(millis);
