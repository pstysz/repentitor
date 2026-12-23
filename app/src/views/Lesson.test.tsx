import type { LessonDoc } from '@repentitor/core/store/lesson';
import { removedPath, reportPath } from '@repentitor/core/store/paths';
import type { Progress } from '@repentitor/core/store/progress';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FunctionsError } from 'firebase/functions';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort, LearnerState } from '../learner/port.ts';
import type { ModelPort } from '../model/ModelCalls.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

const lesson: LessonDoc = {
  schemaVersion: 1,
  id: 'L01',
  kind: 'lesson',
  number: 1,
  title: 'Lesson 1 daily routine',
  topic: 'Present simple',
  date: '2026-01-12',
  dateApprox: true,
  order: 1,
  items: [
    {
      id: 'c01',
      kind: 'correction',
      native: 'Ona pracuje w biurze.',
      full: 'She WORKS in an office.',
      answer: 'WORKS',
      accept: ['WORKS'],
      alt: [],
      note: 'Third person adds -s.',
      tags: [],
      source: 'tutor',
      wrong: 'She work in an office.',
    },
    {
      id: 'c02',
      kind: 'correction',
      native: 'Idę do domu.',
      full: 'I GO home.',
      answer: 'GO',
      accept: ['GO'],
      alt: [],
      note: '',
      tags: [],
      source: 'homework',
      cloze: 'I ___ home.',
      context: 'I GO home at five.',
    },
    {
      id: 'c03',
      kind: 'correction',
      native: 'Oni grają w tenisa.',
      full: 'They PLAY tennis.',
      answer: 'PLAY',
      accept: ['PLAY'],
      alt: [],
      note: '',
      tags: [],
      source: 'tutor',
      cloze: 'They ___ tennis.',
      context: 'They PLAY tennis.',
    },
    {
      id: 'v01',
      kind: 'vocab',
      native: 'obudzić się',
      en: 'wake up',
      accept: ['wake up'],
      alt: [],
      context: 'I wake up at six.',
      note: '',
      tags: [],
      source: 'claude',
    },
  ],
  grammar: [],
  exercises: [
    {
      id: 'e01',
      type: 'gap',
      prompt: 'Fill the gap with the verb.',
      explain: 'Routines take the present simple.',
      sentence: 'She ___ at nine.',
      answer: 'xanswerx',
      accept: ['xanswerx'],
      alt: [],
    },
    {
      id: 'e02',
      type: 'translate',
      prompt: 'Translate the sentence.',
      explain: 'Use the present simple.',
      native: 'Pracuję w domu.',
      answer: 'I work from home.',
      accept: ['I work from home.'],
    },
  ],
  updatedAt: 1,
};

const homework: LessonDoc = {
  ...lesson,
  id: 'H01',
  kind: 'homework',
  title: 'Homework 1',
  items: [lesson.items[0] as LessonDoc['items'][number]],
  grammar: [
    {
      id: 'g01',
      title: 'Third person singular',
      rule: 'Add -s to the verb after he, she and it.',
      examples: [
        { en: 'She WORKS here.', ok: true },
        { en: 'She WORK here.', ok: false },
      ],
      source: 'tutor',
    },
  ],
};

const entryWith = (o: string) => ({ recent: [{ t: 1, o }] }) as never;

const progress: Record<string, Progress> = {
  L01: { schemaVersion: 1, updatedAt: 1, items: { c01: entryWith('correct') }, exercises: { e01: entryWith('wrong') } },
};

const data = (lessons: Record<string, LessonDoc>): LearnerData => ({ lessons, progress, words: {}, removed: {}, stats: {} });

function openAt(hash: string, learner: LearnerPort, model?: ModelPort): void {
  history.replaceState(null, '', hash);
  render(<App learner={learner} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} model={model} />);
}

const model: ModelPort = { callable: vi.fn() };

