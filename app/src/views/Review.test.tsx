import type { EntryState } from '@repentitor/core/srs/state';
import { DAY } from '@repentitor/core/srs/time';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort } from '../learner/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

const NOW = Date.parse('2026-11-16T10:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

const reviewState = (interval: number, dueAt: number): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability: interval,
  stabilityFast: interval,
  difficulty: 5,
  scheduledDays: interval,
  learningStep: 0,
  reps: 4,
  lapses: 0,
  lastReviewAt: dueAt - interval * DAY,
  dueAt,
  v: 1,
  recent: [],
  hard: null,
});

const vocab = (n: number): LessonDoc['items'][number] => ({
  id: `v${n}`,
  kind: 'vocab',
  native: `Native ${n}`,
  en: `word ${n}`,
  accept: [`word ${n}`],
  alt: [],
  context: `I use word ${n}.`,
  note: '',
  tags: [],
  source: 'tutor',
});

const lessonOf = (count: number): LessonDoc => ({
  schemaVersion: 1,
  id: 'L03',
  kind: 'lesson',
  number: 3,
  title: 'Lesson 3',
  topic: 'Future plans',
  date: '2026-01-12',
  dateApprox: false,
  order: 3,
  items: Array.from({ length: count }, (_, i) => vocab(i + 1)),
  grammar: [],
  exercises: [],
  updatedAt: 1,
});

const dataOf = (count: number, states: Record<string, EntryState>): LearnerData => ({
  lessons: { L03: lessonOf(count) },
  progress: { L03: { schemaVersion: 1, updatedAt: null, items: states, exercises: {} } },
  words: {},
  removed: {},
  stats: {},
});

function openReview(data: LearnerData): LearnerPort {
  history.replaceState(null, '', '#/review');
  const learner = fakeLearner({ status: 'fresh', data });
  render(<App learner={learner} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
  return learner;
}

const sessionModes = (port: LearnerPort): string[] =>
  vi
    .mocked(port.write)
    .mock.calls.flatMap(([ops]) => ops.flatMap((op) => op.fields))
    .flatMap(({ path }) => (path[2] === 'telemetry' && path[3] === 'sessions' ? [String(path[4])] : []));

async function answerShownCard(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  const shown = screen.getByText(/^Native \d+$/).textContent?.replace('Native', 'word');
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), `${shown}{Enter}`);
  await user.click(screen.getByRole('button', { name: 'End' }));
}

const startButton = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Start' });

test.skip('shows the due and new counts and starts a session of due first', async () => {
  const learner = openReview(dataOf(4, { v1: reviewState(1, NOW - 1000), v2: reviewState(1, NOW - 2000), v3: reviewState(1, NOW + DAY) }));
  expect(screen.getByRole('heading', { level: 1, name: 'Review' })).toBeDefined();
  expect(screen.getByRole('heading', { level: 2, name: '2 cards due' })).toBeDefined();
  expect(screen.getByText('1 new card. A session takes at most 25.')).toBeDefined();
  await waitFor(() => expect(startButton().disabled).toBe(false));
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(startButton());
  expect(screen.getByText('1 of 3')).toBeDefined();
  expect(screen.queryAllByText(/^Native [12]$/)).toHaveLength(1);
  expect(screen.queryByText('Native 3')).toBeNull();
  expect(screen.queryByText('Native 4')).toBeNull();
  await answerShownCard(user);
  expect(sessionModes(learner)).toEqual(['review']);
});

test('keeps Start for new cards when nothing is due', async () => {
  openReview(dataOf(3, { v1: reviewState(1, NOW + DAY) }));
  expect(screen.getByRole('heading', { level: 2, name: 'Nothing due' })).toBeDefined();
  expect(screen.getByText('2 new cards wait. A session takes at most 25.')).toBeDefined();
  await waitFor(() => expect(startButton().disabled).toBe(false));
});

