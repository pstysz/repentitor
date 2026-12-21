import type { SessionCard } from '@repentitor/core/session/card';
import type { EntryState } from '@repentitor/core/srs/state';
import { progressPath, statsMonthPath, statsSummaryPath } from '@repentitor/core/store/paths';
import { act, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { AuthGate } from '../auth/auth.tsx';
import { UNSYNCED_KEY } from '../offline/unsynced.ts';
import { ProfileGate } from '../profile/ProfileGate.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner, liveLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { LearnerDataProvider, useLatestLearnerData, useLearnerData, useLearnerPort, useTraining, useUnsyncedCount } from './LearnerData.tsx';
import type { LearnerData, LearnerPort, LearnerState } from './port.ts';

afterEach(() => {
  Reflect.deleteProperty(navigator, 'storage');
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function Probe(): string {
  return useLearnerData().status;
}

function mount(port: LearnerPort) {
  return render(
    <AuthGate auth={signedIn}>
      <ProfileGate profile={fakeProfile({ status: 'present', data: presentData })}>
        <LearnerDataProvider port={port}>
          <Probe />
        </LearnerDataProvider>
      </ProfileGate>
    </AuthGate>,
  );
}

test('watches with the uid and the account time zone', () => {
  const port = fakeLearner({ status: 'loading' });
  mount(port);
  expect(port.watch).toHaveBeenCalledWith('learner-1', 'Europe/Berlin', expect.any(Function));
});

test('children read the emitted state', () => {
  const state: LearnerState = { status: 'fresh', data: { lessons: {}, progress: {}, words: {}, removed: {}, stats: {} } };
  mount(fakeLearner(state));
  expect(screen.getByText('fresh')).toBeTruthy();
});

test('children render while loading', () => {
  mount(fakeLearner({ status: 'loading' }));
  expect(screen.getByText('loading')).toBeTruthy();
});

test('unmount stops the watch', () => {
  const stop = vi.fn();
  const view = mount({
    watch: vi.fn(() => stop),
    write: vi.fn(() => Promise.resolve()),
    refreshLessons: vi.fn(),
    reread: vi.fn(),
    pendingWrites: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
  });
  view.unmount();
  expect(stop).toHaveBeenCalled();
});

const reads: { latest: () => LearnerData | null; rendered: LearnerState | null } = { latest: () => null, rendered: null };

function Reader(): null {
  reads.latest = useLatestLearnerData();
  reads.rendered = useLearnerData();
  return null;
}

function Latest(): null {
  useLatestLearnerData();
  return null;
}

test('the latest learner data reads an emitted state before its render commits', () => {
  const first = { lessons: {}, progress: {}, words: {}, removed: {}, stats: {} };
  const next = { ...first, stats: { summary: {} } } as unknown as LearnerData;
  const learner = liveLearner({ status: 'fresh', data: first });
  render(
    <AuthGate auth={signedIn}>
      <ProfileGate profile={fakeProfile({ status: 'present', data: presentData })}>
        <LearnerDataProvider port={learner.port}>
          <Reader />
        </LearnerDataProvider>
      </ProfileGate>
    </AuthGate>,
  );
  const read = reads.latest;
  expect(read()).toEqual(first);
  act(() => {
    learner.emit({ status: 'fresh', data: next });
    expect(read()).toEqual(next);
    expect(reads.rendered).toEqual({ status: 'fresh', data: first });
  });
  expect(reads.latest).toBe(read);
  expect(reads.rendered).toEqual({ status: 'fresh', data: next });
});

test('useLatestLearnerData outside the provider throws', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(() => render(<Latest />)).toThrow('useLatestLearnerData outside LearnerDataProvider');
});

test('useLearnerData outside the provider throws', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(() => render(<Probe />)).toThrow('useLearnerData outside LearnerDataProvider');
});

const empty = { lessons: {}, progress: {}, words: {}, removed: {}, stats: {} };

const unreviewed: EntryState = {
  state: 2,
  scheduleStatus: 'review',
  stability: 3,
  stabilityFast: 2,
  difficulty: 5,
  dueAt: 1_000,
  lastReviewAt: null,
  reps: 1,
  lapses: 0,
  scheduledDays: 3,
  learningStep: 0,
  v: 1,
  recent: [],
  hard: null,
};

const vocab: SessionCard = {
  key: 'L01:c01',
  type: 'vocab',
  prompt: 'p',
  cue: null,
  answer: 'a',
  target: { accept: ['a'], alt: [], strictPunct: false, strictSpelling: false },
  options: null,
  reveal: null,
  explain: '',
  linkedKey: null,
  category: 'vocab',
};

let trainer: ReturnType<typeof useTraining> = null;
let progress: string[] = [];
let docs: LearnerData['progress'] = {};
let removed: LearnerData['removed'] = {};
let words: LearnerData['words'] = {};
let items: NonNullable<LearnerData['progress'][string]['items']> = {};

function Trained(): string {
  const state = useLearnerData();
  const current = useTraining();
  useEffect(() => {
    trainer = current;
  }, [current]);
  progress = state.status === 'loading' ? [] : Object.keys(state.data.progress);
  items = state.status === 'loading' ? {} : (state.data.progress.L01?.items ?? {});
  docs = state.status === 'loading' ? {} : state.data.progress;
  removed = state.status === 'loading' ? {} : state.data.removed;
  words = state.status === 'loading' ? {} : state.data.words;
  return `${state.status}:${current === null ? 'no-trainer' : 'trainer'}`;
}

function mountTrained(port: LearnerPort, timezone = presentData.timezone) {
  return render(
    <AuthGate auth={signedIn}>
      <ProfileGate profile={fakeProfile({ status: 'present', data: { ...presentData, timezone } })}>
        <LearnerDataProvider port={port}>
          <Trained />
        </LearnerDataProvider>
      </ProfileGate>
    </AuthGate>,
  );
}

const ready = async (port: LearnerPort, timezone?: string) => {
  const view = mountTrained(port, timezone);
  await waitFor(() => expect(trainer).not.toBeNull());
  return view;
};

const answer = (): void => {
  act(() => {
    trainer?.answer(vocab, 'correct', false, 900);
  });
};

const hide = (state: 'hidden' | 'visible'): void => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
};