const waiting = (): ModelPort => {
  const retryAt = Date.now() + 3_600_000;
  const request = vi.fn(() => Promise.reject(new FunctionsError('resource-exhausted', 'x', { retryAt })));
  return { callable: vi.fn(() => request) };
};

const fresh = () => fakeLearner({ status: 'fresh', data: data({ L01: lesson, H01: homework }) });

const band = (): HTMLElement => screen.getByRole('heading', { level: 1 }).closest('header') as HTMLElement;

const rowButton = (name: RegExp): HTMLElement => screen.getByRole('button', { name });

test('the band holds Back, the roundel and the lesson title', () => {
  openAt('#/lesson/L01', fresh());
  const header = within(band());
  expect(header.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/library');
  expect(header.getByText('L1')).toBeDefined();
  expect(header.getByRole('heading', { level: 1, name: 'Lesson 1 daily routine' })).toBeDefined();
  expect(screen.getByText('Present simple')).toBeDefined();
  expect(screen.getByText('~Jan 12')).toBeDefined();
});

test('a homework lesson shows the Homework chip', () => {
  openAt('#/lesson/H01', fresh());
  expect(screen.getByText('Homework')).toBeDefined();
  cleanup();
  openAt('#/lesson/L01', fresh());
  expect(screen.queryByText('Homework')).toBeNull();
});

test('tabs show counts and hide empty tabs', () => {
  openAt('#/lesson/L01', fresh());
  const tabs = screen.getAllByRole('tab');
  expect(tabs.map((tab) => tab.textContent)).toEqual(['Corrections 3', 'Vocabulary 1', 'Exercises 2']);
  expect(within(tabs[0] as HTMLElement).getByText('3')).toBeDefined();
  expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
});

test('the Grammar tab turns the band to the grammar line', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/H01', fresh());
  expect(band().getAttribute('data-line')).toBe('items');
  await user.click(screen.getByRole('tab', { name: /Grammar/ }));
  expect(band().getAttribute('data-line')).toBe('grammar');
});

test('a correction row expands and collapses', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  const row = rowButton(/She WORKS in an office/);
  expect(row.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText('Third person adds -s.')).toBeNull();
  await user.click(row);
  expect(row.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText('She work in an office.')).toBeDefined();
  expect(screen.getByText('Third person adds -s.')).toBeDefined();
  expect(screen.getByText('Tutor')).toBeDefined();
  expect(screen.getByText('done')).toBeDefined();
  await user.click(row);
  expect(row.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText('Third person adds -s.')).toBeNull();
  expect(screen.queryByText('Tutor')).toBeNull();
});

test('a correction row with a context shows it when expanded', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(rowButton(/I GO home/));
  expect(screen.getByText(/at five\./)).toBeDefined();
  expect(screen.getByText('Homework')).toBeDefined();
});

test('a correction row hides a context equal to the full sentence', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(rowButton(/They PLAY tennis/));
  expect(screen.getByText('Tutor')).toBeDefined();
  expect(screen.queryByText('Example')).toBeNull();
  expect(screen.getAllByText('PLAY')).toHaveLength(1);
});

test('a correction row marks CAPS', () => {
  openAt('#/lesson/L01', fresh());
  expect(screen.getByText('WORKS').tagName).toBe('B');
});

test('a vocabulary row expands with its context and source', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(screen.getByRole('tab', { name: /Vocabulary/ }));
  await user.click(rowButton(/wake up/));
  expect(screen.getByText('I wake up at six.')).toBeDefined();
  expect(screen.getByText('Claude')).toBeDefined();
});

test('a vocabulary row without a context shows no example', async () => {
  const user = userEvent.setup();
  const bare: LessonDoc = {
    ...lesson,
    id: 'L02',
    number: 2,
    items: [{ id: 'v02', kind: 'vocab', native: 'wynajmować', en: 'rent', accept: ['rent'], alt: [], note: '', tags: [], source: 'claude' }],
    exercises: [],
  };
  openAt('#/lesson/L02', fakeLearner({ status: 'fresh', data: data({ L02: bare }) }));
  await user.click(screen.getByRole('tab', { name: /Vocabulary/ }));
  await user.click(rowButton(/rent/));
  expect(screen.queryByText('Example')).toBeNull();
  expect(screen.getByText('Claude')).toBeDefined();
});

