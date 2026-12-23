import type { EntryState } from '@repentitor/core/srs/state';
import { DAY } from '@repentitor/core/srs/time';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { progressPath } from '@repentitor/core/store/paths';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  test.skip('More on a reviewed session card offers Mark as tricky and writes the hard flag at its field path', async () => {
    const { port, user } = await answerDueCard(reviewed(null));
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mark as tricky' }));
    expect(hardWrites(port)).toEqual([{ state: 'hard', at: NOW, auto: false }]);
    await user.click(screen.getByRole('button', { name: 'More' }));
    expect(await screen.findByRole('menuitem', { name: 'Not tricky' })).toBeDefined();
  });

  test.skip('More on a hard session card reads Not tricky and writes off', async () => {
    const { port, user } = await answerDueCard(reviewed({ state: 'hard', at: NOW - 5 * DAY, auto: false }));
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Not tricky' }));
    expect(hardWrites(port)).toEqual([{ state: 'off', at: NOW, auto: false }]);
    await user.click(screen.getByRole('button', { name: 'More' }));
    expect(await screen.findByRole('menuitem', { name: 'Mark as tricky' })).toBeDefined();
  });

  test('More on an entry with no review holds only Report an error', async () => {
    const fresh = { ...reviewed(null), lastReviewAt: null };
    render(
      <LanguageProvider>
        <MoreMenu state={fresh} reportable onHard={vi.fn()} onReport={vi.fn()} />
      </LanguageProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More' }));
    await screen.findByRole('menuitem', { name: 'Report an error' });
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Report an error']);
  });

  test('More is absent for an entry with no review when the card cannot be reported', () => {
    const fresh = { ...reviewed(null), lastReviewAt: null };
    render(
      <LanguageProvider>
        <MoreMenu state={fresh} reportable={false} onHard={vi.fn()} onReport={vi.fn()} />
        <MoreMenu state={undefined} reportable={false} onHard={vi.fn()} onReport={vi.fn()} />
      </LanguageProvider>,
    );
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });

  test('More on a reviewed entry holds Report an error first and Mark as tricky', async () => {
    const onReport = vi.fn();
    render(
      <LanguageProvider>
        <MoreMenu state={reviewed(null)} reportable onHard={vi.fn()} onReport={onReport} />
      </LanguageProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More' }));
    await screen.findByRole('menuitem', { name: 'Report an error' });
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Report an error', 'Mark as tricky']);
    await user.click(screen.getByRole('menuitem', { name: 'Report an error' }));
    expect(onReport).toHaveBeenCalledOnce();
  });

  test('More holds Remove this task alone when nothing else shows and a tap calls onRemove', async () => {
    const onRemove = vi.fn();
    const fresh = { ...reviewed(null), lastReviewAt: null };
    render(
      <LanguageProvider>
        <MoreMenu state={fresh} reportable={false} onHard={vi.fn()} onReport={vi.fn()} onRemove={onRemove} />
      </LanguageProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove this task' }));
    expect(onRemove).toHaveBeenCalledOnce();
  });

  test('More holds no Remove this task without onRemove', async () => {
    render(
      <LanguageProvider>
        <MoreMenu state={reviewed(null)} reportable onHard={vi.fn()} onReport={vi.fn()} />
      </LanguageProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More' }));
    await screen.findByRole('menuitem', { name: 'Report an error' });
    expect(screen.queryByRole('menuitem', { name: 'Remove this task' })).toBeNull();
  });

  test('More on a reviewed entry holds Remove this task last', async () => {
    render(
      <LanguageProvider>
        <MoreMenu state={reviewed(null)} reportable onHard={vi.fn()} onReport={vi.fn()} onRemove={vi.fn()} />
      </LanguageProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More' }));
    await screen.findByRole('menuitem', { name: 'Report an error' });
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Report an error', 'Mark as tricky', 'Remove this task']);
  });

  test.skip('Report an error in More opens the report form with the snapshot note', async () => {
    const { user } = await answerDueCard(reviewed(null));
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Report an error' }));
    const dialog = await screen.findByRole('dialog', { name: 'Report an error' });
    expect(within(dialog).getByText('A snapshot of this card and your answer is attached.')).toBeDefined();
  });

  describe('expanded task rows of a lesson', () => {
    const correction: LessonDoc['items'][number] = {
      id: 'c1',
      kind: 'correction',
      native: 'Ona tu pracuje.',
      full: 'She WORKS here.',
      answer: 'WORKS',
      accept: ['WORKS'],
      alt: [],
      note: '',
      tags: [],
      source: 'tutor',
      cloze: 'She ___ here.',
      context: 'She WORKS here.',
    };
    const fresh: LessonDoc['items'][number] = { ...correction, id: 'c2', full: 'They PLAY tennis.', native: 'Oni grają w tenisa.', answer: 'PLAY' };
    const translate: LessonDoc['exercises'][number] = {
      id: 'e1',
      type: 'translate',
      prompt: 'Translate the sentence.',
      explain: 'Use the present simple.',
      native: 'Pracuję w domu.',
      answer: 'I work from home.',
      accept: ['I work from home.'],
    };
    const rowsLesson: LessonDoc = { ...lesson, items: [correction, fresh, getUp], exercises: [translate] };

    const rowsData = (removed: LearnerData['removed'] = {}): LearnerData => ({
      lessons: { L03: rowsLesson },
      progress: {
        L03: {
          schemaVersion: 1,
          updatedAt: null,
          items: {
            c1: reviewed(null),
            c2: { ...reviewed(null), lastReviewAt: null },
            v1: reviewed({ state: 'hard', at: NOW - 5 * DAY, auto: false }),
          },
          exercises: { e1: reviewed(null) },
        },
      },
      words: {},
      removed,
      stats: {},
    });

    const writesAt = (port: LearnerPort, path: string): unknown[] =>
      vi
        .mocked(port.write)
        .mock.calls.flatMap(([ops]) => ops.filter((op) => op.path === progressPath('learner-1', 'L03')).flatMap((op) => op.fields))
        .flatMap((field) => (field.path.join('.') === path && field.value.kind === 'value' ? [field.value.value] : []));

    async function openLesson(data: LearnerData): Promise<{ port: LearnerPort; user: UserEvent }> {
      history.replaceState(null, '', '#/lesson/L03');
      const port = fakeLearner({ status: 'fresh', data });
      render(<App learner={port} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
      await screen.findByRole('tab', { name: /Corrections/ });
      return { port, user: userEvent.setup() };
    }

    test('a correction row with a review shows Mark as tricky before Remove this task and writes the hard flag', async () => {
      const { port, user } = await openLesson(rowsData());
      await user.click(screen.getByRole('button', { name: /She WORKS here/ }));
      const mark = screen.getByRole('button', { name: 'Mark as tricky' });
      const remove = screen.getByRole('button', { name: 'Remove this task' });
      expect(mark.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      await user.click(mark);
      expect(writesAt(port, 'items.c1.hard')).toEqual([{ state: 'hard', at: NOW, auto: false }]);
      expect(screen.getByRole('button', { name: 'Not tricky' })).toBeDefined();
    });

    test('the toggle of a cached row is disabled while the trainer is not ready', async () => {
      history.replaceState(null, '', '#/lesson/L03');
      render(
        <App
          learner={fakeLearner({ status: 'fresh', data: rowsData() })}
          auth={signedIn}
          profile={fakeProfile({ status: 'present', data: presentData })}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: /She WORKS here/ }));
      const mark = screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as tricky' });
      expect(mark.disabled).toBe(true);
      await waitFor(() => expect(mark.disabled).toBe(false));
    });

    test('a vocabulary row of a hard entry reads Not tricky and writes off', async () => {
      const { port, user } = await openLesson(rowsData());
      await user.click(screen.getByRole('tab', { name: /Vocabulary/ }));
      await user.click(screen.getByRole('button', { name: /get up/ }));
      await user.click(screen.getByRole('button', { name: 'Not tricky' }));
      expect(writesAt(port, 'items.v1.hard')).toEqual([{ state: 'off', at: NOW, auto: false }]);
      expect(screen.getByRole('button', { name: 'Mark as tricky' })).toBeDefined();
    });

    test('an exercise row with a review writes the hard flag at the exercise path', async () => {
      const { port, user } = await openLesson(rowsData());
      await user.click(screen.getByRole('tab', { name: /Exercises/ }));
      await user.click(screen.getByRole('button', { name: /Pracuję w domu/ }));
      await user.click(screen.getByRole('button', { name: 'Mark as tricky' }));
      expect(writesAt(port, 'exercises.e1.hard')).toEqual([{ state: 'hard', at: NOW, auto: false }]);
    });

    test('a row with no review shows no toggle', async () => {
      const { user } = await openLesson(rowsData());
      await user.click(screen.getByRole('button', { name: /They PLAY tennis/ }));
      expect(screen.getByRole('button', { name: 'Remove this task' })).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Mark as tricky' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Not tricky' })).toBeNull();
    });

    test('a removed row shows no toggle', async () => {
      const { user } = await openLesson(rowsData({ L03: { schemaVersion: 1, updatedAt: null, items: { c1: NOW - DAY } } }));
      await user.click(screen.getByRole('button', { name: /She WORKS here/ }));
      expect(screen.getByRole('button', { name: 'Restore' })).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Mark as tricky' })).toBeNull();
    });
  });
});
