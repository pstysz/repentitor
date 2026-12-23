import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import type { EntryState } from '@repentitor/core/srs/state';
import { DAY } from '@repentitor/core/srs/time';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { StatsMonth } from '@repentitor/core/store/stats';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort } from '../learner/port.ts';
import type { ModelPort } from '../model/ModelCalls.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { hidden } from '../training/session.css.ts';
import * as chartStyles from './progress/charts.css.ts';

const NOW = Date.UTC(2026, 10, 18, 11);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

const answers = (...outcomes: RatedOutcome[]): EntryState['recent'] => outcomes.map((o, i) => ({ t: NOW - (i + 1) * DAY, o }));

const reviewState = (interval: number, dueAt: number, patch: Partial<EntryState> = {}): EntryState => ({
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
  ...patch,
});

const vocab = (n: number, tags: string[] = []): LessonDoc['items'][number] => ({
  id: `v${n}`,
  kind: 'vocab',
  native: `Native ${n}`,
  en: `word ${n}`,
  accept: [`word ${n}`],
  alt: [],
  context: `I use word ${n}.`,
  note: '',
  tags,
  source: 'tutor',
});

const translate: LessonDoc['exercises'][number] = {
  id: 't1',
  type: 'translate',
  prompt: 'Translate the sentence.',
  explain: '',
  native: 'Zdanie',
  answer: 'A sentence',
  accept: ['A sentence'],
};

const lessonOf = (count: number, tagged: number): LessonDoc => ({
  schemaVersion: 1,
  id: 'L03',
  kind: 'lesson',
  number: 3,
  title: 'Lesson 3',
  topic: 'Future plans',
  date: '2026-01-12',
  dateApprox: false,
  order: 3,
  items: Array.from({ length: count }, (_, i) => vocab(i + 1, i < tagged ? ['phrasal verbs'] : [])),
  grammar: [],
  exercises: [translate],
  updatedAt: 1,
});

const month = (days: NonNullable<StatsMonth['days']>): StatsMonth => ({ schemaVersion: 1, days });

const stats: LearnerData['stats'] = {
  '2026-10': month({ '28': { n: 4, ok: 2, approx: true, buckets: [1, 0, 0, 0, 0, 0, 0] } }),
  '2026-11': month({
    '01': { n: 10, ok: 6, approx: true },
    '02': { n: 8, ok: 4, ms: 600_000, cat: { vocab: { n: 8, ok: 4 } }, buckets: [2, 1, 0, 0, 0, 0, 0] },
    '16': { n: 6, ok: 6, ms: 60_000, cat: { vocab: { n: 6, ok: 6 } }, buckets: [1, 1, 1, 1, 0, 0, 0] },
    '17': { n: 10, ok: 5, ms: 120_000, cat: { gram: { n: 10, ok: 5 } } },
    '18': { n: 4, ok: 3, ms: 120_000, cat: { vocab: { n: 4, ok: 3 } } },
  }),
};

const weakStates: Record<string, EntryState> = {
  v1: reviewState(1, NOW + DAY, { recent: answers('correct', 'correct', 'correct') }),
  v2: reviewState(1, NOW + DAY, { recent: answers('correct', 'alt', 'wrong') }),
  v3: reviewState(1, NOW + DAY, { recent: answers('correct', 'wrong', 'typo') }),
  v4: reviewState(1, NOW + DAY, { recent: answers('correct', 'hint', 'wrong') }),
};

const fullStates: Record<string, EntryState> = {
  ...weakStates,
  v5: reviewState(1, NOW - DAY),
  v6: reviewState(1, Date.UTC(2026, 10, 23, 11)),
  v7: reviewState(10, Date.UTC(2026, 10, 23, 11), { hard: { state: 'hard', at: NOW, auto: true } }),
};

const dataOf = (input: {
  count?: number;
  tagged?: number;
  states?: Record<string, EntryState>;
  stats?: LearnerData['stats'];
  removed?: string[];
}): LearnerData => ({
  lessons: { L03: lessonOf(input.count ?? 16, input.tagged ?? 0) },
  progress: { L03: { schemaVersion: 1, updatedAt: null, items: input.states ?? {}, exercises: {} } },
  words: {},
  removed:
    input.removed === undefined
      ? {}
      : { L03: { schemaVersion: 1, updatedAt: null, items: Object.fromEntries(input.removed.map((id) => [id, NOW])) } },
  stats: input.stats ?? {},
});