test('an exercise row shows its result chip collapsed', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(screen.getByRole('tab', { name: /Exercises/ }));
  const row = rowButton(/She ___ at nine/);
  expect(within(row).getByText('last wrong')).toBeDefined();
  expect(rowButton(/Pracuję w domu/)).toBeDefined();
  await user.click(row);
  expect(screen.getByText('Fill the gap with the verb.')).toBeDefined();
  expect(screen.getByText('Routines take the present simple.')).toBeDefined();
  expect(screen.getByText('Task')).toBeDefined();
  expect(screen.getByText('Note')).toBeDefined();
  expect(screen.queryByText(/xanswerx/)).toBeNull();
});

test('a grammar card shows rule and examples', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/H01', fresh());
  await user.click(screen.getByRole('tab', { name: /Grammar/ }));
  const panel = screen.getByRole('tabpanel');
  expect(within(panel).getByRole('heading', { name: 'Third person singular' })).toBeDefined();
  expect(within(panel).getByText('Add -s to the verb after he, she and it.')).toBeDefined();
  expect(within(panel).getByText('WORKS').tagName).toBe('B');
  expect(within(panel).getByText('WORK').tagName).toBe('B');
  expect(within(panel).getByText('Tutor')).toBeDefined();
  expect(within(panel).queryByRole('button')).toBeNull();
  expect(screen.queryByText('She ___ at nine.')).toBeNull();
});

test('an expanded row survives a data update', async () => {
  const user = userEvent.setup();
  let emit: (state: LearnerState) => void = () => undefined;
  const learner: LearnerPort = {
    watch: (_uid, _timeZone, listener) => {
      emit = listener;
      listener({ status: 'cached', data: data({ L01: lesson }) });
      return () => undefined;
    },
    write: () => Promise.resolve(),
    refreshLessons: () => undefined,
    reread: () => undefined,
    pendingWrites: () => Promise.resolve(),
    close: () => Promise.resolve(),
  };
  openAt('#/lesson/L01', learner);
  await user.click(rowButton(/She WORKS in an office/));
  act(() => emit({ status: 'fresh', data: data({ L01: lesson }) }));
  expect(rowButton(/She WORKS in an office/).getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText('Third person adds -s.')).toBeDefined();
});

test('an unknown lesson shows the unknown lesson state', () => {
  openAt('#/lesson/L09', fresh());
  expect(screen.getByRole('heading', { level: 1, name: 'Lesson' })).toBeDefined();
  expect(screen.getByText('This lesson does not exist.')).toBeDefined();
  expect(screen.getByRole('link', { name: 'Go to Library' }).getAttribute('href')).toBe('#/library');
  cleanup();
  openAt('#/lesson/L09', fakeLearner({ status: 'cached', data: data({ L01: lesson }) }));
  expect(screen.getByText('Loading…')).toBeDefined();
  expect(screen.queryByText('This lesson does not exist.')).toBeNull();
});

test.each(['constructor', 'toString', '__proto__'])('the inherited key %s shows the unknown lesson state', (id) => {
  openAt(`#/lesson/${id}`, fresh());
  expect(screen.getByText('This lesson does not exist.')).toBeDefined();
});

const practise = async (name: string): Promise<ReturnType<typeof userEvent.setup>> => {
  const user = userEvent.setup();
  const button = screen.getByRole<HTMLButtonElement>('button', { name });
  await waitFor(() => expect(button.disabled).toBe(false));
  await user.click(button);
  return user;
};

test('a Practise button is disabled while the trainer is not ready', async () => {
  openAt('#/lesson/L01', fresh());
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Practise whole lesson' });
  expect(button.disabled).toBe(true);
  await waitFor(() => expect(button.disabled).toBe(false));
});

