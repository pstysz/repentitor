import type { EntryState } from '@repentitor/core/srs/state';
import { DAY } from '@repentitor/core/srs/time';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { progressPath } from '@repentitor/core/store/paths';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import type { LearnerData, LearnerPort } from '../learner/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { MoreMenu } from './VerdictBand.tsx';

const NOW = Date.parse('2026-12-04T12:00:00+01:00');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

const reviewed = (hard: EntryState['hard']): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability: 2,
  stabilityFast: 2,
  difficulty: 5,
  scheduledDays: 2,
  learningStep: 0,
  reps: 3,
  lapses: 0,
  lastReviewAt: NOW - 3 * DAY,
  dueAt: NOW - DAY,
  v: 1,
  recent: [],
  hard,
});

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

const dataOf = (state: EntryState): LearnerData => ({
  lessons: { L03: lesson },
  progress: { L03: { schemaVersion: 1, updatedAt: null, items: { v1: state }, exercises: {} } },
  words: {},
  removed: {},
  stats: {},
});

const hardWrites = (port: LearnerPort): unknown[] =>
  vi
    .mocked(port.write)
    .mock.calls.flatMap(([ops]) => ops.filter((op) => op.path === progressPath('learner-1', 'L03')).flatMap((op) => op.fields))
    .flatMap(({ path, value }) => (path.join('.') === 'items.v1.hard' && value.kind === 'value' ? [value.value] : []));

async function answerDueCard(state: EntryState): Promise<{ port: LearnerPort; user: UserEvent }> {
  history.replaceState(null, '', '#/review');
  const port = fakeLearner({ status: 'fresh', data: dataOf(state) });
  render(<App learner={port} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
  const start = screen.getByRole<HTMLButtonElement>('button', { name: 'Start' });
  await waitFor(() => expect(start.disabled).toBe(false));
  const user = userEvent.setup();
  await user.click(start);
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'get up{Enter}');
  return { port, user };
}

describe('Hard entry toggle on session cards, lesson corrections, vocabulary details and exercises', () => {
  test('More on a reviewed session card offers Mark as tricky and writes the hard flag at its field path', async () => {
    const { port, user } = await answerDueCard(reviewed(null));
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mark as tricky' }));
    expect(hardWrites(port)).toEqual([{ state: 'hard', at: NOW, auto: false }]);
    await user.click(screen.getByRole('button', { name: 'More' }));
    expect(await screen.findByRole('menuitem', { name: 'Not tricky' })).toBeDefined();
  });

  test('More on a hard session card reads Not tricky and writes off', async () => {
    const { port, user } = await answerDueCard(reviewed({ state: 'hard', at: NOW - 5 * DAY, auto: false }));
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Not tricky' }));
    expect(hardWrites(port)).toEqual([{ state: 'off', at: NOW, auto: false }]);
    await user.click(screen.getByRole('button', { name: 'More' }));
    expect(await screen.findByRole('menuitem', { name: 'Mark as tricky' })).toBeDefined();
  });

  test('More is absent for an entry with no review', () => {
    const fresh = { ...reviewed(null), lastReviewAt: null };
    render(
      <LanguageProvider>
        <MoreMenu state={fresh} onHard={vi.fn()} />
        <MoreMenu state={undefined} onHard={vi.fn()} />
      </LanguageProvider>,
    );
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });
});
