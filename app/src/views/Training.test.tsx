import type { EntryState } from '@repentitor/core/srs/state';
import { DAY } from '@repentitor/core/srs/time';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { ModelFeatures } from '@repentitor/core/store/platform-config';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FunctionsError } from 'firebase/functions';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort, LearnerState } from '../learner/port.ts';
import type { ModelPort } from '../model/ModelCalls.tsx';
import type { ServiceState, ServiceStatePort } from '../service/ServiceState.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

type Item = LessonDoc['items'][number];

const correction = (n: number): Item => ({
  id: `c${n}`,
  kind: 'correction',
  native: `Native ${n}`,
  full: `She WORKS ${n}`,
  answer: 'WORKS',
  accept: ['WORKS'],
  alt: [],
  note: '',
  tags: [],
  source: 'tutor',
  wrong: `She work ${n}`,
});

const vocab = (n: number): Item => ({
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

const exercise = (n: number): LessonDoc['exercises'][number] => ({
  id: `e${n}`,
  type: 'translate',
  prompt: 'Translate the sentence.',
  explain: 'Use the present simple.',
  native: `Native ${n}`,
  answer: `Answer ${n}`,
  accept: [`Answer ${n}`],
});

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
  items: [...[1, 2, 3, 4, 5].map(correction), ...Array.from({ length: 12 }, (_, i) => vocab(i + 1))],
  grammar: [{ id: 'g01', title: 'Will', rule: 'Use will for plans.', examples: [{ en: 'I WILL go.', ok: true }], source: 'tutor' }],
  exercises: [1, 2, 3, 4, 5, 6].map(exercise),
  updatedAt: 1,
};

const older: LessonDoc = { ...lesson, id: 'L02', number: 2, title: 'Lesson 2', topic: 'Past simple', order: 2 };

const data = (lessons: Record<string, LessonDoc>): LearnerData => ({ lessons, progress: {}, words: {}, removed: {}, stats: {} });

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

const model: ModelPort = { callable: vi.fn() };

function serviceOf(initial: ServiceState, features: ModelFeatures = 'on'): { port: ServiceStatePort; emit(state: ServiceState): void } {
  let listener: ((state: ServiceState, features: ModelFeatures) => void) | undefined;
  const port: ServiceStatePort = {
    watch: (next) => {
      listener = next;
      next(initial, features);
      return () => undefined;
    },
  };
  return { port, emit: (state) => act(() => listener?.(state, features)) };
}

function openTraining(learner: LearnerPort, port?: ModelPort, service?: ServiceStatePort): void {
  history.replaceState(null, '', '#/training');
  render(<App learner={learner} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} model={port} service={service} />);
}

const notice = 'Translations need Claude, so training leaves them out for now.';

const waiting = (): ModelPort => {
  const retryAt = Date.now() + 3_600_000;
  const request = vi.fn(() => Promise.reject(new FunctionsError('resource-exhausted', 'x', { retryAt })));
  return { callable: vi.fn(() => request) };
};

test('Training shows the latest lesson card', () => {
  openTraining(fakeLearner({ status: 'fresh', data: data({ L02: older, L03: lesson }) }));
  expect(screen.getByRole('heading', { level: 1, name: 'Training' })).toBeDefined();
  expect(screen.getByRole('heading', { level: 2, name: 'Latest lesson' })).toBeDefined();
  const cards = screen.getAllByRole('link').filter((link) => link.getAttribute('href')?.startsWith('#/lesson/'));
  expect(cards).toHaveLength(1);
  const card = cards[0] as HTMLElement;
  expect(card.getAttribute('href')).toBe('#/lesson/L03');
  expect(within(card).getByText('Lesson 3')).toBeDefined();
  const topic = within(card).getByText('Future plans');
  expect(topic.getAttribute('lang')).toBe('pl');
  expect(topic.getAttribute('dir')).toBe('auto');
  expect(topic.parentElement?.textContent).toBe('Future plans · Jan 12');
  const counts = within(card)
    .getAllByRole('listitem')
    .map((entry) => entry.textContent);
  expect(counts).toEqual(['5 Corrections', '12 Vocabulary', '1 Grammar', '6 Exercises']);
  expect(screen.queryByRole('heading', { level: 2, name: 'No lessons yet' })).toBeNull();
});

test('Training shows the empty state on fresh and offline data with zero lessons', () => {
  const states: LearnerState[] = [
    { status: 'fresh', data: data({}) },
    { status: 'offline', data: data({}) },
  ];
  for (const state of states) {
    openTraining(fakeLearner(state));
    expect(screen.getByRole('heading', { level: 1, name: 'Training' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 2, name: 'No lessons yet' })).toBeDefined();
    expect(screen.queryByText('Loading…')).toBeNull();
    cleanup();
  }
});