test('shows the next due day and no Start when nothing waits', () => {
  openReview(dataOf(2, { v1: reviewState(1, NOW + DAY), v2: reviewState(1, NOW + DAY + 3_600_000) }));
  expect(screen.getByRole('heading', { level: 2, name: 'Nothing due' })).toBeDefined();
  expect(screen.getByText('The next 2 cards are due tomorrow.')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Random 20' })).toBeDefined();
  cleanup();
  openReview(dataOf(1, { v1: reviewState(1, NOW + 5 * DAY) }));
  expect(screen.getByText('The next card is due Nov 21.')).toBeDefined();
});

test('shows tomorrow for the next calendar day across a clock change', () => {
  for (const [now, due] of [
    ['2027-03-27T22:30:00Z', '2027-03-28T10:00:00Z'],
    ['2027-10-30T22:30:00Z', '2027-11-01T10:00:00Z'],
  ] as const) {
    vi.setSystemTime(Date.parse(now));
    openReview(dataOf(1, { v1: reviewState(1, Date.parse(due)) }));
    expect(screen.getByText('The next card is due tomorrow.')).toBeDefined();
    cleanup();
  }
});

test('shows no lead when cards are due and none is new', () => {
  openReview(dataOf(2, { v1: reviewState(1, NOW - 1000), v2: reviewState(1, NOW + DAY) }));
  expect(screen.getByRole('heading', { level: 2, name: '1 card due' })).toBeDefined();
  expect(screen.queryByText(/A session takes at most/)).toBeNull();
});

const withRemoved = (data: LearnerData, ...ids: string[]): LearnerData => ({
  ...data,
  removed: { L03: { schemaVersion: 1, updatedAt: null, items: Object.fromEntries(ids.map((id) => [id, NOW])) } },
});

test('a removed due entry leaves the due count and the review set', async () => {
  openReview(withRemoved(dataOf(2, { v1: reviewState(1, NOW - 1000), v2: reviewState(1, NOW - 2000) }), 'v2'));
  expect(screen.getByRole('heading', { level: 2, name: '1 card due' })).toBeDefined();
  await waitFor(() => expect(startButton().disabled).toBe(false));
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(startButton());
  expect(screen.getByText('1 of 1')).toBeDefined();
  expect(screen.getByText('Native 1')).toBeDefined();
});

test('shows Nothing due when the only due entry is removed', () => {
  openReview(withRemoved(dataOf(1, { v1: reviewState(1, NOW - 1000) }), 'v1'));
  expect(screen.getByRole('heading', { level: 2, name: 'Nothing due' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
});

test('says today when the next cards are due later today', () => {
  openReview(dataOf(1, { v1: reviewState(1, NOW + 3_600_000) }));
  expect(screen.getByText('The next card is due today.')).toBeDefined();
});

test.skip('starts Random 20', async () => {
  const learner = openReview(dataOf(25, {}));
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Random 20' }).disabled).toBe(false));
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(screen.getByRole('button', { name: 'Random 20' }));
  expect(screen.getByText('1 of 20')).toBeDefined();
  await answerShownCard(user);
  expect(sessionModes(learner)).toEqual(['random']);
});

test('shows the histogram values and the mastered caption', () => {
  openReview(
    dataOf(5, {
      v1: reviewState(0, NOW + DAY),
      v2: reviewState(2, NOW + DAY),
      v3: reviewState(10, NOW + DAY),
      v4: reviewState(20, NOW + DAY),
    }),
  );
  expect(screen.getByRole('heading', { level: 2, name: 'Intervals' })).toBeDefined();
  const figure = screen.getByRole('figure');
  const columns = within(figure).getAllByRole('listitem');
  expect(columns.map((column) => column.textContent)).toEqual([
    '2 cards, interval under 1 day',
    '1 card, interval 1 to 3 days',
    '0 cards, interval 3 to 7 days',
    '1 card, interval 7 to 16 days',
    '1 card, interval 16 to 35 days',
    '0 cards, interval 35 to 90 days',
    '0 cards, interval 90 days or more',
  ]);
  for (const label of ['<1', '1–3', '3–7', '7–16', '16–35', '35–90', '90+', 'mastered']) {
    expect(within(figure).getByText(label).closest('[aria-hidden="true"]')).not.toBeNull();
  }
  expect(within(figure).getByText('Cards by interval in days. 2 of 5 are mastered, with an interval of 7 days or more.')).toBeDefined();
});

test('draws zero-height bars when every bucket is zero', () => {
  openReview(dataOf(0, {}));
  const columns = within(screen.getByRole('figure')).getAllByRole('listitem');
  expect(columns).toHaveLength(7);
  for (const column of columns) {
    const bar = column.lastElementChild as HTMLElement;
    expect(bar.style.height).toMatch(/^0(px)?$/);
  }
});

test('shows the empty state without lessons', () => {
  openReview({ lessons: {}, progress: {}, words: {}, removed: {}, stats: {} });
  expect(screen.getByRole('heading', { level: 2, name: 'No lessons yet' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  expect(screen.queryByRole('figure')).toBeNull();
});