const written = (port: LearnerPort) => vi.mocked(port.write).mock.calls.flatMap(([ops]) => ops);
const summaries = (port: LearnerPort) => written(port).filter((op) => op.path.endsWith('/summary'));

test('useTraining is null while loading', () => {
  mountTrained(fakeLearner({ status: 'loading' }));
  expect(screen.getByText('loading:no-trainer')).toBeTruthy();
});

test('an answer changes the learner data without a new watch', async () => {
  const port = fakeLearner({ status: 'cached', data: empty });
  await ready(port);
  expect(progress).toEqual([]);
  answer();
  expect(progress).toEqual(['L01']);
  expect(port.watch).toHaveBeenCalledTimes(1);
});

test('a fresh emission keeps the answered state', async () => {
  const { port, emit } = liveLearner({ status: 'cached', data: empty });
  await ready(port);
  answer();
  act(() => emit({ status: 'fresh', data: empty }));
  expect(progress).toEqual(['L01']);
});

test('a snapshot that still holds the wrong answer shows the override', async () => {
  const { port, emit } = liveLearner({ status: 'cached', data: empty });
  await ready(port);
  let wrong: EntryState | undefined;
  let overridden: EntryState | undefined;
  act(() => {
    wrong = trainer?.answer(vocab, 'wrong', false, 900)['L01:c01'];
  });
  act(() => {
    overridden = trainer?.override(vocab)['L01:c01'];
  });
  expect(overridden).not.toEqual(wrong);
  act(() =>
    emit({ status: 'fresh', data: { ...empty, progress: { L01: { schemaVersion: 1, updatedAt: 7, items: { c01: wrong as EntryState } } } } }),
  );
  expect(items.c01).toEqual(overridden);
});

