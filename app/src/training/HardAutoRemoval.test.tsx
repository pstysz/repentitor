import { AUTO_REMOVE_GAP } from '@repentitor/core/srs/hard';
import type { EntryState } from '@repentitor/core/srs/state';
import { DAY } from '@repentitor/core/srs/time';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { WordPage } from '@repentitor/core/store/words';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerState } from '../learner/port.ts';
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
  test('a right answer after the gap shows the toast with the task title inside the session slot', async () => {
    const lastRight = NOW - AUTO_REMOVE_GAP;
    const { user } = await startSession({ status: 'fresh', data: lessonData(hardState(lastRight, markedAt(lastRight))) });
    await answerRight(user, 'get up');
    const toast = await screen.findByText(TOAST);
    const row = screen.getByRole('button', { name: 'Next' }).parentElement as HTMLElement;
    expect((row.firstElementChild as Element).contains(toast)).toBe(true);
    expect(screen.getByRole('button', { name: 'More' })).toBeDefined();
  });

  test('a right answer before the gap shows no toast', async () => {
    const lastRight = NOW - AUTO_REMOVE_GAP + 3_600_000;
    const { user } = await startSession({ status: 'fresh', data: lessonData(hardState(lastRight, markedAt(lastRight))) });
    await answerRight(user, 'get up');
    expect(screen.getByRole('region', { name: 'Correct' })).toBeDefined();
    expect(screen.queryByText(TOAST)).toBeNull();
  });

  test('a right answer on an entry that is not tricky shows no toast', async () => {
    const lastRight = NOW - AUTO_REMOVE_GAP;
    const { user } = await startSession({ status: 'fresh', data: lessonData(hardState(lastRight, null)) });
    await answerRight(user, 'get up');
    expect(screen.getByRole('region', { name: 'Correct' })).toBeDefined();
    expect(screen.queryByText(TOAST)).toBeNull();
  });

  test('an own word shows its English text as the title', async () => {
    const lastRight = NOW - AUTO_REMOVE_GAP;
    const { user } = await startSession(
      { status: 'fresh', data: ownData(hardState(lastRight, markedAt(lastRight))) },
      '#/library/words',
      'Practise own words',
    );
    await answerRight(user, 'gather');
    expect(await screen.findByText('"gather" is no longer tricky.')).toBeDefined();
  });

  test('an answer after its lesson left the data removes the flag without a toast and the card advances', async () => {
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

  test('an answer while the learner data is loading shows no toast', async () => {
    const lastRight = NOW - AUTO_REMOVE_GAP;
    const { user, emit } = await startSession({ status: 'fresh', data: lessonData(hardState(lastRight, markedAt(lastRight))) });
    act(() => emit({ status: 'loading' }));
    await answerRight(user, 'get up');
    expect(screen.queryByText(TOAST)).toBeNull();
  });
});