function openProgress(data: LearnerData, model?: ModelPort): LearnerPort {
  history.replaceState(null, '', '#/progress');
  const learner = fakeLearner({ status: 'fresh', data });
  render(<App learner={learner} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} model={model} />);
  return learner;
}

const sessionModes = (port: LearnerPort): string[] =>
  vi
    .mocked(port.write)
    .mock.calls.flatMap(([ops]) => ops.flatMap((op) => op.fields))
    .flatMap(({ path }) => (path[2] === 'telemetry' && path[3] === 'sessions' ? [String(path[4])] : []));

const kpi = (label: string): HTMLElement => screen.getByText(label, { selector: 'dt' }).parentElement as HTMLElement;

const kpiText = (label: string): string[] => [...kpi(label).querySelectorAll('dt, dd')].map((node) => node.textContent ?? '');

const section = (heading: string): HTMLElement => screen.getByRole('heading', { level: 2, name: heading }).closest('section') as HTMLElement;

const hiddenTexts = (heading: string): string[] => [...section(heading).querySelectorAll(`ul.${hidden} li`)].map((row) => row.textContent ?? '');

describe('Progress KPIs: streak, today, 7-day accuracy, minutes this week, mastered, hard entries', () => {
  test('shows the six KPIs with their units and the Tricky link', () => {
    openProgress(dataOf({ states: fullStates, stats }));
    expect(screen.getByRole('heading', { level: 1, name: 'Progress' })).toBeDefined();
    expect(kpiText('Today')).toEqual(['Today', '4', 'answers']);
    expect(kpiText('Accuracy, 7 days')).toEqual(['Accuracy, 7 days', '70%', 'correct']);
    expect(kpiText('This week')).toEqual(['This week', '5', 'min']);
    expect(kpiText('Mastered')).toEqual(['Mastered', '1', 'of 16 cards']);
    expect(kpiText('Tricky')).toEqual(['Tricky', '1', 'View']);
    expect(within(kpi('Tricky')).getByRole('link', { name: 'View' }).getAttribute('href')).toBe('#/library/tricky');
    expect(kpiText('Streak')).toEqual(['Streak', '3', 'days']);
  });

  test('shows a dash for the accuracy without answers in 7 days', () => {
    openProgress(dataOf({ stats: { '2026-11': month({ '02': { n: 8, ok: 4 } }) } }));
    expect(kpiText('Accuracy, 7 days')).toEqual(['Accuracy, 7 days', '—', 'correct']);
  });

  test('a removed entry counts in neither Mastered nor Tricky', () => {
    openProgress(dataOf({ states: fullStates, stats, removed: ['v7'] }));
    expect(kpiText('Mastered')).toEqual(['Mastered', '0', 'of 15 cards']);
    expect(kpiText('Tricky')).toEqual(['Tricky', '0', 'View']);
  });

  test('shows zero figures without stats months and states', () => {
    openProgress(dataOf({ count: 1 }));
    expect(kpiText('Today')).toEqual(['Today', '0', 'answers']);
    expect(kpiText('Accuracy, 7 days')).toEqual(['Accuracy, 7 days', '—', 'correct']);
    expect(kpiText('This week')).toEqual(['This week', '0', 'min']);
    expect(kpiText('Mastered')).toEqual(['Mastered', '0', 'of 1 card']);
    expect(kpiText('Streak')).toEqual(['Streak', '0', 'days']);
    expect(hiddenTexts('Retention')).toEqual(['Wed, Nov 18, 1 under 7 days, 0 at 7 to 35 days, 0 at 35 days or more']);
  });

  test('shows the loading state while the data loads', () => {
    history.replaceState(null, '', '#/progress');
    render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
    expect(screen.getByText('Loading…')).toBeDefined();
    cleanup();
    history.replaceState(null, '', '#/progress');
    const cached = fakeLearner({ status: 'cached', data: { lessons: {}, progress: {}, words: {}, removed: {}, stats: {} } });
    render(<App learner={cached} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
    expect(screen.getByText('Loading…')).toBeDefined();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
  });
});

describe('Progress charts: activity calendar of 18 weeks, weekly accuracy, 7-day forecast with the count not yet practised, minutes per week', () => {
  test('shows the sub-headings and captions in order', () => {
    openProgress(dataOf({ states: fullStates, stats }));
    const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(headings).toEqual(['Activity', 'Weekly accuracy', 'Due in the next 7 days', 'Minutes per week', 'Retention', 'Weakest lessons and tags']);
    expect(within(section('Activity')).getByText('Answers per day over 18 weeks.')).toBeDefined();
    expect(
      within(section('Weekly accuracy')).getByText('Correct answers per week. A point shows when a week has at least 5 answers of that kind.'),
    ).toBeDefined();
    expect(
      within(section('Due in the next 7 days')).getByText('Today includes overdue cards. Not counted: 9 cards you have not practised yet.'),
    ).toBeDefined();
    expect(within(section('Minutes per week')).getByText('The hatched bar is this week so far.')).toBeDefined();
  });

  test('the forecast caption counts one card and ends without fresh cards', () => {
    openProgress(dataOf({ count: 1 }));
    expect(screen.getByText('Today includes overdue cards. Not counted: 1 card you have not practised yet.')).toBeDefined();
    cleanup();
    openProgress(dataOf({ count: 1, states: { v1: reviewState(1, NOW + DAY) } }));
    expect(screen.getByText('Today includes overdue cards.')).toBeDefined();
  });

  test('labels the axes of the calendar and the week charts', () => {
    openProgress(dataOf({ states: fullStates, stats }));
    const activity = section('Activity');
    for (const label of ['Aug', 'Sep', 'Oct', 'Nov', 'Mon', 'Wed', 'Fri', 'Less', 'More']) {
      expect(within(activity).getByText(label)).toBeDefined();
    }
    expect(within(activity).queryByText('Jul')).toBeNull();
    for (const label of ['Aug 31', 'Sep 28', 'Oct 26', 'Nov 16']) {
      expect(within(section('Weekly accuracy')).getByText(label)).toBeDefined();
      expect(within(section('Minutes per week')).getByText(label)).toBeDefined();
    }
    expect(within(section('Minutes per week')).getByText('10 min')).toBeDefined();
    expect(within(section('Weekly accuracy')).getByText('Items')).toBeDefined();
    expect(within(section('Weekly accuracy')).getByText('Grammar')).toBeDefined();
    const forecast = section('Due in the next 7 days');
    for (const label of ['Today', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue']) {
      expect(within(forecast).getByText(label)).toBeDefined();
    }
  });
});

describe('Approximate days note and chart tooltips', () => {
  test('shows the approximate days note', () => {
    openProgress(dataOf({ states: fullStates, stats }));
    expect(screen.getByText('Days before Nov 2 come from your earlier answers and are approximate.')).toBeDefined();
  });

  test('shows no note without an approximate day', () => {
    openProgress(dataOf({ stats: { '2026-11': month({ '02': { n: 8, ok: 4 } }) } }));
    expect(screen.getByText('Answers per day over 18 weeks.')).toBeDefined();
    expect(screen.queryByText(/are approximate/)).toBeNull();
  });

  test('a click on a forecast bar shows its date and due count', async () => {
    openProgress(dataOf({ states: fullStates, stats }));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime, skipHover: true });
    const bar = section('Due in the next 7 days').querySelector('[data-tip-date="Mon, Nov 23"]') as Element;
    await user.click(bar);
    const tip = section('Due in the next 7 days').querySelector(`.${chartStyles.tip}`) as HTMLElement;
    expect(within(tip).getByText('Mon, Nov 23')).toBeDefined();
    expect(within(tip).getByText('2 due')).toBeDefined();
  });

  test('lists the tooltip texts of the calendar, the forecast, the weekly accuracy and the minutes', () => {
    openProgress(dataOf({ states: fullStates, stats }));
    const activity = hiddenTexts('Activity');
    expect(activity).toContain('Tue, Nov 17, 10 answers, 50% correct');
    expect(activity).toContain('Sun, Nov 1, 10 answers, 60% correct, approximate');
    expect(activity).toContain('Sat, Oct 31, No answers');
    expect(activity).toContain('Tue, Nov 3, No answers');
    expect(activity).toContain('Wed, Nov 18, 4 answers, 75% correct');
    expect(activity.some((text) => text.includes('Nov 19'))).toBe(false);
    expect(hiddenTexts('Due in the next 7 days')).toEqual([
      'Wed, Nov 18, 1 due',
      'Thu, Nov 19, 4 due',
      'Fri, Nov 20, 0 due',
      'Sat, Nov 21, 0 due',
      'Sun, Nov 22, 0 due',
      'Mon, Nov 23, 2 due',
      'Tue, Nov 24, 0 due',
    ]);
    const accuracy = hiddenTexts('Weekly accuracy');
    expect(accuracy).toHaveLength(12);
    expect(accuracy).toContain('Week of Nov 16, Items 90%, Grammar 50%');
    expect(accuracy).toContain('Week of Nov 2, Items 50%, Grammar: under 5 answers');
    expect(accuracy).toContain('Week of Nov 9, Items: under 5 answers, Grammar: under 5 answers');
    const minutes = hiddenTexts('Minutes per week');
    expect(minutes).toHaveLength(12);
    expect(minutes).toContain('Week of Nov 16, 5 min');
    expect(minutes).toContain('Week of Nov 2, 10 min');
  });
});

