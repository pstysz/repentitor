import { placeOf } from '@repentitor/core/entry/key';
import type { ReviewLogRecord } from '@repentitor/core/log/record';
import type { SessionCard } from '@repentitor/core/session/card';
import { overrideAnswer, reviewAnswer, skipAnswer } from '@repentitor/core/srs/answer';
import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import type { Scheduler } from '@repentitor/core/srs/scheduler';
import type { EntryState } from '@repentitor/core/srs/state';
import { addCounters, answerCounters, type Category, type DayCounters, emptyCounters, hasCounts, overrideCounters } from '@repentitor/core/stats/day';
import { dayKey } from '@repentitor/core/stats/flush';
import { intervalHistogram } from '@repentitor/core/stats/interval';
import { summaryOf } from '@repentitor/core/stats/summary';
import {
  ASK_TELEMETRY,
  addTelemetry,
  answerTelemetry,
  DESCRIBE_TELEMETRY,
  HINT_TELEMETRY,
  REPORT_TELEMETRY,
  type SessionMode,
  sessionTelemetry,
  type Telemetry,
} from '@repentitor/core/stats/telemetry';
import { newWordId, type Word, wordPageFor } from '@repentitor/core/store/words';
import { entryKeysOf, itemKeysOf, pageOfWord, type Removals, statesOf, withDay, withRemovals, withStates, withWord } from './apply.ts';
import type { LearnerData, WriteOp } from './port.ts';
import { answerOps, flushOps, hardOps, type ReportCounters, type ReportFields, removalOps, reportOps, summaryOp, wordOps } from './writes.ts';

export const FLUSH_EVERY = 20;

export type Trainer = {
  answer(card: SessionCard, outcome: RatedOutcome, hinted: boolean, ms: number): Readonly<Record<string, EntryState>>;
  override(card: SessionCard): Readonly<Record<string, EntryState>>;
  skip(card: SessionCard, ms: number): void;
  hint(card: SessionCard): void;
  describe(): void;
  ask(): void;
  end(mode: SessionMode | null): void;
  hide(): void;
  start(): void;
  remove(key: string): Removals;
  restore(key: string): Removals;
  saveWord(id: string | null, fields: Omit<Word, 'at'>): string;
  deleteWord(id: string): void;
  setHard(key: string, on: boolean): Readonly<Record<string, EntryState>>;
  report(input: ReportFields, counters: ReportCounters): Promise<void>;
};

type Deps = {
  uid: string;
  timeZone: string;
  scheduler: Scheduler;
  now: () => number;
  newId: () => string;
  randomBytes: () => Uint8Array;
  write: (ops: readonly WriteOp[]) => Promise<void>;
  track: (write: Promise<void>) => void;
  data: () => LearnerData;
  update: (change: (data: LearnerData) => LearnerData) => void;
};

type Answered = {
  key: string;
  targets: Parameters<typeof reviewAnswer>[1]['targets'];
  at: number;
  ms: number;
  day: string;
  category: Category;
  outcome: RatedOutcome;
  hinted: boolean;
};