test('a snapshot that still holds the flagged wrong answer shows the override', async () => {
  const { port, emit } = liveLearner({ status: 'cached', data: empty });
  await ready(port);
  let wrong: EntryState | undefined;
  let overridden: EntryState | undefined;
  act(() => {
    wrong = trainer?.answer(vocab, 'wrong', false, 900)['L01:c01'];
  });
  act(() => {
    trainer?.setHard('L01:c01', true);
  });
  const flag = items.c01?.hard ?? null;
  expect(flag).not.toBeNull();
  act(() => {
    overridden = trainer?.override(vocab)['L01:c01'];
  });
  expect(overridden?.hard).toEqual(flag);
  const flaggedWrong = { ...(wrong as EntryState), hard: flag };
  expect(overridden).not.toEqual(flaggedWrong);
  act(() => emit({ status: 'fresh', data: { ...empty, progress: { L01: { schemaVersion: 1, updatedAt: 7, items: { c01: flaggedWrong } } } } }));
  expect(items.c01).toEqual(overridden);
});

test('a fresh emission keeps a pending hard toggle', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(9);
  const reviewed = { ...unreviewed, lastReviewAt: 5 };
  const stored = { ...empty, progress: { L01: { schemaVersion: 1 as const, updatedAt: 7, items: { c01: reviewed } } } };
  const { port, emit } = liveLearner({ status: 'cached', data: stored });
  await ready(port);
  act(() => {
    trainer?.setHard('L01:c01', true);
  });
  act(() => emit({ status: 'fresh', data: stored }));
  expect(docs.L01?.items?.c01).toEqual({ ...reviewed, hard: { state: 'hard', at: 9, auto: false } });
});

test('a fresh emission keeps a pending removal and a pending restore', async () => {
  const stored = { ...empty, removed: { L02: { schemaVersion: 1 as const, updatedAt: 7, items: { c01: 5 } } } };
  const { port, emit } = liveLearner({ status: 'cached', data: stored });
  await ready(port);
  act(() => {
    trainer?.remove('L01:c01');
    trainer?.restore('L02:c01');
  });
  act(() => emit({ status: 'fresh', data: stored }));
  expect(Object.keys(removed.L01?.items ?? {})).toEqual(['c01']);
  expect(removed.L02?.items).toEqual({});
});

test('remove, restore and remove of one key keep the last action after a fresh emission', async () => {
  const { port, emit } = liveLearner({ status: 'cached', data: empty });
  await ready(port);
  act(() => {
    trainer?.remove('L01:c01');
    trainer?.restore('L01:c01');
    trainer?.remove('L01:c01');
  });
  act(() => emit({ status: 'fresh', data: empty }));
  expect(Object.keys(removed.L01?.items ?? {})).toEqual(['c01']);
});

const withMark = (doc: string, at: number) => ({
  ...empty,
  removed: { [doc]: { schemaVersion: 1 as const, updatedAt: at, items: { c01: at } } },
});

test('a confirmed removal yields to a later restore from another device', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(5);
  const { port, emit } = liveLearner({ status: 'cached', data: empty });
  await ready(port);
  act(() => {
    trainer?.remove('L01:c01');
  });
  act(() => emit({ status: 'fresh', data: withMark('L01', 5) }));
  act(() => emit({ status: 'fresh', data: empty }));
  expect(removed.L01?.items ?? {}).not.toHaveProperty('c01');
});

test('a confirmed restore yields to a later removal from another device', async () => {
  const { port, emit } = liveLearner({ status: 'cached', data: withMark('L02', 5) });
  await ready(port);
  act(() => {
    trainer?.restore('L02:c01');
  });
  act(() => emit({ status: 'fresh', data: empty }));
  act(() => emit({ status: 'fresh', data: withMark('L02', 9) }));
  expect(removed.L02?.items?.c01).toBe(9);
});