test('starts the whole lesson with every card', async () => {
  openAt('#/lesson/L01', fresh());
  await practise('Practise whole lesson');
  expect(screen.getByText('1 of 5')).toBeDefined();
  expect(screen.getByRole('button', { name: 'End' })).toBeDefined();
});

test('Practise whole lesson adds the translate exercise while model features are on', async () => {
  openAt('#/lesson/L01', fresh(), model);
  await practise('Practise whole lesson');
  expect(screen.getByText('1 of 6')).toBeDefined();
});

test('Practise exercises adds the translate exercise while model features wait', async () => {
  openAt('#/lesson/L01', fresh(), waiting());
  const user = await practise('Practise whole lesson');
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  await user.click(screen.getByRole('button', { name: 'Describe' }));
  await screen.findByText(/^Describe is back at/);
  await user.click(screen.getByRole('button', { name: 'End' }));
  await user.click(screen.getByRole('tab', { name: /Exercises/ }));
  await practise('Practise exercises');
  expect(screen.getByText('1 of 2')).toBeDefined();
});

test('Practise exercises adds the translate exercise while model features are on', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh(), model);
  await user.click(screen.getByRole('tab', { name: /Exercises/ }));
  await practise('Practise exercises');
  expect(screen.getByText('1 of 2')).toBeDefined();
});

test('Practise exercises leaves out the translate exercise while model features are off', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(screen.getByRole('tab', { name: /Exercises/ }));
  await practise('Practise exercises');
  expect(screen.getByText('1 of 1')).toBeDefined();
});

test('Practise whole lesson leaves out a removed task and the tab count keeps it', async () => {
  const marked: LearnerData = { ...data({ L01: lesson }), removed: { L01: { schemaVersion: 1, updatedAt: null, items: { c01: 5 } } } };
  openAt('#/lesson/L01', fakeLearner({ status: 'fresh', data: marked }));
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Corrections 3', 'Vocabulary 1', 'Exercises 2']);
  await practise('Practise whole lesson');
  expect(screen.getByText('1 of 4')).toBeDefined();
});

test('starts the vocabulary tab with its cards only', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(screen.getByRole('tab', { name: /Vocabulary/ }));
  await practise('Practise vocabulary');
  expect(screen.getByText('1 of 1')).toBeDefined();
});

test.skip('a lesson practice session counts as a lesson session', async () => {
  const learner = fresh();
  openAt('#/lesson/L01', learner);
  const user = userEvent.setup();
  await user.click(screen.getByRole('tab', { name: /Vocabulary/ }));
  await practise('Practise vocabulary');
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'wake up{Enter}');
  await user.click(screen.getByRole('button', { name: 'End' }));
  const modes = vi
    .mocked(learner.write)
    .mock.calls.flatMap(([ops]) => ops.flatMap((op) => op.fields))
    .flatMap(({ path }) => (path[2] === 'telemetry' && path[3] === 'sessions' ? [String(path[4])] : []));
  expect(modes).toEqual(['lesson']);
});