export function createTrainer(deps: Deps): Trainer {
  const { uid, timeZone, scheduler } = deps;
  const initial = deps.data();
  const known = {
    progress: new Set(Object.keys(initial.progress)),
    months: new Set(Object.keys(initial.stats)),
    logDays: new Set<string>(),
    removed: new Set(Object.keys(initial.removed)),
    words: new Set(Object.keys(initial.words)),
  };
  const buffer = new Map<string, { counters: DayCounters; telemetry: Telemetry }>();
  let calls = 0;
  let unsummarised = false;
  let lastAnswerDay: string | null = null;
  let answered: Answered | null = null;

  const send = (ops: readonly WriteOp[], tracked = false): void => {
    if (ops.length === 0) return;
    const write = deps.write(ops);
    if (tracked) deps.track(write);
  };

  const targetsOf = (card: SessionCard) => {
    const states = statesOf(deps.data());
    const keys = card.linkedKey === null ? [card.key] : [card.key, card.linkedKey];
    const [own, ...linked] = keys.map((key) => ({ key, state: states[key] ?? null, reviewId: deps.newId() }));
    return [own as NonNullable<typeof own>, ...linked] as const;
  };

  const learn = (keys: readonly string[]): void => {
    for (const key of keys) {
      const place = placeOf(key);
      if (place.collection === 'progress') known.progress.add(place.doc);
      const pageId = place.collection === 'words' ? pageOfWord(deps.data(), place.id) : undefined;
      if (pageId !== undefined) known.words.add(pageId);
    }
  };

  const save = (day: string, states: Readonly<Record<string, EntryState>>, records: Readonly<Record<string, ReviewLogRecord>>): void => {
    deps.update((data) => withStates(data, states));
    send(answerOps({ uid, day, states, records, pages: deps.data().words, known }), true);
    learn(Object.keys(states));
    known.logDays.add(day);
  };

  const addToDay = (day: string, counters: DayCounters, telemetry: Telemetry): void => {
    const before = buffer.get(day) ?? { counters: emptyCounters(), telemetry: {} };
    buffer.set(day, { counters: addCounters(before.counters, counters), telemetry: addTelemetry(before.telemetry, telemetry) });
  };

  const unreport = (day: string): void => {
    const { counters, telemetry } = buffer.get(day) ?? { counters: emptyCounters(), telemetry: {} };
    const { reports = 0, ...rest } = telemetry;
    const left = reports === 1 ? rest : { ...rest, reports: reports - 1 };
    if (!hasCounts(counters) && Object.keys(left).length === 0) buffer.delete(day);
    else buffer.set(day, { counters, telemetry: left });
  };

  const buffered = (day: string, counters: DayCounters, telemetry: Telemetry): void => {
    addToDay(day, counters, telemetry);
    lastAnswerDay = day;
    unsummarised = true;
    if (++calls % FLUSH_EVERY === 0) send(flush());
  };

  const flush = (): WriteOp[] => {
    const days = [...buffer];
    buffer.clear();
    const data = deps.data();
    const states = statesOf(data);
    const buckets = intervalHistogram(itemKeysOf(data).map((key) => states[key] ?? null));
    return days.flatMap(([day, { counters, telemetry: pending }]) => {
      const exists = data.stats[day.slice(0, 7)]?.days?.[day.slice(8)] !== undefined;
      const telemetry = hasCounts(counters) || exists ? pending : null;
      if (telemetry === null && Object.keys(pending).length > 0) buffer.set(day, { counters: emptyCounters(), telemetry: pending });
      const written = flushOps({ uid, day, counters, buckets, telemetry, known });
      if (written.length > 0) known.months.add(day.slice(0, 7));
      deps.update((current) => withDay(current, day, counters, buckets, telemetry));
      return written;
    });
  };

  const summarise = (): WriteOp => {
    const data = deps.data();
    const summary = summaryOf({ months: data.stats, states: statesOf(data), keys: entryKeysOf(data), now: deps.now(), timeZone });
    unsummarised = false;
    return summaryOp(uid, summary);
  };

  const mark = (removals: Removals): Removals => {
    deps.update((data) => withRemovals(data, removals));
    send(removalOps(uid, removals, known), true);
    for (const key of Object.keys(removals)) {
      const place = placeOf(key);
      if (place.collection === 'progress') known.removed.add(place.doc);
    }
    unsummarised = true;
    return removals;
  };

  const put = (pageId: string, id: string, word: Word | null): void => {
    deps.update((data) => withWord(data, pageId, id, word));
    send([wordOps(uid, pageId, id, word, deps.data().words[pageId], known)], true);
    known.words.add(pageId);
    unsummarised = true;
  };

  return {
    answer(card, outcome, hinted, ms) {
      const now = deps.now();
      const day = dayKey(now, timeZone);
      const targets = targetsOf(card);
      const { states, records } = reviewAnswer(scheduler, { targets, outcome, now, ms });
      save(day, states, records);
      answered = { key: card.key, targets, at: now, ms, day, category: card.category, outcome, hinted };
      buffered(day, answerCounters({ outcome, hinted, ms, category: card.category }), answerTelemetry(card.type, outcome));
      return states;
    },
    override(card) {
      const last = answered;
      if (last === null || last.key !== card.key || last.outcome !== 'wrong' || last.hinted) return {};
      answered = null;
      const current = statesOf(deps.data());
      const [own, ...linked] = last.targets.map(({ key, state, reviewId }) => ({
        key,
        before: state,
        hard: current[key]?.hard ?? null,
        corrects: reviewId,
        reviewId: deps.newId(),
      }));
      const targets = [own as NonNullable<typeof own>, ...linked] as const;
      const { states, records } = overrideAnswer(scheduler, { targets, answeredAt: last.at, ms: last.ms });
      save(last.day, states, records);
      addToDay(last.day, overrideCounters(last.category), {});
      unsummarised = true;
      return states;
    },
    skip(card, ms) {
      const now = deps.now();
      const day = dayKey(now, timeZone);
      answered = null;
      const { records } = skipAnswer({ targets: targetsOf(card), now, ms });
      send(answerOps({ uid, day, states: {}, records, pages: deps.data().words, known }), true);
      known.logDays.add(day);
      buffered(day, { ...emptyCounters(), skip: 1 }, answerTelemetry(card.type, 'skip'));
    },
    hint() {
      addToDay(dayKey(deps.now(), timeZone), emptyCounters(), HINT_TELEMETRY);
    },
    describe() {
      addToDay(dayKey(deps.now(), timeZone), emptyCounters(), DESCRIBE_TELEMETRY);
    },
    ask() {
      addToDay(dayKey(deps.now(), timeZone), emptyCounters(), ASK_TELEMETRY);
    },
    end(mode) {
      answered = null;
      if (mode !== null) addToDay(lastAnswerDay ?? dayKey(deps.now(), timeZone), emptyCounters(), sessionTelemetry(mode));
      send([...flush(), summarise()]);
    },
    hide() {
      const ops = flush();
      send(unsummarised ? [...ops, summarise()] : ops);
    },
    start() {
      send([...flush(), summarise()]);
    },
    remove(key) {
      if (answered?.key === key) answered = null;
      return mark({ [key]: deps.now() });
    },
    restore(key) {
      return mark({ [key]: null });
    },
    saveWord(id, fields) {
      const data = deps.data();
      const now = deps.now();
      const saved = id ?? newWordId(deps.randomBytes());
      const pageId = (id === null ? undefined : pageOfWord(data, id)) ?? wordPageFor(data.words, dayKey(now, timeZone).slice(0, 7));
      put(pageId, saved, { ...fields, at: data.words[pageId]?.words?.[saved]?.at ?? now });
      return saved;
    },
    deleteWord(id) {
      const pageId = pageOfWord(deps.data(), id);
      if (pageId !== undefined) put(pageId, id, null);
    },
    setHard(key, on) {
      const state = statesOf(deps.data())[key];
      if (state === undefined || state.lastReviewAt === null) return {};
      const hard = { state: on ? ('hard' as const) : ('off' as const), at: deps.now(), auto: false };
      const marked = { ...state, hard };
      const states = { [key]: marked };
      deps.update((data) => withStates(data, states));
      send(hardOps(uid, key, marked, deps.data().words, known), true);
      learn([key]);
      unsummarised = true;
      return states;
    },
    report(input, counters) {
      const day = dayKey(deps.now(), timeZone);
      addToDay(day, emptyCounters(), REPORT_TELEMETRY);
      const write = deps.write(reportOps(uid, input, counters));
      write.then(undefined, () => unreport(day));
      deps.track(write);
      return write;
    },
  };
}