test('an emission with an earlier removal keeps the pending removal', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(5);
  const { port, emit } = liveLearner({ status: 'cached', data: empty });
  await ready(port);
  act(() => {
    trainer?.remove('L01:c01');
  });
  act(() => emit({ status: 'fresh', data: withMark('L01', 3) }));
  expect(removed.L01?.items?.c01).toBe(5);
});

const savedAt = Date.parse('2026-12-02T12:00:00+01:00');
const fields = { native: 'kot', en: 'cat', example: '', note: '', accept: [] };
const withWordOn = (id: string, at = savedAt) => ({
  ...empty,
  words: { '2026-12': { schemaVersion: 1 as const, updatedAt: 7, words: { [id]: { ...fields, at } } } },
});
const wordsOf = (): string[] => Object.values(words).flatMap((page) => Object.keys(page.words ?? {}));

test('a fresh emission without a pending new word keeps the word', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(savedAt);
  const { port, emit } = liveLearner({ status: 'cached', data: empty });
  await ready(port);
  let id = '';
  act(() => {
    id = trainer?.saveWord(null, fields) ?? '';
  });
  act(() => emit({ status: 'fresh', data: empty }));
  expect(words['2026-12']?.words?.[id]).toEqual({ ...fields, at: savedAt });
});

test('an emission that holds the same word confirms the pending word', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(savedAt);
  const { port, emit } = liveLearner({ status: 'cached', data: empty });
  await ready(port);
  let id = '';
  act(() => {
    id = trainer?.saveWord(null, fields) ?? '';
  });
  act(() => emit({ status: 'fresh', data: withWordOn(id) }));
  act(() => emit({ status: 'fresh', data: empty }));
  expect(wordsOf()).toEqual([]);
});

test('an emission with another version of the word keeps the pending word', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(savedAt);
  const { port, emit } = liveLearner({ status: 'cached', data: empty });
  await ready(port);
  let id = '';
  act(() => {
    id = trainer?.saveWord(null, fields) ?? '';
  });
  act(() => emit({ status: 'fresh', data: withWordOn(id, 1) }));
  expect(words['2026-12']?.words?.[id]?.at).toBe(savedAt);
});

test('a pending delete survives an emission that still holds the word', async () => {
  const stored = withWordOn('w1');
  const { port, emit } = liveLearner({ status: 'cached', data: stored });
  await ready(port);
  act(() => {
    trainer?.deleteWord('w1');
  });
  act(() => emit({ status: 'fresh', data: stored }));
  expect(wordsOf()).toEqual([]);
});

test('a confirmed delete yields to the word added again from another device', async () => {
  const stored = withWordOn('w1');
  const { port, emit } = liveLearner({ status: 'cached', data: stored });
  await ready(port);
  act(() => {
    trainer?.deleteWord('w1');
  });
  act(() => emit({ status: 'fresh', data: empty }));
  act(() => emit({ status: 'fresh', data: stored }));
  expect(wordsOf()).toEqual(['w1']);
});

test('a pending new word answered before its emission keeps its answered state', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(savedAt);
  const { port, emit } = liveLearner({ status: 'cached', data: empty });
  await ready(port);
  let id = '';
  act(() => {
    id = trainer?.saveWord(null, fields) ?? '';
  });
  act(() => {
    trainer?.answer({ ...vocab, key: `own:${id}` }, 'correct', false, 900);
  });
  act(() => emit({ status: 'fresh', data: empty }));
  expect(words['2026-12']?.items?.[id]?.reps).toBe(1);
});