test('offers no Practise button on the Grammar tab', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/H01', fresh());
  await user.click(screen.getByRole('tab', { name: /Grammar/ }));
  expect(screen.queryByRole('button', { name: /^Practise (corrections|vocabulary|exercises)$/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Practise whole lesson' })).toBeDefined();
});

test('ends the practice session on a route change', async () => {
  openAt('#/lesson/L01', fresh());
  await practise('Practise whole lesson');
  act(() => {
    location.hash = '#/lesson/H01';
  });
  await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Homework 1' })).toBeDefined());
  expect(screen.queryByRole('button', { name: 'End' })).toBeNull();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const removeButton = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Remove this task' });

const removedOps = (learner: LearnerPort) =>
  vi
    .mocked(learner.write)
    .mock.calls.flatMap(([ops]) => ops)
    .filter((op) => op.path === removedPath('learner-1', 'L01'));

const marked = (at: number): LearnerData => ({
  ...data({ L01: lesson }),
  removed: { L01: { schemaVersion: 1, updatedAt: null, items: { c01: at } } },
});

test('an expanded task row ends with Remove this task, and the Grammar tab has none', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/H01', fresh());
  expect(screen.queryByRole('button', { name: 'Remove this task' })).toBeNull();
  await user.click(rowButton(/She WORKS in an office/));
  expect(removeButton()).toBeDefined();
  await user.click(screen.getByRole('tab', { name: /Grammar/ }));
  expect(screen.queryByRole('button', { name: 'Remove this task' })).toBeNull();
});

test('Remove this task dims the row, shows the Removed chip and writes the mark', async () => {
  const user = userEvent.setup();
  const learner = fresh();
  openAt('#/lesson/L01', learner);
  await user.click(rowButton(/She WORKS in an office/));
  await waitFor(() => expect(removeButton().disabled).toBe(false));
  await user.click(removeButton());
  expect(within(rowButton(/She WORKS in an office/)).getByText('Removed')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Restore' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Remove this task' })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Restore' }));
  const [op] = removedOps(learner);
  const field = op?.fields.find(({ path }) => path[0] === 'items' && path[1] === 'c01');
  expect(field?.value.kind).toBe('value');
});

test('Remove this task cancels a repeated Enter and lets a repeated Tab through', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(rowButton(/She WORKS in an office/));
  await waitFor(() => expect(removeButton().disabled).toBe(false));
  expect(fireEvent.keyDown(removeButton(), { key: 'Enter', repeat: true })).toBe(false);
  expect(fireEvent.keyDown(removeButton(), { key: 'Tab', repeat: true })).toBe(true);
});

test('an expanded removed row shows the removal date and Restore', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fakeLearner({ status: 'fresh', data: marked(Date.parse('2026-02-04T23:30:00Z')) }));
  expect(within(rowButton(/She WORKS in an office/)).getByText('Removed')).toBeDefined();
  expect(screen.queryByText(/Out of training and review since/)).toBeNull();
  await user.click(rowButton(/She WORKS in an office/));
  expect(screen.getByText('Out of training and review since Feb 5')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Restore' })).toBeDefined();
  expect(screen.getByText('Third person adds -s.')).toBeDefined();
});

test('Restore brings the row back and deletes the mark', async () => {
  const user = userEvent.setup();
  const learner = fakeLearner({ status: 'fresh', data: marked(5) });
  openAt('#/lesson/L01', learner);
  await user.click(rowButton(/She WORKS in an office/));
  const restore = screen.getByRole<HTMLButtonElement>('button', { name: 'Restore' });
  await waitFor(() => expect(restore.disabled).toBe(false));
  await user.click(restore);
  expect(within(rowButton(/She WORKS in an office/)).queryByText('Removed')).toBeNull();
  expect(removeButton()).toBeDefined();
  const [op] = removedOps(learner);
  expect(op?.fields.find(({ path }) => path[0] === 'items' && path[1] === 'c01')?.value).toEqual({ kind: 'delete' });
});

test('the tab count keeps a removed task', () => {
  openAt('#/lesson/L01', fakeLearner({ status: 'fresh', data: marked(5) }));
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Corrections 3', 'Vocabulary 1', 'Exercises 2']);
});

test('a removed exercise row shows the chip and Restore deletes its mark', async () => {
  const user = userEvent.setup();
  const learner = fakeLearner({
    status: 'fresh',
    data: { ...data({ L01: lesson }), removed: { L01: { schemaVersion: 1, updatedAt: null, exercises: { e02: 5 } } } },
  });
  openAt('#/lesson/L01', learner);
  await user.click(screen.getByRole('tab', { name: /Exercises/ }));
  expect(within(rowButton(/Pracuję w domu/)).getByText('Removed')).toBeDefined();
  expect(within(rowButton(/She ___ at nine/)).queryByText('Removed')).toBeNull();
  await user.click(rowButton(/Pracuję w domu/));
  const restore = screen.getByRole<HTMLButtonElement>('button', { name: 'Restore' });
  await waitFor(() => expect(restore.disabled).toBe(false));
  await user.click(restore);
  const ops = removedOps(learner);
  expect(ops).toHaveLength(1);
  expect(ops[0]?.fields.find(({ path }) => path[0] === 'exercises')).toEqual({ path: ['exercises', 'e02'], value: { kind: 'delete' } });
});

