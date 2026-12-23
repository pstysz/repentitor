import { AUTO_REMOVE_GAP } from '@repentitor/core/srs/hard';
import type { EntryState } from '@repentitor/core/srs/state';
import { DAY } from '@repentitor/core/srs/time';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { WordPage } from '@repentitor/core/store/words';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerState } from '../learner/port.ts';
import { TOAST_MS } from '../notices/durations.ts';
import { signedIn } from '../test-auth.ts';
import { liveLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

const NOW = Date.parse('2026-12-04T12:00:00+01:00');
const TOAST = '"get up" is no longer tricky.';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

const hardState = (lastRight: number, hard: EntryState['hard']): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability: 2,
  stabilityFast: 2,
  difficulty: 5,
  scheduledDays: 2,
  learningStep: 0,
  reps: 3,
  lapses: 0,
  lastReviewAt: lastRight,
  dueAt: NOW - DAY,
  v: 1,
  recent: [
    { t: lastRight - AUTO_REMOVE_GAP, o: 'correct' },
    { t: lastRight, o: 'correct' },
  ],
  hard,
});

const markedAt = (lastRight: number): EntryState['hard'] => ({ state: 'hard', at: lastRight - AUTO_REMOVE_GAP - DAY, auto: false });

const getUp: LessonDoc['items'][number] = {
  id: 'v1',
  kind: 'vocab',
  native: 'wstawać',
  en: 'get up',
  accept: ['get up'],
  alt: [],
  context: 'I GET UP at seven.',
  note: '',
  tags: [],
  source: 'tutor',
};

const lesson: LessonDoc = {
  schemaVersion: 1,
  id: 'L03',
  kind: 'lesson',
  number: 3,
  title: 'Lesson 3',
  topic: 'Future plans',
  date: '2026-01-12',
  dateApprox: false,
  order: 3,
  items: [getUp],
  grammar: [],
  exercises: [],
  updatedAt: 1,
};

const lessonData = (state: EntryState): LearnerData => ({
  lessons: { L03: lesson },
  progress: { L03: { schemaVersion: 1, updatedAt: null, items: { v1: state }, exercises: {} } },
  words: {},
  removed: {},
  stats: {},
});

const page = (state: EntryState): WordPage => ({
  schemaVersion: 1,
  updatedAt: null,
  words: { w1: { native: 'zbierać', en: 'gather', accept: ['gather'], example: '', note: '', at: 1 } },
  items: { w1: state },
});

const ownData = (state: EntryState): LearnerData => ({ lessons: {}, progress: {}, words: { '2026-02': page(state) }, removed: {}, stats: {} });