test('the first fresh state writes one summary and a later emission none', async () => {
  const { port, emit } = liveLearner({ status: 'cached', data: empty });
  await ready(port);
  expect(summaries(port)).toHaveLength(0);
  act(() => emit({ status: 'fresh', data: empty }));
  expect(summaries(port)).toHaveLength(1);
  act(() => emit({ status: 'fresh', data: empty }));
  expect(summaries(port)).toHaveLength(1);
});

test('an offline first state writes one summary', async () => {
  const port = fakeLearner({ status: 'offline', data: empty });
  await ready(port);
  expect(summaries(port)).toHaveLength(1);
});

test('an offline first state with an unknown account time zone uses the device zone', async () => {
  const port = fakeLearner({ status: 'offline', data: empty });
  await ready(port, 'Mars/Olympus');
  expect(port.watch).toHaveBeenCalledWith('learner-1', Intl.DateTimeFormat().resolvedOptions().timeZone, expect.any(Function));
  expect(summaries(port)).toHaveLength(1);
});

test('hiding the page after an answer writes the flush and a summary', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.parse('2026-03-10T12:00:00+01:00'));
  const port = fakeLearner({ status: 'fresh', data: empty });
  await ready(port);
  answer();
  vi.mocked(port.write).mockClear();
  hide('hidden');
  expect(written(port).map((op) => op.path)).toEqual([statsMonthPath('learner-1', '2026-03'), statsSummaryPath('learner-1')]);
});

test('a visible page writes nothing on visibilitychange', async () => {
  const port = fakeLearner({ status: 'cached', data: empty });
  await ready(port);
  hide('visible');
  expect(port.write).not.toHaveBeenCalled();
});

const T0 = Date.parse('2026-12-02T10:00:00+01:00');
const T1 = Date.parse('2026-12-02T11:00:00+01:00');
const T2 = Date.parse('2026-12-02T12:00:00+01:00');

const reviewed = (steps: number[]): EntryState => ({
  ...unreviewed,
  reps: steps.length,
  lastReviewAt: steps.at(-1) ?? null,
  recent: steps.map((t) => ({ t, o: 'correct' as const })),
});

const withItem = (state: EntryState): LearnerData => ({
  ...empty,
  progress: { L01: { schemaVersion: 1, updatedAt: 7, items: { c01: state } } },
});

const rereadEmitting = (port: LearnerPort, emit: (next: LearnerState) => void, next: LearnerState): void => {
  vi.mocked(port.reread).mockImplementation(() => emit(next));
};

test('an item written by a second client before the page turns visible keeps its newer review step after the next answer', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T2);
  const { port, emit } = liveLearner({ status: 'cached', data: withItem(reviewed([T0])) });
  rereadEmitting(port, emit, { status: 'fresh', data: withItem(reviewed([T0, T1])) });
  await ready(port);
  hide('visible');
  answer();
  const progressWrite = written(port).find((op) => op.path === progressPath('learner-1', 'L01'));
  const item = progressWrite?.fields.find((field) => field.path.join('/') === 'items/c01');
  const spec = item?.value as { kind: 'value'; value: EntryState };
  expect(spec.value.recent.map((step) => step.t)).toEqual([T0, T1, T2]);
});

test('a visible page rereads once and hidden does not reread', async () => {
  const port = fakeLearner({ status: 'fresh', data: empty });
  await ready(port);
  hide('visible');
  expect(port.reread).toHaveBeenCalledTimes(1);
  hide('hidden');
  expect(port.reread).toHaveBeenCalledTimes(1);
});

test('the reread after a visible page writes one summary', async () => {
  const { port, emit } = liveLearner({ status: 'fresh', data: empty });
  rereadEmitting(port, emit, { status: 'fresh', data: empty });
  await ready(port);
  expect(summaries(port)).toHaveLength(1);
  hide('visible');
  expect(summaries(port)).toHaveLength(2);
  act(() => emit({ status: 'fresh', data: empty }));
  expect(summaries(port)).toHaveLength(2);
});