test('an expanded row with no review shows Report an error first and no tricky button', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(rowButton(/I GO home/));
  const report = screen.getByRole('button', { name: 'Report an error' });
  expect(report.compareDocumentPosition(removeButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Mark as tricky' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Not tricky' })).toBeNull();
});

test('an expanded reviewed row shows Report an error before Mark as tricky', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(rowButton(/She WORKS in an office/));
  const report = screen.getByRole('button', { name: 'Report an error' });
  expect(report.compareDocumentPosition(screen.getByRole('button', { name: 'Mark as tricky' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('an expanded removed row shows neither Report an error nor a tricky button', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fakeLearner({ status: 'fresh', data: marked(5) }));
  await user.click(rowButton(/She WORKS in an office/));
  expect(screen.getByRole('button', { name: 'Restore' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Report an error' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Mark as tricky' })).toBeNull();
});

test('Report an error opens the report form without the snapshot note and sends a null answer', async () => {
  const user = userEvent.setup();
  const learner = fresh();
  openAt('#/lesson/L01', learner);
  await user.click(rowButton(/I GO home/));
  await user.click(screen.getByRole('button', { name: 'Report an error' }));
  const dialog = await screen.findByRole('dialog', { name: 'Report an error' });
  expect(within(dialog).queryByText('A snapshot of this card and your answer is attached.')).toBeNull();
  const send = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Send report' });
  await waitFor(() => expect(send.disabled).toBe(false));
  await user.click(send);
  const report = vi
    .mocked(learner.write)
    .mock.calls.flatMap(([ops]) => ops)
    .find((op) => op.path === reportPath('learner-1', 1));
  const fields = Object.fromEntries(
    (report?.fields ?? []).map(({ path, value }) => [path.join('.'), value.kind === 'value' ? value.value : value.kind]),
  );
  expect(fields).toMatchObject({ key: 'L01:c02', lessonId: 'L01', targetId: 'c02', userAnswer: null, verdict: null });
});

test('the report dialog of a lesson row takes the line of the band', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(rowButton(/I GO home/));
  expect(band().getAttribute('data-line')).toBe('items');
  await user.click(screen.getByRole('button', { name: 'Report an error' }));
  expect((await screen.findByRole('dialog', { name: 'Report an error' })).getAttribute('data-line')).toBe('items');
});

test('a new practice session shuffles again after End', async () => {
  const random = vi.spyOn(Math, 'random').mockReturnValue(0);
  openAt('#/lesson/L01', fresh());
  const user = await practise('Practise corrections');
  expect(screen.getByText('Idę do domu.')).toBeDefined();
  random.mockReturnValue(0.25);
  await user.click(screen.getByRole('button', { name: 'End' }));
  await practise('Practise corrections');
  expect(screen.queryByText('Idę do domu.')).toBeNull();
});

const expectLang = (node: HTMLElement, lang: string, text: string): void => {
  const holder = node.closest('[lang]') as HTMLElement;
  expect(holder.getAttribute('lang')).toBe(lang);
  expect(holder.textContent).toBe(text);
};

const expectNative = (node: HTMLElement, text: string): void => {
  expectLang(node, 'pl', text);
  expect(node.closest('[lang]')?.getAttribute('dir')).toBe('auto');
};

const titleLang = (row: HTMLElement): HTMLElement => row.querySelector('[lang]') as HTMLElement;

test('an expanded correction row with a wrong sentence marks the language of its parts', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  const row = rowButton(/She WORKS in an office/);
  await user.click(row);
  expect(titleLang(row).getAttribute('lang')).toBe('en');
  expect(titleLang(row).textContent).toBe('She WORKS in an office.');
  expectNative(within(row).getByText('Ona pracuje w biurze.'), 'Ona pracuje w biurze.');
  expectLang(screen.getByText('She work in an office.'), 'en', 'She work in an office.');
  expectNative(screen.getByText('Third person adds -s.'), 'Third person adds -s.');
});

test('an expanded correction row with a context marks the example as English', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(rowButton(/I GO home/));
  const example = screen.getByText('Example').nextElementSibling?.firstElementChild as HTMLElement;
  expectLang(example, 'en', 'I GO home at five.');
});