async function startSession(
  state: LearnerState,
  route = '#/review',
  button = 'Start',
): Promise<{ user: UserEvent; emit: (next: LearnerState) => void }> {
  history.replaceState(null, '', route);
  const { port, emit } = liveLearner(state);
  render(<App learner={port} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
  const start = screen.getByRole<HTMLButtonElement>('button', { name: button });
  await waitFor(() => expect(start.disabled).toBe(false));
  const user = userEvent.setup();
  await user.click(start);
  return { user, emit };
}

const answerRight = (user: UserEvent, text: string): Promise<void> =>
  user.type(screen.getByRole('textbox', { name: 'Your answer' }), `${text}{Enter}`);

describe('Hard entry auto-removal after 3 correct answers at least 3 days minus 3 hours apart, with a toast', () => {
  test.skip('a right answer after the gap shows the toast with the task title inside the session slot', async () => {
    const lastRight = NOW - AUTO_REMOVE_GAP;
    const { user } = await startSession({ status: 'fresh', data: lessonData(hardState(lastRight, markedAt(lastRight))) });
    await answerRight(user, 'get up');
    const toast = await screen.findByText(TOAST);
    const row = screen.getByRole('button', { name: 'Next' }).parentElement as HTMLElement;
    expect(row.contains(toast)).toBe(false);
    expect((row.previousElementSibling as Element).contains(toast)).toBe(true);
    expect(screen.getByRole('region', { name: 'Correct' }).contains(toast)).toBe(false);
    expect(screen.getByRole('button', { name: 'More' })).toBeDefined();
  });

  test.skip('a right answer before the gap shows no toast', async () => {
    const lastRight = NOW - AUTO_REMOVE_GAP + 3_600_000;
    const { user } = await startSession({ status: 'fresh', data: lessonData(hardState(lastRight, markedAt(lastRight))) });
    await answerRight(user, 'get up');
    expect(screen.getByRole('region', { name: 'Correct' })).toBeDefined();
    expect(screen.queryByText(TOAST)).toBeNull();
  });

  test.skip('a right answer on an entry that is not tricky shows no toast', async () => {
    const lastRight = NOW - AUTO_REMOVE_GAP;
    const { user } = await startSession({ status: 'fresh', data: lessonData(hardState(lastRight, null)) });
    await answerRight(user, 'get up');
    expect(screen.getByRole('region', { name: 'Correct' })).toBeDefined();
    expect(screen.queryByText(TOAST)).toBeNull();
  });

  test.skip('an own word shows its English text as the title', async () => {
    const lastRight = NOW - AUTO_REMOVE_GAP;
    const { user } = await startSession(
      { status: 'fresh', data: ownData(hardState(lastRight, markedAt(lastRight))) },
      '#/library/words',
      'Practise own words',
    );
    await answerRight(user, 'gather');
    expect(await screen.findByText('"gather" is no longer tricky.')).toBeDefined();
  });

  test.skip('an answer after its lesson left the data removes the flag without a toast and the card advances', async () => {
    const lastRight = NOW - AUTO_REMOVE_GAP;
    const data = lessonData(hardState(lastRight, markedAt(lastRight)));
    const { user, emit } = await startSession({ status: 'fresh', data });
    act(() => emit({ status: 'fresh', data: { ...data, lessons: {} } }));
    await answerRight(user, 'get up');
    expect(screen.getByRole('region', { name: 'Correct' })).toBeDefined();
    expect(screen.queryByText(TOAST)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.queryByRole('textbox', { name: 'Your answer' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });

  test.skip('an answer while the learner data is loading shows no toast', async () => {
    const lastRight = NOW - AUTO_REMOVE_GAP;
    const { user, emit } = await startSession({ status: 'fresh', data: lessonData(hardState(lastRight, markedAt(lastRight))) });
    act(() => emit({ status: 'loading' }));
    await answerRight(user, 'get up');
    expect(screen.queryByText(TOAST)).toBeNull();
  });
});

describe('the toast times out after the skip dialog', () => {
  const click = (name: string): Promise<void> => act(async () => void fireEvent.click(screen.getByRole('button', { name })));
  const touch = (target: Element): void => {
    fireEvent.pointerDown(target, { pointerType: 'touch' });
    fireEvent.pointerUp(target, { pointerType: 'touch' });
  };
  const english: Record<string, string> = { wstawać: 'get up', siadać: 'sit down', stać: 'stand up' };

  async function toastBehindSkippedCard(): Promise<string> {
    const lastRight = NOW - AUTO_REMOVE_GAP;
    const items = [
      getUp,
      { ...getUp, id: 'v2', native: 'siadać', en: 'sit down', accept: ['sit down'] },
      { ...getUp, id: 'v3', native: 'stać', en: 'stand up', accept: ['stand up'] },
    ];
    const marked = (): EntryState => hardState(lastRight, markedAt(lastRight));
    const data: LearnerData = {
      ...lessonData(marked()),
      lessons: { L03: { ...lesson, items } },
      progress: { L03: { schemaVersion: 1, updatedAt: null, items: { v1: marked(), v2: marked(), v3: marked() }, exercises: {} } },
    };
    await startSession({ status: 'fresh', data });
    vi.useRealTimers();
    vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const native = Object.keys(english).find((each) => screen.queryByText(each) !== null) as string;
    const title = `"${english[native]}" is no longer tricky.`;
    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: english[native] } });
    await click('Check');
    expect(screen.getByText(title)).toBeDefined();
    await click('Next');
    await click('Skip');
    await click('Skip in this session');
    return title;
  }

  const elapse = (): void => {
    act(() => vi.advanceTimersByTime(TOAST_MS));
  };

  test.skip('the toast times out after the skip dialog', async () => {
    const title = await toastBehindSkippedCard();
    elapse();
    expect(screen.queryByText(title)).toBeNull();
  });

  test.skip('the toast times out after the skip dialog and a touch on it', async () => {
    const title = await toastBehindSkippedCard();
    touch(screen.getByText(title));
    elapse();
    expect(screen.queryByText(title)).toBeNull();
  });

  test.skip('the toast times out after the skip dialog and a window blur', async () => {
    const title = await toastBehindSkippedCard();
    fireEvent.blur(window);
    elapse();
    expect(screen.queryByText(title)).toBeNull();
  });
});
