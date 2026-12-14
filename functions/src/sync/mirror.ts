import { HOLD_AFTER, type SectionState } from '@repentitor/pipeline/run';
import { type DocumentSnapshot, FieldPath, FieldValue, type Transaction } from 'firebase-admin/firestore';
import type { DocCase } from './doc-read.ts';

export type Tally = 'count' | 'reset' | 'keep';
type FailureClass = NonNullable<NonNullable<SectionState['failures']>['class']>;
type Cause = DocCase | 'error';
type RunCount = { failedRuns: number; paused: boolean };

export type MirrorEntry = { cause?: Cause; failedRuns: number; paused: boolean; at: Date | FieldValue; held: Record<string, FailureClass | null> };

export const tallyOf = (
  outcome: { result: 'ok' | 'noChanges' | 'waiting' | 'limited' | 'deferred' } | { result: 'failed'; cause: Cause | 'pipeline' },
): Tally => {
  if (outcome.result !== 'failed') return 'reset';
  return outcome.cause === 'pipeline' ? 'keep' : 'count';
};

export const nextCount = (run: RunCount, tally: Tally, limit: number): RunCount & { pausedNow: boolean } => {
  if (tally === 'keep') return { ...run, pausedNow: false };
  if (tally === 'reset') return { failedRuns: 0, paused: false, pausedNow: false };
  const failedRuns = run.failedRuns + 1;
  const paused = run.paused || failedRuns >= limit;
  return { failedRuns, paused, pausedNow: paused && !run.paused };
};

export const heldOf = (sections: Record<string, SectionState>): MirrorEntry['held'] =>
  Object.fromEntries(
    Object.entries(sections)
      .filter(
        ([, { failures, missing, inOtherSource }]) =>
          failures !== undefined && failures.count >= HOLD_AFTER && missing !== true && inOtherSource !== true,
      )
      .map(([id, { failures }]) => [id, failures?.class ?? null]),
  );

export const entryOf = ({ cause, failedRuns, paused, held, at }: RunCount & Pick<MirrorEntry, 'cause' | 'held' | 'at'>): MirrorEntry | undefined => {
  if (failedRuns === 0 && Object.keys(held).length === 0) return undefined;
  return { ...(failedRuns > 0 && cause !== undefined ? { cause } : {}), failedRuns, paused, at, held };
};

export const setEntry = (tx: Transaction, mirror: DocumentSnapshot, sourceId: string, entry: MirrorEntry | undefined): void => {
  const field = new FieldPath('sources', sourceId);
  const others = Object.keys(mirror.data()?.sources ?? {}).filter((id) => id !== sourceId);
  if (entry !== undefined) {
    if (mirror.exists) tx.update(mirror.ref, field, entry);
    else tx.set(mirror.ref, { sources: { [sourceId]: entry } });
    return;
  }
  if (!mirror.exists || mirror.data()?.sources?.[sourceId] === undefined) return;
  if (others.length === 0) tx.delete(mirror.ref);
  else tx.update(mirror.ref, field, FieldValue.delete());
};