test('an expanded vocabulary row marks the language of its parts', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(screen.getByRole('tab', { name: /Vocabulary/ }));
  const row = rowButton(/wake up/);
  await user.click(row);
  expect(titleLang(row).getAttribute('lang')).toBe('en');
  expect(titleLang(row).textContent).toBe('wake up');
  expectNative(within(row).getByText('obudzić się'), 'obudzić się');
  expectLang(screen.getByText('I wake up at six.'), 'en', 'I wake up at six.');
});

test('a vocabulary row with a note marks the note as native', async () => {
  const user = userEvent.setup();
  const noted: LessonDoc = { ...lesson, items: [{ ...(lesson.items[3] as LessonDoc['items'][number]), note: 'Phrasal verb.' }] };
  openAt('#/lesson/L01', fakeLearner({ status: 'fresh', data: data({ L01: noted }) }));
  await user.click(screen.getByRole('tab', { name: /Vocabulary/ }));
  await user.click(rowButton(/wake up/));
  expectNative(screen.getByText('Phrasal verb.'), 'Phrasal verb.');
});

test('an exercise row marks the title language by type and the task and note as native', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/L01', fresh());
  await user.click(screen.getByRole('tab', { name: /Exercises/ }));
  const gap = rowButton(/She ___ at nine/);
  const translate = rowButton(/Pracuję w domu/);
  expect(titleLang(gap).getAttribute('lang')).toBe('en');
  expect(titleLang(gap).textContent).toBe('She ___ at nine.');
  expect(titleLang(translate).getAttribute('lang')).toBe('pl');
  expect(titleLang(translate).getAttribute('dir')).toBe('auto');
  expect(titleLang(translate).textContent).toBe('Pracuję w domu.');
  expect(within(gap).getByText('last wrong').closest('[lang]')).toBeNull();
  await user.click(gap);
  expectNative(screen.getByText('Fill the gap with the verb.'), 'Fill the gap with the verb.');
  expectNative(screen.getByText('Routines take the present simple.'), 'Routines take the present simple.');
});

test('a grammar card marks the title and rule as native and the examples as English', async () => {
  const user = userEvent.setup();
  openAt('#/lesson/H01', fresh());
  await user.click(screen.getByRole('tab', { name: /Grammar/ }));
  const panel = within(screen.getByRole('tabpanel'));
  const heading = panel.getByRole('heading', { name: 'Third person singular' });
  expect(heading.getAttribute('lang')).toBe('pl');
  expect(heading.getAttribute('dir')).toBe('auto');
  expectNative(panel.getByText('Add -s to the verb after he, she and it.'), 'Add -s to the verb after he, she and it.');
  expectLang(panel.getByText('WORKS'), 'en', 'She WORKS here.');
  expectLang(panel.getByText('WORK'), 'en', 'She WORK here.');
  expect(panel.getByText('Tutor').closest('section')?.contains(panel.getByText('Tutor').closest('[lang]'))).toBe(false);
});

test('the lesson topic is native and the lesson title has no language', () => {
  openAt('#/lesson/L01', fresh());
  expectNative(screen.getByText('Present simple'), 'Present simple');
  expect(screen.getByRole('heading', { level: 1, name: 'Lesson 1 daily routine' }).hasAttribute('lang')).toBe(false);
});