test('Training shows loading on loading and on cached data with zero lessons', () => {
  const states: LearnerState[] = [{ status: 'loading' }, { status: 'cached', data: data({}) }];
  for (const state of states) {
    openTraining(fakeLearner(state));
    expect(screen.getByRole('heading', { level: 1, name: 'Training' })).toBeDefined();
    expect(screen.getByText('Loading…')).toBeDefined();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    cleanup();
  }
});

test('Training shows the sync note', () => {
  localStorage.setItem('repentitor.unsynced', '3');
  openTraining(fakeLearner({ status: 'fresh', data: data({ L03: lesson }) }));
  expect(screen.getByText('3 answers not uploaded yet')).toBeDefined();
});

test('Training shows the card on iOS', () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
  );
  openTraining(fakeLearner({ status: 'fresh', data: data({ L03: lesson }) }));
  expect(screen.getByText('Add RepENtitor to your Home Screen')).toBeDefined();
});

const vocabOnly: LessonDoc = {
  ...lesson,
  id: 'L04',
  number: 4,
  title: 'Lesson 4',
  order: 4,
  items: Array.from({ length: 45 }, (_, i) => vocab(i + 1)),
  exercises: [],
};

const longVocab: Item = {
  id: 'v7',
  kind: 'vocab',
  native: 'Native 7',
  en: 'wake up early',
  accept: ['wake up early'],
  alt: [],
  context: 'I wake up early.',
  note: '',
  tags: [],
  source: 'tutor',
};

const waitLesson: LessonDoc = {
  ...lesson,
  id: 'L06',
  number: 6,
  title: 'Lesson 6',
  order: 6,
  items: [longVocab],
  grammar: [],
  exercises: [exercise(1)],
};

const translateOnly: LessonDoc = { ...lesson, id: 'L05', number: 5, title: 'Lesson 5', order: 5, items: [], exercises: [1, 2].map(exercise) };

const startButton = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Start' });

test('Quick training offers 5, 10 and 15 minutes with card counts and 10 selected', () => {
  openTraining(fakeLearner({ status: 'fresh', data: data({ L04: vocabOnly }) }));
  expect(screen.getByRole('heading', { level: 2, name: 'Quick training' })).toBeDefined();
  const lengths = screen.getAllByRole<HTMLInputElement>('radio');
  expect(lengths.map((length) => length.labels?.[0]?.textContent)).toEqual([
    '5 min about 15 cards',
    '10 min about 30 cards',
    '15 min about 45 cards',
  ]);
  expect(lengths.map((length) => length.checked)).toEqual([false, true, false]);
  expect(screen.getByRole('radio', { name: '10 min about 30 cards' })).toBe(lengths[1]);
});

test('only the selected session length shows the check mark', async () => {
  const user = userEvent.setup();
  openTraining(fakeLearner({ status: 'fresh', data: data({ L04: vocabOnly }) }));
  const marks = (): boolean[] => screen.getAllByRole<HTMLInputElement>('radio').map((length) => length.labels?.[0]?.querySelector('svg') !== null);
  expect(marks()).toEqual([false, true, false]);
  await user.click(screen.getByRole('radio', { name: '5 min about 15 cards' }));
  expect(marks()).toEqual([true, false, false]);
  expect(screen.getByRole('radio', { name: '10 min about 30 cards' })).toBeDefined();
});

test.skip('Start opens the session and hides navigation', async () => {
  const user = userEvent.setup();
  const learner = fakeLearner({ status: 'fresh', data: data({ L04: vocabOnly }) });
  openTraining(learner);
  expect(screen.getByRole('navigation', { name: 'Main' })).toBeDefined();
  await waitFor(() => expect(startButton().disabled).toBe(false));
  await user.click(startButton());
  expect(screen.getByRole('heading', { level: 1, name: 'Translate' })).toBeDefined();
  expect(screen.getByText('1 of 30')).toBeDefined();
  expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
  await answerShownCard(user);
  expect(sessionModes(learner)).toEqual(['quick']);
});

test('Quick training leaves out translate cards while model features are off', async () => {
  const learner = fakeLearner({ status: 'fresh', data: data({ L05: translateOnly }) });
  openTraining(learner);
  await waitFor(() => expect(learner.write).toHaveBeenCalled());
  expect(screen.getAllByRole<HTMLInputElement>('radio').map((length) => length.labels?.[0]?.textContent)).toEqual([
    '5 min about 0 cards',
    '10 min about 0 cards',
    '15 min about 0 cards',
  ]);
  expect(startButton().disabled).toBe(true);
});