describe('Retention chart from the box snapshots', () => {
  test('shows the key, the last label Today, the caption and the snapshot tooltips', () => {
    openProgress(dataOf({ states: fullStates, stats }));
    const retention = section('Retention');
    for (const key of ['Under 7 days', '7 to 35 days', '35 days or more']) {
      expect(within(retention).getByText(key)).toBeDefined();
    }
    const labels = [...retention.querySelectorAll('svg text')].map((text) => text.textContent);
    expect(labels).toEqual(['Oct 28', 'Nov 2', 'Nov 16', 'Today']);
    expect(
      within(retention).getByText('Cards by interval on the last 30 days you practised, and today. 7 days or more counts as mastered.'),
    ).toBeDefined();
    expect(hiddenTexts('Retention')).toEqual([
      'Wed, Oct 28, 1 under 7 days, 0 at 7 to 35 days, 0 at 35 days or more',
      'Mon, Nov 2, 3 under 7 days, 0 at 7 to 35 days, 0 at 35 days or more',
      'Mon, Nov 16, 3 under 7 days, 1 at 7 to 35 days, 0 at 35 days or more',
      'Wed, Nov 18, 15 under 7 days, 1 at 7 to 35 days, 0 at 35 days or more',
    ]);
  });
});

describe('Weakest lessons and tags with practise', () => {
  const rows = (): HTMLElement[] => within(section('Weakest lessons and tags')).getAllByRole('listitem');

  test('shows the meta line and a lesson row with the roundel, the topic and the share correct', () => {
    openProgress(dataOf({ states: weakStates }));
    const weakest = section('Weakest lessons and tags');
    expect(
      within(weakest).getByText('Correct answers among the last 8 answers of each card. A lesson or tag shows from 6 answers, up to 6 of each.'),
    ).toBeDefined();
    const [row] = rows();
    expect(within(row as HTMLElement).getByText('L3')).toBeDefined();
    expect(within(row as HTMLElement).getByText('Future plans', { ignore: `.${hidden}` })).toBeDefined();
    expect((row as HTMLElement).querySelector('strong')?.textContent).toBe('58%');
    expect(within(row as HTMLElement).getByText(/correct$/).textContent).toBe('58% correct');
    expect(within(weakest).queryByText('Tags')).toBeNull();
  });

  test('shows the Tags label over the tag rows', () => {
    openProgress(dataOf({ states: weakStates, tagged: 4 }));
    expect(within(section('Weakest lessons and tags')).getByText('Tags')).toBeDefined();
    expect(rows()).toHaveLength(2);
    expect(within(rows()[1] as HTMLElement).getByText('phrasal verbs', { ignore: `.${hidden}` })).toBeDefined();
  });

  test('a lesson row marks its topic and the hidden suffix as native, a tag row marks neither', () => {
    openProgress(dataOf({ states: weakStates, tagged: 4 }));
    const [lessonRow, tagRow] = rows() as [HTMLElement, HTMLElement];
    const topic = within(lessonRow).getByText('Future plans', { ignore: `.${hidden}` });
    expect(topic.getAttribute('lang')).toBe('pl');
    expect(topic.getAttribute('dir')).toBe('auto');
    expect(lessonRow.querySelector(`button .${hidden}`)?.getAttribute('lang')).toBe('pl');
    expect(lessonRow.querySelector(`button .${hidden}`)?.getAttribute('dir')).toBe('auto');
    expect(
      within(tagRow)
        .getByText('phrasal verbs', { ignore: `.${hidden}` })
        .hasAttribute('lang'),
    ).toBe(false);
    expect(tagRow.querySelector(`button .${hidden}`)?.hasAttribute('lang')).toBe(false);
  });

  test('an own word gets no weakest lesson row', () => {
    openProgress({
      ...dataOf({ states: weakStates }),
      words: {
        '2026-11': {
          schemaVersion: 1,
          updatedAt: null,
          words: { w1: { native: 'Słowo', en: 'word', example: '', note: '', accept: [], at: NOW } },
          items: { w1: reviewState(1, NOW + DAY, { recent: answers('wrong', 'wrong', 'wrong', 'wrong', 'wrong', 'wrong') }) },
        },
      },
    });
    expect(rows()).toHaveLength(1);
    const [row] = rows();
    expect(within(row as HTMLElement).getByText('Future plans', { ignore: `.${hidden}` })).toBeDefined();
    expect((row as HTMLElement).querySelector('strong')?.textContent).toBe('58%');
  });

  test('each Practise button names its lesson or tag', () => {
    openProgress(dataOf({ states: weakStates, tagged: 4 }));
    const weakest = section('Weakest lessons and tags');
    expect(within(weakest).getByRole('button', { name: 'Practise Future plans' })).toBeDefined();
    expect(within(weakest).getByRole('button', { name: 'Practise phrasal verbs' })).toBeDefined();
  });

  test.skip('Practise starts a weak session of 15 cards without the translate exercise', async () => {
    const learner = openProgress(dataOf({ states: weakStates }));
    const practise = within(rows()[0] as HTMLElement).getByRole<HTMLButtonElement>('button', { name: 'Practise Future plans' });
    await waitFor(() => expect(practise.disabled).toBe(false));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(practise);
    expect(screen.getByText('1 of 15')).toBeDefined();
    expect(screen.queryByText('Zdanie')).toBeNull();
    const shown = screen.getByText(/^Native \d+$/).textContent?.replace('Native', 'word');
    await user.type(screen.getByRole('textbox', { name: 'Your answer' }), `${shown}{Enter}`);
    await user.click(screen.getByRole('button', { name: 'End' }));
    expect(sessionModes(learner)).toEqual(['weak']);
  });

  test('Practise starts a weak session with the translate exercise while model features are on', async () => {
    openProgress(dataOf({ count: 4, states: weakStates }), { callable: vi.fn() });
    const practise = within(rows()[0] as HTMLElement).getByRole<HTMLButtonElement>('button', { name: 'Practise Future plans' });
    await waitFor(() => expect(practise.disabled).toBe(false));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(practise);
    expect(screen.getByText('1 of 5')).toBeDefined();
  });

  test('Practise of a tag starts a session of its cards', async () => {
    openProgress(dataOf({ states: weakStates, tagged: 4 }));
    const practise = within(rows()[1] as HTMLElement).getByRole<HTMLButtonElement>('button', { name: 'Practise phrasal verbs' });
    await waitFor(() => expect(practise.disabled).toBe(false));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(practise);
    expect(screen.getByText('1 of 4')).toBeDefined();
  });
});