test('a reread that ends offline writes no summary until the next fresh emission', async () => {
  const { port, emit } = liveLearner({ status: 'fresh', data: empty });
  rereadEmitting(port, emit, { status: 'offline', data: empty });
  await ready(port);
  hide('visible');
  expect(summaries(port)).toHaveLength(1);
  act(() => emit({ status: 'fresh', data: empty }));
  expect(summaries(port)).toHaveLength(2);
});

test('a visible page during the start read writes one summary for the start', async () => {
  const { port, emit } = liveLearner({ status: 'cached', data: empty });
  await ready(port);
  hide('visible');
  act(() => emit({ status: 'fresh', data: empty }));
  expect(summaries(port)).toHaveLength(1);
});

test('unmount removes the visibilitychange listener', async () => {
  const port = fakeLearner({ status: 'cached', data: empty });
  const view = await ready(port);
  answer();
  vi.mocked(port.write).mockClear();
  view.unmount();
  hide('hidden');
  expect(port.write).not.toHaveBeenCalled();
});

function Counted(): string {
  return `${useUnsyncedCount()}:${useLearnerPort() === port ? 'port' : 'other'}`;
}

function PortProbe(): string {
  useLearnerPort();
  return '';
}

let port: LearnerPort;

function mountCounted(next: LearnerPort) {
  port = next;
  return render(
    <AuthGate auth={signedIn}>
      <ProfileGate profile={fakeProfile({ status: 'present', data: presentData })}>
        <LearnerDataProvider port={next}>
          <Counted />
        </LearnerDataProvider>
      </ProfileGate>
    </AuthGate>,
  );
}

test('the stored count clears when pending writes resolve', async () => {
  localStorage.setItem(UNSYNCED_KEY, '3');
  mountCounted(fakeLearner({ status: 'cached', data: empty }));
  await waitFor(() => expect(screen.getByText('0:port')).toBeTruthy());
  expect(localStorage.getItem(UNSYNCED_KEY)).toBeNull();
});

test('a rejected pendingWrites keeps the stored count', async () => {
  localStorage.setItem(UNSYNCED_KEY, '3');
  const next = fakeLearner({ status: 'cached', data: empty });
  vi.mocked(next.pendingWrites).mockReturnValue(Promise.reject(new Error('closed')));
  mountCounted(next);
  await act(() => Promise.resolve());
  expect(screen.getByText('3:port')).toBeTruthy();
  expect(localStorage.getItem(UNSYNCED_KEY)).toBe('3');
});

test('an answer counts until its write settles', async () => {
  const next = fakeLearner({ status: 'cached', data: empty });
  let settle: () => void = () => undefined;
  vi.mocked(next.write).mockReturnValue(new Promise<void>((done) => (settle = done)));
  const view = await ready(next);
  answer();
  expect(localStorage.getItem(UNSYNCED_KEY)).toBe('1');
  view.unmount();
  await act(async () => settle());
  expect(localStorage.getItem(UNSYNCED_KEY)).toBeNull();
});

test('useLearnerPort outside the provider throws', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(() => render(<PortProbe />)).toThrow('useLearnerPort outside LearnerDataProvider');
});

function stubStorage(persisted: boolean): ReturnType<typeof vi.fn> {
  const persist = vi.fn(() => Promise.resolve(true));
  Object.defineProperty(navigator, 'storage', {
    value: { persisted: vi.fn(() => Promise.resolve(persisted)), persist },
    configurable: true,
  });
  return persist;
}

test('the provider requests persistent storage on mount', async () => {
  const persist = stubStorage(false);
  mount(fakeLearner({ status: 'loading' }));
  await waitFor(() => expect(persist).toHaveBeenCalledOnce());
});

test('the provider skips the request when storage is already persisted', async () => {
  const persist = stubStorage(true);
  mount(fakeLearner({ status: 'loading' }));
  await waitFor(() => expect(navigator.storage.persisted).toHaveBeenCalledOnce());
  expect(persist).not.toHaveBeenCalled();
});