test('Quick training leaves out translate cards while the device is offline', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const learner = fakeLearner({ status: 'fresh', data: data({ L05: translateOnly }) });
  openTraining(learner, model);
  await waitFor(() => expect(learner.write).toHaveBeenCalled());
  expect(screen.getByRole('radio', { name: '10 min about 0 cards' })).toBeDefined();
  expect(screen.getByText(notice)).toBeDefined();
});

test.each(['maintenance', 'hardStop'] as const)('Quick training leaves out translate cards in %s', async (state) => {
  const learner = fakeLearner({ status: 'fresh', data: data({ L05: translateOnly }) });
  openTraining(learner, model, serviceOf(state).port);
  await waitFor(() => expect(learner.write).toHaveBeenCalled());
  expect(screen.getByRole('radio', { name: '10 min about 0 cards' })).toBeDefined();
  expect(startButton().disabled).toBe(true);
  expect(screen.getByText(notice)).toBeDefined();
});

test('Quick training leaves out translate cards while the model features switch is off', async () => {
  const learner = fakeLearner({ status: 'fresh', data: data({ L05: translateOnly }) });
  openTraining(learner, model, serviceOf('normal', 'off').port);
  await waitFor(() => expect(learner.write).toHaveBeenCalled());
  expect(screen.getByRole('radio', { name: '10 min about 0 cards' })).toBeDefined();
  expect(startButton().disabled).toBe(true);
  expect(screen.getByText(notice)).toBeDefined();
});

test('a running session drops its translate cards when the service state changes', async () => {
  const user = userEvent.setup();
  const service = serviceOf('normal');
  openTraining(fakeLearner({ status: 'fresh', data: data({ L06: waitLesson }) }), model, service.port);
  const practise = screen.getByRole<HTMLButtonElement>('button', { name: 'Practise Lesson 6' });
  await waitFor(() => expect(practise.disabled).toBe(false));
  await user.click(practise);
  expect(screen.getByText('1 of 2')).toBeDefined();
  service.emit('maintenance');
  expect(screen.getByText('1 of 1')).toBeDefined();
});

test('a session note says the model is paused while the service state pauses it', async () => {
  const user = userEvent.setup();
  openTraining(fakeLearner({ status: 'fresh', data: data({ L06: waitLesson }) }), model, serviceOf('hardStop').port);
  const practise = screen.getByRole<HTMLButtonElement>('button', { name: 'Practise Lesson 6' });
  await waitFor(() => expect(practise.disabled).toBe(false));
  await user.click(practise);
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  expect(screen.queryByRole('button', { name: 'Describe' })).toBeNull();
  expect(screen.getByText('Claude features are paused for now.')).toBeDefined();
});

test('Quick training offers translate cards while model features are on', async () => {
  const learner = fakeLearner({ status: 'fresh', data: data({ L05: translateOnly }) });
  openTraining(learner, model);
  await waitFor(() => expect(learner.write).toHaveBeenCalled());
  expect(screen.getByRole('radio', { name: '10 min about 2 cards' })).toBeDefined();
  await waitFor(() => expect(startButton().disabled).toBe(false));
});

test('Quick training offers translate cards and shows no notice while model features wait', async () => {
  const user = userEvent.setup();
  openTraining(fakeLearner({ status: 'fresh', data: data({ L06: waitLesson }) }), waiting());
  const practise = screen.getByRole<HTMLButtonElement>('button', { name: 'Practise Lesson 6' });
  await waitFor(() => expect(practise.disabled).toBe(false));
  await user.click(practise);
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  await user.click(screen.getByRole('button', { name: 'Describe' }));
  await screen.findByText(/^Describe is back at/);
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(screen.getByRole('radio', { name: '10 min about 2 cards' })).toBeDefined();
  expect(screen.queryByText(notice)).toBeNull();
});

test('The latest lesson Practise adds translate cards while model features wait', async () => {
  const user = userEvent.setup();
  openTraining(fakeLearner({ status: 'fresh', data: data({ L06: waitLesson }) }), waiting());
  const practise = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Practise Lesson 6' });
  await waitFor(() => expect(practise().disabled).toBe(false));
  await user.click(practise());
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  await user.click(screen.getByRole('button', { name: 'Describe' }));
  await screen.findByText(/^Describe is back at/);
  await user.click(screen.getByRole('button', { name: 'End' }));
  await user.click(practise());
  expect(screen.getByText('1 of 2')).toBeDefined();
});

