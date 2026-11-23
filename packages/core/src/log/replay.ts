import { review } from '../srs/review.ts';
import type { Scheduler } from '../srs/scheduler.ts';
import { type EntryState, newEntry } from '../srs/state.ts';
import { liveRecords, type RatedRecord, type ReviewLogRecord } from './record.ts';

export const replayEntry = (
  scheduler: Scheduler,
  key: string,
  start: EntryState | null,
  log: Readonly<Record<string, ReviewLogRecord>>,
): EntryState => {
  const records = Object.entries(liveRecords(log))
    .filter((entry): entry is [string, RatedRecord] => entry[1].k === key && entry[1].ms !== null && entry[1].o !== 'skip')
    .sort(([idA, a], [idB, b]) => a.t - b.t || (idA < idB ? -1 : 1))
    .map(([, record]) => record);
  const first = records[0];
  const initial = start ?? (first && newEntry(scheduler, key, first.t));
  if (initial === undefined) throw new Error(`${key}: no start state and no records to replay`);
  return records.reduce((state, record) => review(scheduler, key, state, record.o, record.t).state, initial);
};