test('Training shows no translations notice when the only translate exercise is removed', async () => {
  const only: LessonDoc = { ...translateOnly, exercises: [exercise(1)] };
  const marked: LearnerData = {
    ...data({ L05: only }),
    removed: { L05: { schemaVersion: 1, updatedAt: null, items: {}, exercises: { e1: 5 } } },
  };
  const learner = fakeLearner({ status: 'fresh', data: marked });
  openTraining(learner);
  await waitFor(() => expect(learner.write).toHaveBeenCalled());
  expect(screen.queryByText(notice)).toBeNull();
});

test('Training shows the translations notice under the stats while model features are off', () => {
  openTraining(fakeLearner({ status: 'fresh', data: data({ L03: lesson }) }));
  const stats = screen.getByText('0 tricky').closest('p') as HTMLElement;
  expect(screen.getByText(notice).compareDocumentPosition(stats) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
});

test('Training shows no translations notice while model features are on', () => {
  openTraining(fakeLearner({ status: 'fresh', data: data({ L03: lesson }) }), model);
  expect(screen.queryByText(notice)).toBeNull();
});

test('Training shows no translations notice when no lesson holds a translate exercise', () => {
  openTraining(fakeLearner({ status: 'fresh', data: data({ L04: vocabOnly }) }));
  expect(screen.queryByText(notice)).toBeNull();
});

test('Quick training is absent from the empty state', () => {
  openTraining(fakeLearner({ status: 'fresh', data: data({}) }));
  expect(screen.queryByRole('heading', { level: 2, name: 'Quick training' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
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

test('opens the lesson from the latest lesson card', async () => {
  const user = userEvent.setup();
  openTraining(fakeLearner({ status: 'fresh', data: data({ L02: older, L03: lesson }) }));
  await user.click(screen.getByRole('link', { name: /Lesson 3/ }));
  expect(location.hash).toBe('#/lesson/L03');
});

test('starts the whole latest lesson from its Practise button', async () => {
  const user = userEvent.setup();
  const learner = fakeLearner({ status: 'fresh', data: data({ L02: older, L03: lesson }) });
  openTraining(learner);
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Practise Lesson 3' });
  await waitFor(() => expect(button.disabled).toBe(false));
  expect(button.closest('a')).toBeNull();
  await user.click(button);
  expect(screen.getByText('1 of 17')).toBeDefined();
  expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
});

test('the latest lesson Practise leaves out a removed task and its counts keep it', async () => {
  const user = userEvent.setup();
  const marked: LearnerData = {
    ...data({ L02: older, L03: lesson }),
    removed: { L03: { schemaVersion: 1, updatedAt: null, items: { c1: 5 } } },
  };
  openTraining(fakeLearner({ status: 'fresh', data: marked }));
  const counts = within(screen.getByRole('link', { name: /Lesson 3/ }))
    .getAllByRole('listitem')
    .map((entry) => entry.textContent);
  expect(counts).toEqual(['5 Corrections', '12 Vocabulary', '1 Grammar', '6 Exercises']);
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Practise Lesson 3' });
  await waitFor(() => expect(button.disabled).toBe(false));
  await user.click(button);
  expect(screen.getByText('1 of 16')).toBeDefined();
});

test.skip('a latest lesson session counts as a lesson session', async () => {
  const user = userEvent.setup();
  const learner = fakeLearner({ status: 'fresh', data: data({ L04: vocabOnly }) });
  openTraining(learner);
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Practise Lesson 4' });
  await waitFor(() => expect(button.disabled).toBe(false));
  await user.click(button);
  await answerShownCard(user);
  expect(sessionModes(learner)).toEqual(['lesson']);
});

test('shows the stats line with due and new apart', () => {
  const now = Date.parse('2026-11-16T10:00:00Z');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  const states = { c1: reviewState(1, now - DAY), v1: reviewState(10, now + 5 * DAY) };
  openTraining(
    fakeLearner({
      status: 'fresh',
      data: {
        lessons: { L03: lesson },
        progress: { L03: { schemaVersion: 1, updatedAt: null, items: states, exercises: {} } },
        words: {},
        removed: {},
        stats: {},
      },
    }),
  );
  const line = screen.getByText('1 due').parentElement as HTMLElement;
  expect(line.textContent).toBe('1 due·15 new·1 of 17 mastered·6 exercises·0 own words·0 tricky');
});
