import { exerciseKey, itemKey } from '@repentitor/core/entry/key';
import { hintLadder } from '@repentitor/core/hint/ladder';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { progressPath, removedPath, reportPath, statsSummaryPath } from '@repentitor/core/store/paths';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { FunctionsError } from 'firebase/functions';
import { StrictMode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort, WriteOp } from '../learner/port.ts';
import type { ModelPort } from '../model/ModelCalls.tsx';
import type { ReloadNoticeProps } from '../pwa/ReloadNotice.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner, liveLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { spinner } from '../theme/button.css.ts';
import * as styles from './session.css.ts';
import type { ModelCheck } from './VerdictBand.tsx';

type Item = LessonDoc['items'][number];
type Exercise = LessonDoc['exercises'][number];

const getUp: Item = {
  id: 'v1',
  kind: 'vocab',
  native: 'wstawać',
  en: 'get up',
  accept: ['get up'],
  alt: [],
  context: 'I GET UP at seven.',
  note: 'A phrasal verb.',
  tags: [],
  source: 'tutor',
};

const worksCloze: Item = {
  id: 'c1',
  kind: 'correction',
  native: 'Ona pracuje w biurze.',
  full: 'She WORKS in an office.',
  cloze: 'She ___ in an office.',
  answer: 'works',
  accept: ['works'],
  alt: [],
  note: 'Third person adds -s.',
  tags: [],
  source: 'tutor',
};

const works: Exercise = {
  id: 'e1',
  type: 'gap',
  prompt: 'Fill the gap.',
  explain: 'Present simple for habits.',
  sentence: 'She ___ in an office.',
  answer: 'works',
  accept: ['works'],
  alt: [],
};

const pick: Exercise = {
  id: 'e2',
  type: 'choice',
  prompt: 'Choose the form.',
  explain: 'Past simple for finished time.',
  sentence: 'She ___ yesterday.',
  options: ['came', 'comes'],
  answer: 'came',
  accept: ['came'],
  alt: [],
};

const lived: Exercise = {
  id: 'e3',
  type: 'gap',
  prompt: 'Fill the gap.',
  explain: 'Present perfect.',
  sentence: 'They ___ here for years.',
  answer: 'have lived',
  accept: ['have lived'],
  alt: [],
};

const oneLetter: Exercise = { ...works, id: 'e4', sentence: 'She has ___ cat.', answer: 'a', accept: ['a'] };

const nearAcronym: Exercise = { ...works, id: 'e5', sentence: 'She works at the BBC and ___ in London.', answer: 'lives', accept: ['lives'] };

const late: Exercise = { ...pick, id: 'e6', sentence: 'They ___ late.', options: ['were', 'was'], answer: 'were', accept: ['were'] };

const oftenFix: Item = {
  id: 'c2',
  kind: 'correction',
  native: 'Często tam chodzę.',
  full: 'I OFTEN GO there.',
  wrong: 'I go often there.',
  answer: 'I often go there.',
  accept: ['I often go there.'],
  alt: [],
  note: '',
  tags: [],
  source: 'tutor',
};

const lessonOf = (id: string, number: number, over: Partial<LessonDoc>): LessonDoc => ({
  schemaVersion: 1,
  id,
  kind: 'lesson',
  number,
  title: `Lesson ${number}`,
  topic: 'Topic',
  date: '2026-01-12',
  dateApprox: false,
  order: number,
  items: [],
  grammar: [],
  exercises: [],
  updatedAt: 1,
  ...over,
});

const vocabLesson = lessonOf('L01', 1, { items: [getUp] });
const clozeLesson = lessonOf('L01', 1, { items: [worksCloze] });
const instructedLesson = lessonOf('L01', 1, {
  exercises: [{ ...works, type: 'fix', prompt: 'Fill in the sentence.', sentence: 'She work in an office.', answer: 'She works in an office.' }],
});
const gapLesson = lessonOf('L01', 1, { exercises: [works] });
const choiceLesson = lessonOf('L01', 1, { exercises: [pick] });
const livedLesson = lessonOf('L01', 1, { exercises: [lived] });
const oneLetterLesson = lessonOf('L01', 1, { exercises: [oneLetter] });
const acronymLesson = lessonOf('L01', 1, { exercises: [nearAcronym] });
const twoChoiceLesson = lessonOf('L01', 1, { exercises: [pick, late] });
const fixLesson = lessonOf('L01', 1, { items: [oftenFix] });

const data = (lessons: Record<string, LessonDoc>): LearnerData => ({ lessons, progress: {}, words: {}, removed: {}, stats: {} });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const summaryPath = statsSummaryPath('learner-1');

const summaries = (port: LearnerPort): number => vi.mocked(port.write).mock.calls.filter(([ops]) => ops.some((op) => op.path === summaryPath)).length;

const telemetryFields = (port: LearnerPort): { path: readonly string[]; by: number }[] =>
  vi
    .mocked(port.write)
    .mock.calls.flatMap(([ops]) => ops.flatMap((op) => op.fields))
    .flatMap(({ path, value }) => (path[2] === 'telemetry' && value.kind === 'increment' ? [{ path: path.slice(3), by: value.by }] : []));

const telemetryTotal = (port: LearnerPort, name: string): number =>
  telemetryFields(port)
    .filter(({ path }) => path.join('.') === name)
    .reduce((sum, { by }) => sum + by, 0);

const sessionFields = (port: LearnerPort): number => telemetryFields(port).filter(({ path }) => path[0] === 'sessions').length;

const field = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: 'Your answer' });

const nav = (): HTMLElement | null => screen.queryByRole('navigation', { name: 'Main' });

async function startSession(port: LearnerPort, strict = false, update?: ReloadNoticeProps, model?: ModelPort): Promise<UserEvent> {
  const user = userEvent.setup();
  history.replaceState(null, '', '#/training');
  const app = <App learner={port} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} update={update} model={model} />;
  render(strict ? <StrictMode>{app}</StrictMode> : app);
  await user.click(screen.getByRole('radio', { name: /^15 min/ }));
  const start = screen.getByRole<HTMLButtonElement>('button', { name: 'Start' });
  await waitFor(() => expect(start.disabled).toBe(false));
  await user.click(start);
  return user;
}

test.skip('a correct answer shows the green verdict, the reveal and Next', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  expect(screen.getByText('wstawać')).toBeDefined();
  await user.type(field(), 'get up{Enter}');
  const verdict = screen.getByRole('region', { name: 'Correct' });
  expect(verdict.getAttribute('data-tone')).toBe('ok');
  expect(screen.getByText('Correct answer')).toBeDefined();
  expect(verdict.textContent).toContain('get up');
  expect(verdict.textContent).not.toContain('I GET UP at seven.');
  expect(verdict.textContent).toContain('A phrasal verb.');
  expect(screen.getByRole('button', { name: 'Next' })).toBeDefined();
  expect(field().readOnly).toBe(true);
  expect(field().value).toBe('get up');
  expect(vi.mocked(port.write).mock.calls.some(([ops]) => ops.some((op) => op.path === progressPath('learner-1', 'L01')))).toBe(true);
});

test.skip('a blank answer is ignored', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  const writes = vi.mocked(port.write).mock.calls.length;
  await user.type(field(), '   {Enter}');
  expect(screen.queryByText('Not quite')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  expect(vi.mocked(port.write).mock.calls.length).toBe(writes);
});

test.skip('a wrong answer comes back once in the session', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) });
  const user = await startSession(port);
  expect(screen.getByRole('heading', { level: 1, name: 'Fill the gap' })).toBeDefined();
  expect(screen.getByRole('banner').getAttribute('data-line')).toBe('grammar');
  await user.type(field(), 'sleeps{Enter}');
  expect(screen.getByRole('region', { name: 'Not quite' }).getAttribute('data-tone')).toBe('bad');
  expect(screen.getByText('1 of 2')).toBeDefined();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('2 of 2')).toBeDefined();
  expect(screen.getByText('in an office.', { exact: false })).toBeDefined();
  expect(field().value).toBe('');
  expect(document.activeElement).toBe(field());
  await user.type(field(), 'sleeps{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
});

test.skip('one Enter press does one step', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  await user.type(field(), 'get up');
  await user.keyboard('{Enter}');
  const next = screen.getByRole('button', { name: 'Next' });
  expect(document.activeElement).toBe(next);
  expect(screen.getByRole('region', { name: 'Correct' })).toBeDefined();
  expect(fireEvent.keyDown(next, { key: 'Enter', repeat: true })).toBe(false);
  expect(screen.getByRole('region', { name: 'Correct' })).toBeDefined();
  expect(nav()).toBeNull();
});

test.skip('the last card keeps its verdict until Next', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  const before = summaries(port);
  await user.type(field(), 'get up{Enter}');
  expect(screen.getByRole('region', { name: 'Correct' })).toBeDefined();
  expect(screen.getByText('wstawać')).toBeDefined();
  expect(screen.getByText('1 of 1')).toBeDefined();
  expect(nav()).toBeNull();
  expect(summaries(port)).toBe(before);
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(nav()).toBeNull();
  expect(summaries(port)).toBe(before + 1);
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Training' })).toBeDefined();
  expect(nav()).not.toBeNull();
  expect(summaries(port)).toBe(before + 1);
});

test.skip('a learner data update keeps the card and the typed text', async () => {
  const { port, emit } = liveLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  await user.type(field(), 'get');
  act(() => emit({ status: 'fresh', data: data({ L01: vocabLesson, L02: lessonOf('L02', 2, { items: [{ ...getUp, native: 'iść' }] }) }) }));
  expect(screen.getByText('wstawać')).toBeDefined();
  expect(field().value).toBe('get');
  expect(document.activeElement).toBe(field());
});

test('End leaves the session and shows the Training view with navigation', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  const before = summaries(port);
  expect(nav()).toBeNull();
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Training' })).toBeDefined();
  expect(nav()).not.toBeNull();
  expect(summaries(port)).toBe(before + 1);
});

test('a route change ends the session once', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  await startSession(port);
  const before = summaries(port);
  act(() => {
    location.hash = '#/library';
  });
  await waitFor(() => expect(nav()).not.toBeNull());
  expect(screen.queryByRole('button', { name: 'End' })).toBeNull();
  expect(summaries(port)).toBe(before + 1);
});

test('End after a StrictMode double mount ends the session once', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port, true);
  const before = summaries(port);
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(nav()).not.toBeNull();
  expect(summaries(port)).toBe(before + 1);
});

test.skip('a cloze card shows its native sentence above the prompt in the prompt block', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  const blockClass = (screen.getByText('wstawać').parentElement as HTMLElement).className;
  cleanup();
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: clozeLesson }) }));
  const cue = screen.getByText('Ona pracuje w biurze.');
  const block = cue.parentElement as HTMLElement;
  expect(block.className).toBe(blockClass);
  expect(cue.nextElementSibling?.textContent).toContain('in an office.');
  expect(block.parentElement?.children).toHaveLength(3);
  expect(field().parentElement?.previousElementSibling).toBe(block);
  const hints = field().parentElement?.nextElementSibling as HTMLElement;
  expect(hints.textContent).toBe('');
  expect(hints.querySelector('[role="status"]')).not.toBeNull();
});

test.skip('a fix exercise card shows no cue, so the prompt block holds only the prompt', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: instructedLesson }) }));
  expect(screen.queryByText('Fill in the sentence.')).toBeNull();
  const block = field().parentElement?.previousElementSibling as HTMLElement;
  expect(block.children).toHaveLength(1);
  expect(block.textContent).toContain('in an office.');
});

const getUpGap: Exercise = {
  ...works,
  id: 'e9',
  prompt: 'Fill the gap with the correct form of "get up".',
  sentence: 'I ___ at seven.',
  answer: 'get up',
  accept: ['get up'],
  itemId: 'v1',
};

test.skip('a linked gap card shows the lead and the meaning of its item, not the task line', async () => {
  const user = await startSession(
    fakeLearner({ status: 'fresh', data: data({ L01: lessonOf('L01', 1, { items: [getUp], exercises: [getUpGap] }) }) }),
  );
  if (screen.queryByText('Fill the gap with the correct form:') === null) {
    await user.type(field(), 'get up{Enter}');
    await user.click(screen.getByRole('button', { name: 'Next' }));
  }
  const cue = screen.getByText('Fill the gap with the correct form:').parentElement as HTMLElement;
  expect(cue.textContent).toBe('Fill the gap with the correct form: wstawać');
  expect(cue.getAttribute('lang')).toBe('pl');
  expect(cue.getAttribute('dir')).toBe('auto');
  const lead = screen.getByText('Fill the gap with the correct form:');
  expect(lead.getAttribute('dir')).toBe('auto');
  expect(lead.textContent).toBe('Fill the gap with the correct form:');
  expect(screen.queryByText(/of "get up"/)).toBeNull();
});

test('an unlinked gap card shows its prompt as the cue without the lead', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }));
  expect(screen.getByText('Fill the gap.').textContent).toBe('Fill the gap.');
  expect(screen.queryByText('Fill the gap with the correct form:')).toBeNull();
});

test.skip('the verdict label fills a status region that exists before the answer', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  const regions = screen.getAllByRole('status');
  expect(regions.map((region) => region.textContent)).not.toContain('Correct');
  await user.type(field(), 'get up{Enter}');
  expect(regions.map((region) => region.textContent)).toContain('Correct');
});

test('a choice card grades on the tap of an option', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: choiceLesson }) }));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Check' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Hint' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'came' }));
  expect(screen.getByRole('region', { name: 'Correct' }).getAttribute('data-tone')).toBe('ok');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' }));
});

test('a wrong option marks the pick and the right option', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: choiceLesson }) }));
  await user.click(screen.getByRole('button', { name: 'comes' }));
  expect(screen.getByRole('button', { name: 'comes' }).getAttribute('data-result')).toBe('wrong');
  expect(screen.getByRole('button', { name: 'came' }).getAttribute('data-result')).toBe('right');
  expect(screen.getByRole('region', { name: 'Not quite' })).toBeDefined();
});

test('the options of a choice card are locked after the answer', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: choiceLesson }) });
  const user = await startSession(port);
  await user.click(screen.getByRole('button', { name: 'comes' }));
  const writes = vi.mocked(port.write).mock.calls.length;
  await user.click(screen.getByRole('button', { name: 'came' }));
  expect(screen.getByRole('region', { name: 'Not quite' })).toBeDefined();
  expect(vi.mocked(port.write).mock.calls.length).toBe(writes);
});

const marked = (name: string): (string | null)[] =>
  Array.from(screen.getByRole('region', { name }).querySelectorAll('b'), (part) => part.textContent);

test.skip('a one-letter gap answer is marked in the reveal', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: oneLetterLesson }) }));
  await user.type(field(), 'a{Enter}');
  expect(marked('Correct')).toEqual(['A']);
  expect(screen.getByRole('region', { name: 'Correct' }).textContent).toContain('She has A cat.');
});

test.skip('an acronym in a gap sentence is not marked as the answer', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: acronymLesson }) }));
  await user.type(field(), 'lives{Enter}');
  expect(marked('Correct')).toEqual(['LIVES']);
  expect(screen.getByRole('region', { name: 'Correct' }).textContent).toContain('She works at the BBC and LIVES in London.');
});

const optionsGroup = (): HTMLElement => screen.getAllByRole('button', { name: /^(came|comes|were|was)$/ })[0]?.parentElement as HTMLElement;

test('Next or a skip onto a choice card moves focus to its options group', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: twoChoiceLesson }) }));
  await user.click(screen.getByRole('button', { name: screen.queryByRole('button', { name: 'came' }) === null ? 'was' : 'comes' }));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(document.activeElement).toBe(optionsGroup());
  expect(optionsGroup().tabIndex).toBe(-1);
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Skip in this session' }));
  expect(screen.getByText('3 of 3')).toBeDefined();
  await waitFor(() => expect(document.activeElement).toBe(optionsGroup()));
});

const promptText = (): string | null => document.querySelector('p[lang="en"]')?.textContent ?? null;

const livedCloze: Item = { ...worksCloze, id: 'c3', cloze: 'They ___ in London.', answer: 'have lived', accept: ['have lived'] };
const livedClozeLesson = lessonOf('L01', 1, { items: [livedCloze] });

test('a gap with a two-word answer shows two segments', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }));
  expect(promptText()).toBe('They ___ ___ here for years.');
});

test('a gap with a one-word answer shows one segment', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }));
  expect(promptText()).toBe('She ___ in an office.');
});

test('a correction cloze with a two-word answer shows two segments', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedClozeLesson }) }));
  expect(promptText()).toBe('They ___ ___ in London.');
});

const livedSpoken = [
  'Letters, h, 3 blanks, next word, l, 4 blanks',
  'Letters, h, 2 blanks, e, next word, l, 4 blanks',
  'Letters, h, 1 blank, v, e, next word, l, 4 blanks',
];

const spokenText = (region: Element): string => {
  const copy = region.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent ?? '';
};

test('the hint ladder shows first letters, then one letter per tap, then ends', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }));
  const regions = screen.getAllByRole('status');
  expect(screen.queryByText('Letters')).toBeNull();
  for (const [at, text] of livedSpoken.entries()) {
    await user.click(screen.getByRole('button', { name: at === 0 ? 'Hint' : 'Next letter' }));
    await waitFor(() => expect(regions.map(spokenText).filter((each) => each === text)).toHaveLength(1));
  }
  expect(screen.queryByRole('button', { name: 'Next letter' })).toBeNull();
  expect(screen.getByRole('button', { name: "I don't know" }).getAttribute('aria-disabled')).toBeNull();
  expect(regions.some((region) => region.textContent?.includes('Letter hints are used up.'))).toBe(true);
});

test.skip('a correct answer after first letters shows Correct with first letters and a green mark', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }));
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.type(field(), 'have lived{Enter}');
  expect(screen.getByRole('region', { name: 'Correct with first letters' }).getAttribute('data-tone')).toBe('warn');
  expect(screen.getAllByRole('listitem').map((station) => station.getAttribute('data-mark'))).toContain('pass');
});

test.skip('a correct answer after more letters shows Correct after hints and a red mark', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }));
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  await user.type(field(), 'have lived{Enter}');
  expect(screen.getByRole('region', { name: 'Correct after hints' })).toBeDefined();
  const marks = screen.getAllByRole('listitem').map((station) => station.getAttribute('data-mark'));
  expect(marks).toContain('again');
  expect(marks).not.toContain('pass');
});

test.skip('Hint is gone after the verdict', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }));
  await user.type(field(), 'have lived{Enter}');
  expect(screen.queryByRole('button', { name: /Hint|Next letter|I don't know/ })).toBeNull();
});

test('a fix card with no word to add shows one note in place of the letter hints', async () => {
  expect(hintLadder('fix', oftenFix.answer, itemKey('L01', 'c2'), oftenFix.wrong)).toEqual([{ pattern: '', hints: 'initials' }]);
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: fixLesson }) }));
  const regions = screen.getAllByRole('status');
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  expect(regions.filter((region) => region.textContent === 'No word to add. Change the word order or the form.')).toHaveLength(1);
  expect(screen.queryByText('Letters')).toBeNull();
  expect(screen.queryByText('Letter hints are used up.')).toBeNull();
});

const sitDown: Item = { ...getUp, id: 'v2', native: 'siadać', en: 'sit down', accept: ['sit down'], context: 'Please SIT DOWN.', note: '' };
const twoVocabLesson = lessonOf('L01', 1, { items: [getUp, sitDown] });

const skipDialog = (): HTMLElement | null => screen.queryByRole('dialog', { name: 'Skip this card?' });

const isSkipRecord = (op: WriteOp): boolean =>
  op.fields.some(({ path, value }) => path[0] === 'r' && value.kind === 'value' && (value.value as { o?: string }).o === 'skip');

test('Skip opens the dialog with Cancel focused', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  expect(skipDialog()).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  const dialog = screen.getByRole('dialog', { name: 'Skip this card?' });
  expect(dialog.textContent).toContain('It leaves this session. Its schedule does not change.');
  expect(screen.getByRole('button', { name: 'Skip in this session' })).toBeDefined();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' })));
});

test.skip('Skip in this session moves on with no mark and no state write', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: twoVocabLesson }) });
  const user = await startSession(port);
  const first = screen.queryByText('wstawać') === null ? 'siadać' : 'wstawać';
  const second = first === 'wstawać' ? 'siadać' : 'wstawać';
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Skip in this session' }));
  expect(skipDialog()).toBeNull();
  expect(screen.getByText(second)).toBeDefined();
  expect(screen.queryByText(first)).toBeNull();
  expect(screen.getByText('2 of 2')).toBeDefined();
  expect(field().value).toBe('');
  await waitFor(() => expect(document.activeElement).toBe(field()));
  expect(screen.getAllByRole('listitem').map((station) => station.getAttribute('data-mark'))).toEqual([null, null]);
  const ops = vi.mocked(port.write).mock.calls.flatMap(([each]) => each);
  expect(ops.some((op) => op.path === progressPath('learner-1', 'L01'))).toBe(false);
  expect(ops.some(isSkipRecord)).toBe(true);
});

test('skipping the last card shows the summary', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  const before = summaries(port);
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Skip in this session' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(nav()).toBeNull();
  expect(summaries(port)).toBe(before + 1);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByText('0 cards in 1 min')));
});

test('Remove this task shows with its note in the skip dialog', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  const dialog = screen.getByRole('dialog', { name: 'Skip this card?' });
  expect(within(dialog).getByRole('button', { name: 'Remove this task' })).toBeDefined();
  expect(dialog.textContent).toContain('It never comes back. You can restore it in Profile.');
});

test('Remove this task leaves the session and writes the mark with no skip record', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: twoVocabLesson }) });
  const user = await startSession(port);
  const first = screen.queryByText('wstawać') === null ? 'siadać' : 'wstawać';
  const second = first === 'wstawać' ? 'siadać' : 'wstawać';
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Remove this task' }));
  expect(skipDialog()).toBeNull();
  expect(screen.getByText(second)).toBeDefined();
  expect(screen.queryByText(first)).toBeNull();
  expect(screen.getByText('2 of 2')).toBeDefined();
  const ops = vi.mocked(port.write).mock.calls.flatMap(([each]) => each);
  expect(ops.some((op) => op.path === removedPath('learner-1', 'L01'))).toBe(true);
  expect(ops.some(isSkipRecord)).toBe(false);
  expect(ops.some((op) => op.path === progressPath('learner-1', 'L01'))).toBe(false);
});

test('removing the last card shows the summary', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Remove this task' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByText('0 cards in 1 min')));
});

const removeInMore = async (user: UserEvent): Promise<void> => {
  await user.click(screen.getByRole('button', { name: 'More' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Remove this task' }));
};

test.skip('Remove this task in More after an answer moves to the next card and writes the mark with no skip record', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: twoVocabLesson }) });
  const user = await startSession(port);
  const first = screen.queryByText('wstawać') === null ? 'siadać' : 'wstawać';
  const second = first === 'wstawać' ? 'siadać' : 'wstawać';
  await user.type(field(), `${first === 'wstawać' ? 'get up' : 'sit down'}{Enter}`);
  await removeInMore(user);
  expect(screen.getByText(second)).toBeDefined();
  expect(screen.queryByText(first)).toBeNull();
  expect(screen.getByText('2 of 2')).toBeDefined();
  expect(field().value).toBe('');
  expect(screen.getAllByRole('listitem').map((station) => station.getAttribute('data-mark'))[0]).toBe('pass');
  const ops = vi.mocked(port.write).mock.calls.flatMap(([each]) => each);
  expect(ops.some((op) => op.path === removedPath('learner-1', 'L01'))).toBe(true);
  expect(ops.some(isSkipRecord)).toBe(false);
  expect(screen.getByText('Task removed. You can restore it in Profile.')).toBeDefined();
});

test.skip('a wrong answer removed in More does not come back and is left out of Redo wrong', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }));
  await user.type(field(), 'sleeps{Enter}');
  await removeInMore(user);
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(row('Passed').textContent).toBe('Passed0');
  expect(row('Again').textContent).toBe('Again1');
  expect(screen.queryByRole('button', { name: 'Redo wrong' })).toBeNull();
});

test.skip('removing the last answered card in More shows the summary', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  await user.type(field(), 'get up{Enter}');
  await removeInMore(user);
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(row('Passed').textContent).toBe('Passed1');
  expect(screen.getByText('Task removed. You can restore it in Profile.')).toBeDefined();
});

test('the skip dialog takes the line of the card', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }));
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByRole('dialog', { name: 'Skip this card?' }).getAttribute('data-line')).toBe('grammar');
});

test.skip('the report dialog takes the line of the card', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }));
  await user.type(field(), 'worked{Enter}');
  await user.click(screen.getByRole('button', { name: 'More' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Report an error' }));
  expect((await screen.findByRole('dialog', { name: 'Report an error' })).getAttribute('data-line')).toBe('grammar');
});

const reportedAnswer = async (given: string): Promise<unknown> => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  fireEvent.change(field(), { target: { value: given } });
  await user.type(field(), '{Enter}');
  await user.click(screen.getByRole('button', { name: 'More' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Report an error' }));
  const send = await screen.findByRole<HTMLButtonElement>('button', { name: 'Send report' });
  await waitFor(() => expect(send.disabled).toBe(false));
  await user.click(send);
  const report = vi
    .mocked(port.write)
    .mock.calls.flatMap(([ops]) => ops)
    .find((op) => op.path === reportPath('learner-1', 1));
  const answer = report?.fields.find((each) => each.path.join('.') === 'userAnswer')?.value;
  return answer?.kind === 'value' ? answer.value : undefined;
};

test.skip('a long answer is cut to 500 units with no half of a character outside the BMP', async () => {
  expect(await reportedAnswer(`${'x'.repeat(499)}\u{1F600}`)).toBe('x'.repeat(499));
});

test.skip('a long answer of 500 BMP units is sent whole', async () => {
  expect(await reportedAnswer('x'.repeat(500))).toBe('x'.repeat(500));
});

test('Escape closes the dialog and keeps the card', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  const writes = vi.mocked(port.write).mock.calls.length;
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.keyboard('{Escape}');
  expect(skipDialog()).toBeNull();
  expect(screen.getByText('wstawać')).toBeDefined();
  expect(screen.getByText('1 of 1')).toBeDefined();
  expect(vi.mocked(port.write).mock.calls.length).toBe(writes);
});

test('Cancel closes the dialog and keeps the card', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(skipDialog()).toBeNull();
  expect(screen.getByText('wstawać')).toBeDefined();
});

test('a choice card has Skip and no Hint', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: choiceLesson }) }));
  expect(screen.queryByRole('button', { name: 'Hint' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  expect(skipDialog()).not.toBeNull();
});

test.skip('Skip is gone after the verdict', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  expect(screen.getByRole('button', { name: 'Skip' })).toBeDefined();
  await user.type(field(), 'get up{Enter}');
  expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull();
});

const gapSummary = async (user: UserEvent): Promise<void> => {
  await user.type(field(), 'sleeps{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.type(field(), 'works{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
};

const row = (label: string): HTMLElement => screen.getByText(label).closest('li') as HTMLElement;

test.skip('the summary shows the passed and again counts and the red card list', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }));
  await gapSummary(user);
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(screen.getByText('2 cards in 1 min')).toBeDefined();
  const stations = within(screen.getByRole('list', { name: '2 of 2' })).getAllByRole('listitem');
  expect(stations.map((station) => station.getAttribute('data-mark'))).toEqual(['again', 'pass']);
  expect(row('Passed').textContent).toBe('Passed1');
  expect(row('Again').textContent).toBe('Again1');
  const card = screen.getByText('Card 1 · Fill the gap').closest('li') as HTMLElement;
  expect(card.textContent).toContain('She ___ in an office.');
  expect(screen.getByRole('button', { name: 'Redo wrong' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Done' })).toBeDefined();
  expect(nav()).toBeNull();
});

const mixedLesson = lessonOf('L01', 1, { items: [getUp], exercises: [works] });

test.skip('the summary sets the line of each red card on its row', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: mixedLesson }) }));
  const wrong = new Set<string>();
  for (let step = 0; step < 4; step += 1) {
    const shown = screen.queryByText('wstawać') === null ? 'works' : 'get up';
    await user.type(field(), `${wrong.has(shown) ? shown : 'stand'}{Enter}`);
    wrong.add(shown);
    await user.click(screen.getByRole('button', { name: 'Next' }));
  }
  expect(row('Again').textContent).toBe('Again2');
  const lineOf = (meta: RegExp): string | null => screen.getByText(meta).closest('li')?.getAttribute('data-line') ?? null;
  expect(lineOf(/· Translate$/)).toBe('items');
  expect(lineOf(/· Fill the gap$/)).toBe('grammar');
});

test('the summary has no skip row', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: twoVocabLesson }) }));
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Skip in this session' }));
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Skip in this session' }));
  expect(screen.getByText('0 cards in 1 min')).toBeDefined();
  expect(row('Passed').textContent).toBe('Passed0');
  expect(row('Again').textContent).toBe('Again0');
  expect(screen.queryByText(/skip/i)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Redo wrong' })).toBeNull();
});

const answerShown = async (user: UserEvent, wrongOnce: { done: boolean }): Promise<void> => {
  const shown = screen.queryByText('wstawać') === null ? 'sit down' : 'get up';
  const wrong = shown === 'get up' && !wrongOnce.done;
  if (wrong) wrongOnce.done = true;
  await user.type(field(), `${wrong ? 'stand' : shown}{Enter}`);
  await user.click(screen.getByRole('button', { name: 'Next' }));
};

test.skip('Redo wrong starts a session with the red cards only', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: twoVocabLesson }) });
  const user = await startSession(port);
  const wrongOnce = { done: false };
  for (let step = 0; step < 3; step += 1) await answerShown(user, wrongOnce);
  expect(row('Passed').textContent).toBe('Passed2');
  expect(row('Again').textContent).toBe('Again1');
  const before = summaries(port);
  await user.click(screen.getByRole('button', { name: 'Redo wrong' }));
  expect(screen.queryByRole('heading', { level: 1, name: 'Session done' })).toBeNull();
  expect(screen.getByText('wstawać')).toBeDefined();
  expect(screen.queryByText('siadać')).toBeNull();
  expect(screen.getByText('1 of 1')).toBeDefined();
  expect(nav()).toBeNull();
  expect(document.activeElement).toBe(field());
  await user.type(field(), 'get up{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('1 card in 1 min')).toBeDefined();
  expect(summaries(port)).toBe(before + 1);
});

test.skip('Redo wrong is hidden when no mark is red', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  await user.type(field(), 'get up{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('1 card in 1 min')).toBeDefined();
  expect(row('Again').textContent).toBe('Again0');
  expect(screen.queryByRole('button', { name: 'Redo wrong' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Done' })).toBeDefined();
});

test.skip('the summary head takes focus when the summary replaces the card', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  await user.type(field(), 'get up{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  const head = screen.getByText('1 card in 1 min');
  expect(document.activeElement).toBe(head);
  expect(head.tabIndex).toBe(-1);
});

test.skip('a skipped relearn copy does not come back in Redo wrong', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }));
  await user.type(field(), 'sleeps{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Skip in this session' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(row('Passed').textContent).toBe('Passed0');
  expect(row('Again').textContent).toBe('Again1');
  expect(screen.getByText('1 card in 1 min')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Redo wrong' })).toBeNull();
});

test.skip('a removed relearn copy does not come back in Redo wrong', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }));
  await user.type(field(), 'sleeps{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Remove this task' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(row('Passed').textContent).toBe('Passed0');
  expect(row('Again').textContent).toBe('Again1');
  expect(screen.queryByRole('button', { name: 'Redo wrong' })).toBeNull();
});

test.skip('Redo wrong after a StrictMode double mount ends each session once', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) });
  const user = await startSession(port, true);
  const before = summaries(port);
  await gapSummary(user);
  expect(summaries(port)).toBe(before + 1);
  await user.click(screen.getByRole('button', { name: 'Redo wrong' }));
  const redone = summaries(port);
  await user.type(field(), 'works{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(summaries(port)).toBe(redone + 1);
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(summaries(port)).toBe(redone + 1);
});

test.skip('the session stays active across Redo wrong', async () => {
  const sessionEnded = vi.fn();
  const update: ReloadNoticeProps = {
    updater: { onWaiting: vi.fn(), accept: vi.fn(), sessionEnded },
    setSessionActive: vi.fn(),
  };
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }), false, update);
  sessionEnded.mockClear();
  await gapSummary(user);
  await user.click(screen.getByRole('button', { name: 'Redo wrong' }));
  expect(field()).toBeDefined();
  expect(sessionEnded).not.toHaveBeenCalled();
  await user.type(field(), 'works{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(sessionEnded).toHaveBeenCalledTimes(1);
});

test.skip('the session stays active on the summary', async () => {
  const sessionEnded = vi.fn();
  const update: ReloadNoticeProps = {
    updater: { onWaiting: vi.fn(), accept: vi.fn(), sessionEnded },
    setSessionActive: vi.fn(),
  };
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }), false, update);
  sessionEnded.mockClear();
  await user.type(field(), 'get up{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(sessionEnded).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(sessionEnded).toHaveBeenCalledTimes(1);
});

test.skip('one answer then End counts one quick session', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  await user.type(field(), 'get up{Enter}');
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(telemetryTotal(port, 'sessions.quick')).toBe(1);
});

test('skips to the last card count no session', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await user.click(screen.getByRole('button', { name: 'Skip in this session' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(sessionFields(port)).toBe(0);
});

test('End before any answer counts no session', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(sessionFields(port)).toBe(0);
});

test.skip('answering every card and Done count the session once', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  await user.type(field(), 'get up{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(telemetryTotal(port, 'sessions.quick')).toBe(1);
  expect(sessionFields(port)).toBe(1);
});

test.skip('a route change after one answer counts no session', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) });
  const user = await startSession(port);
  await user.type(field(), 'get up{Enter}');
  act(() => {
    location.hash = '#/library';
  });
  await waitFor(() => expect(nav()).not.toBeNull());
  expect(sessionFields(port)).toBe(0);
});

test.skip('a redo round counts one redo session', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) });
  const user = await startSession(port);
  await gapSummary(user);
  await user.click(screen.getByRole('button', { name: 'Redo wrong' }));
  await user.type(field(), 'works{Enter}');
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(telemetryTotal(port, 'sessions.quick')).toBe(1);
  expect(telemetryTotal(port, 'sessions.redo')).toBe(1);
});

test.skip('each Hint tap counts one first-letters hint', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) });
  const user = await startSession(port);
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  await user.type(field(), 'have lived{Enter}');
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(telemetryTotal(port, 'hints.l1')).toBe(2);
});

const livedToo: Exercise = { ...lived, id: 'e7', sentence: 'We ___ here for years.' };
const twoLivedLesson = lessonOf('L01', 1, { exercises: [lived, livedToo] });
const bang: Exercise = { ...works, id: 'e8', sentence: 'Say it ___', answer: '!', accept: ['!'] };
const bangLesson = lessonOf('L01', 1, { exercises: [bang] });

const fakeModel = (request: (data: unknown) => Promise<{ data: unknown }>): { port: ModelPort; request: ReturnType<typeof vi.fn> } => {
  const fn = vi.fn(request);
  return { port: { callable: vi.fn(() => fn) }, request: fn };
};

const described = (hint: string): ReturnType<typeof fakeModel> => fakeModel(() => Promise.resolve({ data: { hint } }));

const deferred = <T,>(): { promise: Promise<T>; resolve: (value: T) => void } => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const throughLetters = async (user: UserEvent, steps = 3): Promise<void> => {
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  for (let step = 1; step < steps; step += 1) await user.click(screen.getByRole('button', { name: 'Next letter' }));
};

const describeButton = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Describe' });

const iDontKnow = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: "I don't know" });

const waitOutGiveUpGuard = (): void => {
  if (!vi.isFakeTimers()) vi.useFakeTimers({ toFake: ['Date'] });
  vi.advanceTimersByTime(1000);
};

const statusTexts = (): string[] => screen.getAllByRole('status').map((region) => region.textContent ?? '');

test.skip('Describe follows the last letter step, sends the card and shows the hint under Description', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) });
  const model = described('Something about living in a place.');
  const user = await startSession(port, false, undefined, model.port);
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  expect(screen.queryByRole('button', { name: 'Describe' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  await user.click(describeButton());
  expect(await screen.findByText('Something about living in a place.')).toBeDefined();
  expect(screen.getByText('Description')).toBeDefined();
  expect(iDontKnow().getAttribute('aria-disabled')).toBeNull();
  expect(model.request).toHaveBeenCalledTimes(1);
  expect(model.request).toHaveBeenCalledWith({ card: { type: 'gap', prompt: 'They ___ here for years.', answer: 'have lived' } });
  await user.type(field(), 'have lived{Enter}');
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(telemetryTotal(port, 'hints.l2')).toBe(1);
});

test('the loading text shows while the request is pending and Describe is disabled', async () => {
  const pending = deferred<{ data: unknown }>();
  const user = await startSession(
    fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }),
    false,
    undefined,
    fakeModel(() => pending.promise).port,
  );
  await throughLetters(user);
  await user.click(describeButton());
  expect(screen.getByText('Writing a description…')).toBeDefined();
  expect(describeButton().getAttribute('aria-disabled')).toBe('true');
  await act(async () => pending.resolve({ data: { hint: 'Done.' } }));
  expect(screen.getByText('Done.')).toBeDefined();
});

test.skip('a correct answer after a shown Describe shows Correct after hints', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: fixLesson }) }), false, undefined, described('Reorder it.').port);
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.click(describeButton());
  await screen.findByText('Reorder it.');
  await user.type(field(), 'I often go there.{Enter}');
  expect(screen.getByRole('region', { name: 'Correct after hints' })).toBeDefined();
});

test.skip('a redo round shows the cached hint with no second request and counts it', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) });
  const model = described('Cached text.');
  const user = await startSession(port, false, undefined, model.port);
  await throughLetters(user);
  await user.click(describeButton());
  await screen.findByText('Cached text.');
  await user.type(field(), 'wrong{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.type(field(), 'have lived{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByRole('button', { name: 'Redo wrong' }));
  await throughLetters(user);
  await user.click(describeButton());
  expect(screen.getByText('Cached text.')).toBeDefined();
  expect(model.request).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(telemetryTotal(port, 'hints.l2')).toBe(2);
});

test.skip('a rejected call shows the failed text, ends the ladder and keeps the letter-step outcome', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: fixLesson }) });
  const model = fakeModel(() => Promise.reject(new FunctionsError('internal', 'x')));
  const user = await startSession(port, false, undefined, model.port);
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.click(describeButton());
  expect(await screen.findByText('No description this time.')).toBeDefined();
  expect(statusTexts().some((text) => text.includes('No description this time.'))).toBe(true);
  expect(iDontKnow().getAttribute('aria-disabled')).toBeNull();
  await user.type(field(), 'I often go there.{Enter}');
  expect(screen.getByRole('region', { name: 'Correct with first letters' })).toBeDefined();
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(telemetryTotal(port, 'hints.l2')).toBe(0);
});

test.skip('a failed Describe is not cached, so a redo round asks again', async () => {
  let calls = 0;
  const model = fakeModel(() =>
    calls++ === 0 ? Promise.reject(new FunctionsError('internal', 'x')) : Promise.resolve({ data: { hint: 'Second try.' } }),
  );
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }), false, undefined, model.port);
  await throughLetters(user);
  await user.click(describeButton());
  await screen.findByText('No description this time.');
  await user.type(field(), 'wrong{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.type(field(), 'have lived{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByRole('button', { name: 'Redo wrong' }));
  await throughLetters(user);
  await user.click(describeButton());
  expect(await screen.findByText('Second try.')).toBeDefined();
  expect(model.request).toHaveBeenCalledTimes(2);
});

test.skip('a relearned card after a failed Describe offers I do not know in the same round and sends no second request', async () => {
  const model = fakeModel(() => Promise.reject(new FunctionsError('internal', 'x')));
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }), false, undefined, model.port);
  await throughLetters(user);
  await user.click(describeButton());
  await screen.findByText('No description this time.');
  await user.type(field(), 'wrong{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await throughLetters(user);
  expect(screen.queryByRole('button', { name: 'Describe' })).toBeNull();
  expect(iDontKnow().getAttribute('aria-disabled')).toBeNull();
  expect(model.request).toHaveBeenCalledTimes(1);
});

test.skip('a relearned card whose first Describe is still pending sends no second request', async () => {
  const pending = deferred<{ data: unknown }>();
  const model = fakeModel(() => pending.promise);
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }), false, undefined, model.port);
  await throughLetters(user);
  await user.click(describeButton());
  await user.type(field(), 'wrong{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await throughLetters(user);
  expect(screen.queryByRole('button', { name: 'Describe' })).toBeNull();
  expect(iDontKnow().getAttribute('aria-disabled')).toBeNull();
  expect(model.request).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve({ data: { hint: 'Late text.' } }));
  expect(describeButton().getAttribute('aria-disabled')).toBeNull();
});

test('the used note does not show while a description is loading', async () => {
  const pending = deferred<{ data: unknown }>();
  const user = await startSession(
    fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }),
    false,
    undefined,
    fakeModel(() => pending.promise).port,
  );
  await throughLetters(user);
  await user.click(describeButton());
  expect(screen.getByText('Writing a description…')).toBeDefined();
  expect(screen.queryByText('Letter hints are used up.')).toBeNull();
});

test('the description fills a status region that exists before the Describe tap', async () => {
  const pending = deferred<{ data: unknown }>();
  const user = await startSession(
    fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }),
    false,
    undefined,
    fakeModel(() => pending.promise).port,
  );
  const regions = screen.getAllByRole('status');
  await throughLetters(user);
  await user.click(describeButton());
  expect(regions.some((region) => region.textContent?.includes('Writing a description…'))).toBe(true);
});

test('Describe is busy while the description loads', async () => {
  const pending = deferred<{ data: unknown }>();
  const user = await startSession(
    fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }),
    false,
    undefined,
    fakeModel(() => pending.promise).port,
  );
  await throughLetters(user);
  expect(describeButton().getAttribute('aria-busy')).toBeNull();
  await user.click(describeButton());
  expect(describeButton().getAttribute('aria-busy')).toBe('true');
  await act(async () => pending.resolve({ data: { hint: 'Done.' } }));
  expect(iDontKnow().getAttribute('aria-busy')).toBeNull();
});

test('the loading text and the arrived hint fill the same status region', async () => {
  const pending = deferred<{ data: unknown }>();
  const user = await startSession(
    fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }),
    false,
    undefined,
    fakeModel(() => pending.promise).port,
  );
  await throughLetters(user);
  await user.click(describeButton());
  const region = screen.getAllByRole('status').find((status) => status.textContent?.includes('Writing a description…'));
  expect(region).toBeDefined();
  await act(async () => pending.resolve({ data: { hint: 'Arrived text.' } }));
  expect(region?.textContent).toContain('Arrived text.');
  expect(statusTexts().some((text) => text.includes('Arrived text.'))).toBe(true);
});

test('offline after the letter steps offers no Describe and says why', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const model = described('Never.');
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }), false, undefined, model.port);
  await throughLetters(user);
  expect(screen.queryByRole('button', { name: 'Describe' })).toBeNull();
  expect(screen.getByText('Describe needs a connection.')).toBeDefined();
  expect(iDontKnow().getAttribute('aria-disabled')).toBeNull();
  expect(model.request).not.toHaveBeenCalled();
});

test.skip('a refusal without a retry time turns Describe off for the next card too', async () => {
  const model = fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x')));
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: twoLivedLesson }) }), false, undefined, model.port);
  await throughLetters(user);
  await user.click(describeButton());
  expect(await screen.findByText('Describe is off until you reopen the app.')).toBeDefined();
  expect(screen.queryByText('No description this time.')).toBeNull();
  expect(iDontKnow().getAttribute('aria-disabled')).toBeNull();
  await user.type(field(), 'have lived{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await throughLetters(user);
  expect(screen.queryByRole('button', { name: 'Describe' })).toBeNull();
  expect(screen.getByText('Describe is off until you reopen the app.')).toBeDefined();
  expect(model.request).toHaveBeenCalledTimes(1);
});

test('a refusal with a retry time shows the local time and keeps the focus on Describe, which is off', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.UTC(2026, 11, 2, 12, 0, 0));
  const retryAt = Date.UTC(2026, 11, 2, 13, 0, 0);
  const model = fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x', { retryAt })));
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }), false, undefined, model.port);
  await throughLetters(user);
  const button = describeButton();
  await user.click(button);
  const note = await screen.findByText('Describe is back at 14:00.');
  expect(statusTexts()).toContain('Describe is back at 14:00.');
  expect(screen.queryByText('No description this time.')).toBeNull();
  expect(describeButton()).toBe(button);
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
  expect(note.id).not.toBe('');
  expect(button.getAttribute('aria-describedby')).toBe(note.id);
});

test.skip('Next during loading leaves the next card clean and caches the late result for the first', async () => {
  const pending = deferred<{ data: unknown }>();
  const model = fakeModel(() => pending.promise);
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: twoLivedLesson }) }), false, undefined, model.port);
  await throughLetters(user);
  await user.click(describeButton());
  await user.type(field(), 'wrong{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await act(async () => pending.resolve({ data: { hint: 'Late text.' } }));
  expect(screen.queryByText('Late text.')).toBeNull();
  expect(screen.queryByText('Description')).toBeNull();
  await user.type(field(), 'have lived{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await throughLetters(user);
  await user.click(describeButton());
  expect(screen.getByText('Late text.')).toBeDefined();
  expect(model.request).toHaveBeenCalledTimes(1);
});

const hideTab = (): void => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
};

const lateResult = async (
  open: (user: UserEvent) => Promise<void>,
  lesson: LessonDoc = livedLesson,
  warm?: (user: UserEvent) => Promise<void>,
): Promise<LearnerPort> => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: lesson }) });
  const pending = deferred<{ data: unknown }>();
  const user = await startSession(port, false, undefined, fakeModel(() => pending.promise).port);
  await warm?.(user);
  await throughLetters(user);
  await user.click(describeButton());
  await open(user);
  await act(async () => pending.resolve({ data: { hint: 'Late text.' } }));
  hideTab();
  return port;
};

test.skip('a result that arrives after the answer counts no hint', async () => {
  const port = await lateResult(async (user) => {
    await user.type(field(), 'have lived{Enter}');
  });
  expect(screen.queryByText('Late text.')).toBeNull();
  expect(telemetryTotal(port, 'hints.l2')).toBe(0);
});

test.skip('a result that arrives after Next counts no hint', async () => {
  const port = await lateResult(async (user) => {
    await user.type(field(), 'wrong{Enter}');
    await user.click(screen.getByRole('button', { name: 'Next' }));
  });
  expect(screen.queryByText('Late text.')).toBeNull();
  expect(telemetryTotal(port, 'hints.l2')).toBe(0);
});

test.skip('a result that arrives after End counts no hint', async () => {
  const port = await lateResult(
    async (user) => {
      await user.click(screen.getByRole('button', { name: 'End' }));
    },
    twoLivedLesson,
    async (user) => {
      await user.type(field(), 'have lived{Enter}');
      await user.click(screen.getByRole('button', { name: 'Next' }));
    },
  );
  expect(screen.getByRole('heading', { level: 1, name: 'Training' })).toBeDefined();
  expect(telemetryTotal(port, 'hints.l2')).toBe(0);
});

test('a result that arrives after the skip of the last card counts no hint', async () => {
  const port = await lateResult(async (user) => {
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    await user.click(screen.getByRole('button', { name: 'Skip in this session' }));
  });
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(telemetryTotal(port, 'hints.l2')).toBe(0);
});

test('a choice card offers no hint button with a model', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: choiceLesson }) }), false, undefined, described('x').port);
  expect(screen.queryByRole('button', { name: /Hint|Describe/ })).toBeNull();
});

test('a typed card with no letters reads Hint and its first tap sends the Describe request', async () => {
  expect(hintLadder('gap', '!', exerciseKey('L01', 'e8'))).toEqual([]);
  const model = described('Say it loudly.');
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: bangLesson }) }), false, undefined, model.port);
  const first = screen.getByRole<HTMLButtonElement>('button', { name: 'Hint' });
  expect(first.getAttribute('aria-disabled')).toBeNull();
  await user.click(first);
  expect(await screen.findByText('Say it loudly.')).toBeDefined();
  expect(model.request).toHaveBeenCalledTimes(1);
  expect(iDontKnow().getAttribute('aria-disabled')).toBeNull();
});

const translateAsk: Exercise = {
  id: 'e9',
  type: 'translate',
  prompt: 'Translate into English.',
  explain: 'Present simple.',
  native: 'Say that your office is your home.',
  answer: 'I work from home.',
  accept: ['I work from home.'],
};
const translateLesson = lessonOf('L01', 1, { exercises: [translateAsk] });

test('a translate card takes the translations line and the translate title', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: translateLesson }) }), false, undefined, described('x').port);
  expect(screen.getByRole('heading', { level: 1, name: 'Translate the sentence' })).toBeDefined();
  expect(screen.getByRole('banner').getAttribute('data-line')).toBe('translations');
  expect(screen.getByText('Say that your office is your home.')).toBeDefined();
  expect(screen.getByRole('list').getAttribute('data-line')).toBe('translations');
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByRole('dialog', { name: 'Skip this card?' }).getAttribute('data-line')).toBe('translations');
});

test.skip('a translate card is graded locally against its accepted answers', async () => {
  const model = described('x');
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: translateLesson }) }), false, undefined, model.port);
  await user.type(field(), 'I work from home.{Enter}');
  expect(screen.getByRole('region', { name: 'Correct' })).toBeDefined();
  expect(model.request).not.toHaveBeenCalled();
});

test.skip('the summary lists a translate card on the translations line', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: translateLesson }) }), false, undefined, checked(wrongCheck).port);
  await user.type(field(), 'nothing{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.type(field(), 'nothing{Enter}');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  const meta = screen.getByText(/· Translate the sentence$/);
  expect(meta.closest('li')?.getAttribute('data-line')).toBe('translations');
});

test.skip('a summary that starts with a translate card takes the grammar line for its frame, session line and buttons', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: translateLesson }) }), false, undefined, checked(wrongCheck).port);
  await user.type(field(), 'nothing{Enter}');
  await user.click(nextButton());
  await user.type(field(), 'nothing{Enter}');
  await user.click(nextButton());
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(screen.getByRole('banner').getAttribute('data-line')).toBe('grammar');
  expect(screen.getByRole('list', { name: '2 of 2' }).getAttribute('data-line')).toBe('grammar');
  expect(screen.getByRole('button', { name: 'Redo wrong' }).parentElement?.getAttribute('data-line')).toBe('grammar');
  expect(
    screen
      .getByText(/· Translate the sentence$/)
      .closest('li')
      ?.getAttribute('data-line'),
  ).toBe('translations');
});

const acceptableCheck: ModelCheck = {
  verdict: 'acceptable',
  explanation: 'It works, but it sounds formal.',
  corrected: 'She is working in an office.',
};
const wrongCheck: ModelCheck = { verdict: 'wrong', explanation: 'The tense is wrong.', corrected: 'She works in an office.' };

const checkModel = (check: (data: unknown) => Promise<{ data: unknown }>): { port: ModelPort; request: ReturnType<typeof vi.fn> } => {
  const request = vi.fn(check);
  const hint = vi.fn(() => Promise.reject(new FunctionsError('resource-exhausted', 'x')));
  return { port: { callable: vi.fn((name: string) => (name === 'check' ? request : hint)) }, request };
};

const checked = (result: ModelCheck): ReturnType<typeof checkModel> => checkModel(() => Promise.resolve({ data: result }));

const askButton = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Is my version OK too?' });
const noAsk = (): HTMLElement | null => screen.queryByRole('button', { name: 'Is my version OK too?' });
const countButton = (): HTMLElement | null => screen.queryByRole('button', { name: 'Count my answer' });
const nextButton = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Next' });

const progressWrites = (port: LearnerPort): number =>
  vi.mocked(port.write).mock.calls.filter(([ops]) => ops.some((op) => op.path === progressPath('learner-1', 'L01'))).length;

const worksAlt: Exercise = { ...works, id: 'e10', alt: ['does work'] };
const worksAltLesson = lessonOf('L01', 1, { exercises: [worksAlt] });
const translateToo: Exercise = { ...translateAsk, id: 'e11', native: 'Say that you do your job at home.' };
const twoTranslateLesson = lessonOf('L01', 1, { exercises: [translateAsk, translateToo] });
const gapTranslateLesson = lessonOf('L01', 1, { exercises: [works, translateAsk] });

const setOnline = (online: boolean): void => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
};

const answerCard = async (
  lesson: LessonDoc,
  given: string,
  model: ModelPort = checked(acceptableCheck).port,
  offline = false,
): Promise<UserEvent> => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: lesson }) }), false, undefined, model);
  if (offline) setOnline(false);
  await user.type(field(), `${given}{Enter}`);
  return user;
};

test.skip('Ask shows after a wrong answer of a typed card', async () => {
  await answerCard(gapLesson, 'sleeps');
  expect(screen.getByRole('region', { name: 'Not quite' })).toBeDefined();
  expect(askButton().disabled).toBe(false);
});

test.skip('Ask shows after an alternative answer of a typed card', async () => {
  await answerCard(worksAltLesson, 'does work');
  expect(screen.getByRole('region', { name: 'Also correct' })).toBeDefined();
  expect(askButton().disabled).toBe(false);
});

test.skip('Ask never shows for a correct answer, a typo, a correct answer after hints or a choice card', async () => {
  await answerCard(gapLesson, 'works');
  expect(noAsk()).toBeNull();
  cleanup();
  await answerCard(gapLesson, 'worka');
  expect(screen.getByRole('region', { name: 'Almost: check the spelling' })).toBeDefined();
  expect(noAsk()).toBeNull();
  cleanup();
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }), false, undefined, checked(acceptableCheck).port);
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.type(field(), 'works{Enter}');
  expect(screen.getByRole('region', { name: 'Correct with first letters' })).toBeDefined();
  expect(noAsk()).toBeNull();
  cleanup();
  const choice = await startSession(
    fakeLearner({ status: 'fresh', data: data({ L01: choiceLesson }) }),
    false,
    undefined,
    checked(acceptableCheck).port,
  );
  await choice.click(screen.getByRole('button', { name: 'comes' }));
  expect(screen.getByRole('region', { name: 'Not quite' })).toBeDefined();
  expect(noAsk()).toBeNull();
});

test.skip('Ask sends the card, the answer, the local verdict and the profile', async () => {
  const model = checked(acceptableCheck);
  const user = await answerCard(gapLesson, 'is working', model.port);
  await user.click(askButton());
  expect(model.request).toHaveBeenCalledWith({
    card: { type: 'gap', prompt: 'She ___ in an office.', answer: 'works', accept: ['works'], given: 'is working', verdict: 'wrong' },
    profile: { nativeLanguage: 'pl', level: 'B1' },
  });
});

test.skip('the relearn copy of a card is a new answer with its own Ask', async () => {
  const model = checked(wrongCheck);
  const user = await answerCard(gapLesson, 'sleeps', model.port);
  await user.click(askButton());
  expect(await screen.findByText('Claude: not correct')).toBeDefined();
  await user.click(nextButton());
  await user.type(field(), 'sleeps{Enter}');
  expect(screen.queryByText('Claude: not correct')).toBeNull();
  await user.click(askButton());
  expect(await screen.findByText('Claude: not correct')).toBeDefined();
  expect(model.request).toHaveBeenCalledTimes(2);
});

test.skip('the relearn copy of a translate card gets its own automatic check', async () => {
  const model = checked(wrongCheck);
  const user = await answerCard(translateLesson, 'I home.', model.port);
  expect(await screen.findByText('Claude: not correct')).toBeDefined();
  await user.click(nextButton());
  await user.type(field(), 'I home.{Enter}');
  expect(await screen.findByText('Claude: not correct')).toBeDefined();
  expect(model.request).toHaveBeenCalledTimes(2);
});

test.skip('Ask stays in its place, disabled and busy while its check loads, and hides when the check ends', async () => {
  const pending = deferred<{ data: unknown }>();
  const model = checkModel(() => pending.promise);
  const user = await answerCard(gapLesson, 'sleeps', model.port);
  const ask = askButton();
  await user.click(ask);
  expect(askButton()).toBe(ask);
  expect(ask.disabled).toBe(true);
  expect(ask.getAttribute('aria-busy')).toBe('true');
  expect(ask.querySelector(`.${spinner}`)).not.toBeNull();
  expect(screen.getByText('Claude is checking your answer…')).toBeDefined();
  await user.click(ask);
  expect(screen.getByText('1 of 2')).toBeDefined();
  await act(async () => pending.resolve({ data: wrongCheck }));
  expect(noAsk()).toBeNull();
  expect(model.request).toHaveBeenCalledTimes(1);
});

test.skip('the automatic check of a translate card is its one check and it offers no Ask', async () => {
  const model = checked(acceptableCheck);
  await answerCard(translateLesson, 'I am working at home.', model.port);
  expect(await screen.findByText('Claude: correct, but less natural')).toBeDefined();
  expect(noAsk()).toBeNull();
  expect(model.request).toHaveBeenCalledTimes(1);
});

test.skip('a refusal is not a check, so Ask shows again when the status is on', async () => {
  let calls = 0;
  const model = checkModel(() =>
    calls++ === 0
      ? Promise.reject(new FunctionsError('resource-exhausted', 'x', { retryAt: Date.now() + 200 }))
      : Promise.resolve({ data: wrongCheck }),
  );
  const user = await answerCard(gapLesson, 'sleeps', model.port);
  await user.click(askButton());
  await waitFor(() => expect(askButton().disabled).toBe(true));
  expect(screen.queryByText('Claude is checking your answer…')).toBeNull();
  await waitFor(() => expect(askButton().disabled).toBe(false), { timeout: 2000 });
  await user.click(askButton());
  expect(await screen.findByText('Claude: not correct')).toBeDefined();
  expect(model.request).toHaveBeenCalledTimes(2);
});

test.skip('a translate answer given offline gets its check once the status is on', async () => {
  const model = checked(acceptableCheck);
  await answerCard(translateLesson, 'I am working at home.', model.port, true);
  expect(screen.getByText('The answer check needs a connection.')).toBeDefined();
  expect(model.request).not.toHaveBeenCalled();
  setOnline(true);
  expect(await screen.findByText('Claude: correct, but less natural')).toBeDefined();
  expect(model.request).toHaveBeenCalledTimes(1);
});

test.skip('a translate answer given during the wait gets its check once the status is on', async () => {
  let calls = 0;
  const model = checkModel(() =>
    calls++ === 0
      ? Promise.reject(new FunctionsError('resource-exhausted', 'x', { retryAt: Date.now() + 200 }))
      : Promise.resolve({ data: acceptableCheck }),
  );
  await answerCard(translateLesson, 'I am working at home.', model.port);
  expect(await screen.findByText(/^The answer check is back at /)).toBeDefined();
  expect(await screen.findByText('Claude: correct, but less natural', undefined, { timeout: 2000 })).toBeDefined();
  expect(model.request).toHaveBeenCalledTimes(2);
});

test.skip('a failed check shows failed and allows no retry on that answer', async () => {
  const model = checkModel(() => Promise.reject(new FunctionsError('internal', 'x')));
  const user = await answerCard(gapLesson, 'sleeps', model.port);
  await user.click(askButton());
  expect(await screen.findByText('No answer check this time.')).toBeDefined();
  expect(noAsk()).toBeNull();
  expect(model.request).toHaveBeenCalledTimes(1);
});

test.skip('a translate answer with a typo gets the automatic check with its local verdict', async () => {
  const usually: Exercise = { ...translateAsk, id: 'e12', answer: 'I usually work from home.', accept: ['I usually work from home.'] };
  const model = checked(acceptableCheck);
  await answerCard(lessonOf('L01', 1, { exercises: [usually] }), 'I usualy work from home.', model.port);
  expect(screen.getByRole('region', { name: 'Almost: check the spelling' })).toBeDefined();
  await screen.findByText('Claude: correct, but less natural');
  expect(model.request).toHaveBeenCalledWith(
    expect.objectContaining({ card: expect.objectContaining({ given: 'I usualy work from home.', verdict: 'typo' }) }),
  );
});

test.skip('a failed automatic check of a translate card offers Ask once', async () => {
  const model = checkModel(() => Promise.reject(new FunctionsError('internal', 'x')));
  await answerCard(translateLesson, 'I home.', model.port);
  expect(await screen.findByText('No answer check this time.')).toBeDefined();
  expect(model.request).toHaveBeenCalledTimes(1);
  expect(askButton().disabled).toBe(false);
});

test.skip('Ask after a failed automatic check of a translate card shows the Claude verdict', async () => {
  let calls = 0;
  const model = checkModel(() => (calls++ === 0 ? Promise.reject(new FunctionsError('internal', 'x')) : Promise.resolve({ data: wrongCheck })));
  const user = await answerCard(translateLesson, 'I home.', model.port);
  await screen.findByText('No answer check this time.');
  await user.click(askButton());
  expect(await screen.findByText('Claude: not correct')).toBeDefined();
  expect(noAsk()).toBeNull();
  expect(model.request).toHaveBeenCalledTimes(2);
});

test.skip('a failed Ask after a failed automatic check of a translate card gets no retry', async () => {
  const model = checkModel(() => Promise.reject(new FunctionsError('internal', 'x')));
  const user = await answerCard(translateLesson, 'I home.', model.port);
  await screen.findByText('No answer check this time.');
  await user.click(askButton());
  await waitFor(() => expect(model.request).toHaveBeenCalledTimes(2));
  expect(await screen.findByText('No answer check this time.')).toBeDefined();
  expect(noAsk()).toBeNull();
  expect(model.request).toHaveBeenCalledTimes(2);
});

test.skip('Ask on a translate card stays in its place, disabled and busy while its check loads', async () => {
  let calls = 0;
  const pending = deferred<{ data: unknown }>();
  const model = checkModel(() => (calls++ === 0 ? Promise.reject(new FunctionsError('internal', 'x')) : pending.promise));
  const user = await answerCard(translateLesson, 'I home.', model.port);
  await screen.findByText('No answer check this time.');
  const ask = askButton();
  await user.click(ask);
  expect(askButton()).toBe(ask);
  expect(ask.disabled).toBe(true);
  expect(ask.getAttribute('aria-busy')).toBe('true');
  expect(ask.querySelector(`.${spinner}`)).not.toBeNull();
  await act(async () => pending.resolve({ data: wrongCheck }));
  expect(await screen.findByText('Claude: not correct')).toBeDefined();
  expect(noAsk()).toBeNull();
});

test.skip('a wait refusal of the Ask on a translate card leaves the Ask unused', async () => {
  let calls = 0;
  const model = checkModel(() => {
    calls += 1;
    if (calls === 2) return Promise.reject(new FunctionsError('resource-exhausted', 'x', { retryAt: Date.now() + 200 }));
    return Promise.reject(new FunctionsError('internal', 'x'));
  });
  const user = await answerCard(translateLesson, 'I home.', model.port);
  await screen.findByText('No answer check this time.');
  await user.click(askButton());
  await waitFor(() => expect(calls).toBe(3), { timeout: 2000 });
  await waitFor(() => expect(askButton().disabled).toBe(false), { timeout: 2000 });
  await user.click(askButton());
  await waitFor(() => expect(calls).toBe(4));
  await waitFor(() => expect(noAsk()).toBeNull());
  expect(calls).toBe(4);
});

test.skip('a correct translate answer offers no Ask', async () => {
  const model = checkModel(() => Promise.reject(new FunctionsError('internal', 'x')));
  await answerCard(translateLesson, 'I work from home.', model.port);
  expect(noAsk()).toBeNull();
  expect(model.request).not.toHaveBeenCalled();
});

test.skip('offline hides Ask with a note', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await answerCard(gapLesson, 'sleeps');
  expect(noAsk()).toBeNull();
  expect(screen.getByText('The answer check needs a connection.')).toBeDefined();
});

test.skip('model features off hide Ask with a note', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }));
  await user.type(field(), 'sleeps{Enter}');
  expect(noAsk()).toBeNull();
  expect(screen.getByText('The answer check is off until you reopen the app.')).toBeDefined();
});

test.skip('a wait disables Ask with the note of its time', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.UTC(2026, 11, 2, 12, 0, 0));
  const retryAt = Date.UTC(2026, 11, 2, 13, 0, 0);
  const model = checkModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x', { retryAt })));
  const user = await answerCard(gapLesson, 'sleeps', model.port);
  await user.click(askButton());
  const note = await screen.findByText('The answer check is back at 14:00.');
  expect(askButton().disabled).toBe(true);
  expect(document.activeElement).toBe(nextButton());
  expect(askButton().getAttribute('aria-describedby')).toBe(note.id);
});

test.skip('the model verdict never changes the outcome, the marks, the tally or a write', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) });
  const user = await startSession(port, false, undefined, checked({ verdict: 'correct', explanation: 'Fine.', corrected: 'sleeps' }).port);
  await user.type(field(), 'sleeps{Enter}');
  const writes = vi.mocked(port.write).mock.calls.length;
  await user.click(askButton());
  expect(await screen.findByText('Claude: correct')).toBeDefined();
  expect(screen.getByRole('region', { name: 'Not quite' })).toBeDefined();
  expect(screen.getByText('1 of 2')).toBeDefined();
  expect(vi.mocked(port.write).mock.calls.length).toBe(writes);
  await user.click(nextButton());
  await user.type(field(), 'works{Enter}');
  await user.click(nextButton());
  expect(screen.getByText('Again').parentElement?.textContent).toContain('1');
});

test.skip('Count my answer is the primary on the first row, Next sits under it and keeps the focus', async () => {
  const user = await answerCard(gapLesson, 'is working');
  await user.click(askButton());
  expect(document.activeElement).toBe(nextButton());
  const count = await screen.findByRole<HTMLButtonElement>('button', { name: 'Count my answer' });
  const next = nextButton();
  expect(count.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(count.className).toBe(styles.action);
  expect(next.className).toBe(styles.secondRow);
  expect(document.activeElement).toBe(next);
  await user.keyboard('{Enter}');
  expect(screen.getByText('2 of 2')).toBeDefined();
});

test.skip('Next keeps the focus while the check result arrives', async () => {
  const pending = deferred<{ data: unknown }>();
  const model = checkModel(() => pending.promise);
  await answerCard(translateLesson, 'I am working at home.', model.port);
  expect(document.activeElement).toBe(nextButton());
  await act(async () => pending.resolve({ data: acceptableCheck }));
  expect(countButton()).not.toBeNull();
  expect(document.activeElement).toBe(nextButton());
});

test.skip('Count my answer does not show when the model verdict is wrong', async () => {
  const user = await answerCard(gapLesson, 'sleeps', checked(wrongCheck).port);
  await user.click(askButton());
  await screen.findByText('Claude: not correct');
  expect(countButton()).toBeNull();
});

test.skip('Count my answer does not show after an alternative answer', async () => {
  const user = await answerCard(worksAltLesson, 'does work', checked({ verdict: 'correct', explanation: 'Fine.', corrected: 'does work' }).port);
  await user.click(askButton());
  await screen.findByText('Claude: correct');
  expect(countButton()).toBeNull();
});

test.skip('Count my answer does not show after a hinted wrong answer', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }), false, undefined, checked(acceptableCheck).port);
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.type(field(), 'is working{Enter}');
  await user.click(askButton());
  await screen.findByText('Claude: correct, but less natural');
  expect(countButton()).toBeNull();
});

test.skip('a hinted wrong answer that Claude accepts shows why it cannot be counted', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }), false, undefined, checked(acceptableCheck).port);
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.type(field(), 'is working{Enter}');
  await user.click(askButton());
  const sentence = await screen.findByText("An answer after a hint can't be counted.");
  expect(sentence.closest('[role="status"]')).not.toBeNull();
  expect(countButton()).toBeNull();
});

test.skip('a hinted wrong translate answer that Claude accepts shows why it cannot be counted', async () => {
  const user = await startSession(
    fakeLearner({ status: 'fresh', data: data({ L01: translateLesson }) }),
    false,
    undefined,
    checked(acceptableCheck).port,
  );
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.type(field(), 'I home.{Enter}');
  await screen.findByText("An answer after a hint can't be counted.");
  expect(countButton()).toBeNull();
});

test.skip('a hinted wrong answer that Claude rejects shows no counting sentence', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }), false, undefined, checked(wrongCheck).port);
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  await user.type(field(), 'is working{Enter}');
  await user.click(askButton());
  await screen.findByText('Claude: not correct');
  expect(screen.queryByText("An answer after a hint can't be counted.")).toBeNull();
});

test.skip('the check box holds the state sentence of a translate card', async () => {
  await answerCard(translateLesson, 'I home.', checked(acceptableCheck).port, true);
  const sentence = screen.getByText('The answer check needs a connection.');
  const box = sentence.closest('[role="status"]') as HTMLElement;
  expect(box.closest('section')).toBe(screen.getByRole('region', { name: 'Not quite' }));
  expect(noAsk()).toBeNull();
});

test.skip('a typed card shows Ask and its note in the action row', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await answerCard(gapLesson, 'sleeps');
  const note = screen.getByText('The answer check needs a connection.');
  expect(note.closest('section')).toBeNull();
  expect(note.parentElement).toBe(nextButton().parentElement);
});

test.skip('a translate card shows the Enter help under its text area until the answer', async () => {
  const user = await startSession(
    fakeLearner({ status: 'fresh', data: data({ L01: translateLesson }) }),
    false,
    undefined,
    checked(acceptableCheck).port,
  );
  expect(screen.getByText('Enter checks. Shift+Enter adds a line.')).toBeDefined();
  await user.type(field(), 'I home.{Enter}');
  expect(screen.queryByText('Enter checks. Shift+Enter adds a line.')).toBeNull();
});

test.skip('a typed card that is not translate shows no Enter help', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }), false, undefined, checked(acceptableCheck).port);
  expect(screen.queryByText('Enter checks. Shift+Enter adds a line.')).toBeNull();
  expect(field().tagName).toBe('INPUT');
});

test.skip('an override shows Also correct on the ok plate, keeps the box, removes the buttons and writes once', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) });
  const user = await startSession(port, false, undefined, checked(acceptableCheck).port);
  await user.type(field(), 'is working{Enter}');
  await user.click(askButton());
  const count = await screen.findByRole('button', { name: 'Count my answer' });
  const before = progressWrites(port);
  await user.click(count);
  expect(screen.getByRole('region', { name: 'Also correct' }).getAttribute('data-tone')).toBe('ok');
  expect(screen.getByText('Claude: correct, but less natural')).toBeDefined();
  expect(countButton()).toBeNull();
  expect(noAsk()).toBeNull();
  expect(progressWrites(port)).toBe(before + 1);
  expect(document.activeElement).toBe(nextButton());
  await user.click(nextButton());
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(progressWrites(port)).toBe(before + 1);
});

test.skip('an override leaves the telemetry answers counters as answered', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) });
  const user = await startSession(port, false, undefined, checked(acceptableCheck).port);
  await user.type(field(), 'is working{Enter}');
  await user.click(askButton());
  await user.click(await screen.findByRole('button', { name: 'Count my answer' }));
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(telemetryTotal(port, 'answers.gap.wrong')).toBe(1);
  expect(telemetryTotal(port, 'answers.gap.alt')).toBe(0);
});

test.skip('the corrected answer shows only when it differs from the answer after normalisation', async () => {
  const user = await answerCard(gapLesson, 'is working');
  await user.click(askButton());
  expect(await screen.findByText('She is working in an office.')).toBeDefined();
  cleanup();
  const same = await answerCard(gapLesson, 'Is  working', checked({ ...acceptableCheck, corrected: 'is working' }).port);
  await same.click(askButton());
  await screen.findByText('Claude: correct, but less natural');
  expect(screen.queryByText('is working')).toBeNull();
});

test.skip('a corrected answer that only adds a leading article shows', async () => {
  await answerCard(translateLesson, 'Cat sits on the mat.', checked({ ...acceptableCheck, corrected: 'A cat sits on the mat.' }).port);
  await screen.findByText('Claude: correct, but less natural');
  expect(screen.getByText('A cat sits on the mat.')).toBeDefined();
});

test.skip('the automatic check sends again once after a wait refusal and fails on a second one', async () => {
  const model = checkModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x', { retryAt: Date.now() - 1000 })));
  await answerCard(translateLesson, 'I home.', model.port);
  expect(await screen.findByText('No answer check this time.')).toBeDefined();
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(model.request).toHaveBeenCalledTimes(2);
  expect(screen.getByText('No answer check this time.')).toBeDefined();
  expect(askButton().disabled).toBe(false);
});

test.skip('ask counts each call made while the status is on, automatic ones included', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: gapTranslateLesson }) });
  const user = await startSession(port, false, undefined, checked(wrongCheck).port);
  for (let card = 0; card < 2; card += 1) {
    await user.type(field(), 'nothing{Enter}');
    if (screen.queryByRole('heading', { level: 1, name: 'Fill the gap' })) await user.click(askButton());
    await screen.findByText('Claude: not correct');
    await user.click(nextButton());
  }
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(telemetryTotal(port, 'ask')).toBe(2);
});

test.skip('a check while offline sends nothing and counts nothing', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: translateLesson }) });
  const model = checked(wrongCheck);
  const user = await startSession(port, false, undefined, model.port);
  setOnline(false);
  await user.type(field(), 'I home.{Enter}');
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(model.request).not.toHaveBeenCalled();
  expect(telemetryTotal(port, 'ask')).toBe(0);
});

test.skip('the automatic check runs once under StrictMode', async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: translateLesson }) });
  const model = checked(wrongCheck);
  const user = await startSession(port, true, undefined, model.port);
  await user.type(field(), 'I home.{Enter}');
  await screen.findByText('Claude: not correct');
  await user.click(screen.getByRole('button', { name: 'End' }));
  expect(model.request).toHaveBeenCalledTimes(1);
  expect(telemetryTotal(port, 'ask')).toBe(1);
});

test.skip('a check result that arrives after Next does not show on the relearn copy', async () => {
  const pending = deferred<{ data: unknown }>();
  const user = await answerCard(gapLesson, 'sleeps', checkModel(() => pending.promise).port);
  await user.click(askButton());
  await user.click(nextButton());
  await user.type(field(), 'sleeps{Enter}');
  await act(async () => pending.resolve({ data: wrongCheck }));
  expect(screen.queryByText('Claude: not correct')).toBeNull();
  expect(askButton().disabled).toBe(false);
});

test.skip('when the status turns off, queued translate cards leave the run and the card on screen keeps local grading', async () => {
  const user = await startSession(
    fakeLearner({ status: 'fresh', data: data({ L01: twoTranslateLesson }) }),
    false,
    undefined,
    checked(wrongCheck).port,
  );
  expect(screen.getByText('1 of 2')).toBeDefined();
  await throughLetters(user, hintLadder('translate', 'I work from home.', exerciseKey('L01', 'e9')).length);
  await user.click(describeButton());
  expect(await screen.findByText('Describe is off until you reopen the app.')).toBeDefined();
  await user.type(field(), 'I home.{Enter}');
  expect(screen.getByRole('region', { name: 'Not quite' })).toBeDefined();
  expect(screen.getByText('The answer check is off until you reopen the app.')).toBeDefined();
  expect(screen.getByText('1 of 1')).toBeDefined();
  await user.click(nextButton());
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
});

test.skip('a refusal that turns the check off drops the relearn copy of the translate card on screen', async () => {
  const model = checkModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x')));
  const user = await answerCard(translateLesson, 'I home.', model.port);
  expect(await screen.findByText('The answer check is off until you reopen the app.')).toBeDefined();
  await user.click(nextButton());
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Redo wrong' })).toBeNull();
});

test.skip('Redo wrong leaves out translate cards while the check is off', async () => {
  const model = checkModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x')));
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapTranslateLesson }) }), false, undefined, model.port);
  while (screen.queryByRole('heading', { level: 1, name: 'Session done' }) === null) {
    await user.type(field(), 'nothing{Enter}');
    await user.click(nextButton());
  }
  expect(screen.getByText(/· Translate the sentence$/)).toBeDefined();
  await user.click(screen.getByRole('button', { name: 'Redo wrong' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Fill the gap' })).toBeDefined();
  expect(screen.getByText('1 of 1')).toBeDefined();
});

test.skip('Redo wrong leaves out translate cards while the device is offline', async () => {
  const user = await startSession(
    fakeLearner({ status: 'fresh', data: data({ L01: gapTranslateLesson }) }),
    false,
    undefined,
    checked(wrongCheck).port,
  );
  setOnline(false);
  while (screen.queryByRole('heading', { level: 1, name: 'Session done' }) === null) {
    await user.type(field(), 'nothing{Enter}');
    await user.click(nextButton());
  }
  expect(screen.getByText(/· Translate the sentence$/)).toBeDefined();
  await user.click(screen.getByRole('button', { name: 'Redo wrong' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Fill the gap' })).toBeDefined();
  expect(screen.getByText('1 of 1')).toBeDefined();
});

test.skip('a translate card answers in a text area where Enter checks and Shift+Enter adds a line', async () => {
  const user = await startSession(
    fakeLearner({ status: 'fresh', data: data({ L01: translateLesson }) }),
    false,
    undefined,
    checked(acceptableCheck).port,
  );
  expect(field().tagName).toBe('TEXTAREA');
  expect(screen.getByRole('banner').getAttribute('data-line')).toBe('translations');
  await user.type(field(), 'I work{Shift>}{Enter}{/Shift}from home.');
  expect(field().value).toBe('I work\nfrom home.');
  expect(screen.queryByRole('region', { name: 'Correct' })).toBeNull();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('region', { name: 'Correct' })).toBeDefined();
});

test('a vocab prompt carries the native language', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  expect(screen.getByText('wstawać').getAttribute('lang')).toBe('pl');
  expect(screen.getByText('wstawać').getAttribute('dir')).toBe('auto');
});

test.skip('the answer field is English', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  expect(field().getAttribute('lang')).toBe('en');
});

test.skip('the multiline answer field is English', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: translateLesson }) }), false, undefined, described('x').port);
  expect(screen.getByRole('textbox', { name: 'Your answer' }).tagName).toBe('TEXTAREA');
  expect(field().getAttribute('lang')).toBe('en');
});

test('a translate prompt carries the native language', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: translateLesson }) }), false, undefined, described('x').port);
  expect(screen.getByText('Say that your office is your home.').getAttribute('lang')).toBe('pl');
  expect(screen.getByText('Say that your office is your home.').getAttribute('dir')).toBe('auto');
});

test.skip('the reveal of a vocab card is English and its explanation native', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  await user.type(field(), 'get up{Enter}');
  const verdict = screen.getByRole('region', { name: 'Correct' });
  const reveal = within(verdict).getByText('get up');
  expect(reveal.getAttribute('lang')).toBe('en');
  expect(reveal.tagName).toBe('SPAN');
  expect(within(verdict).getByText('A phrasal verb.').getAttribute('lang')).toBe('pl');
  expect(within(verdict).getByText('A phrasal verb.').getAttribute('dir')).toBe('auto');
});

test('a cloze card has a native cue and an English prompt', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: clozeLesson }) }));
  const cue = screen.getByText('Ona pracuje w biurze.');
  expect(cue.getAttribute('lang')).toBe('pl');
  expect(cue.getAttribute('dir')).toBe('auto');
  expect(cue.nextElementSibling?.getAttribute('lang')).toBe('en');
});

test('the options of a choice card are English', async () => {
  await startSession(fakeLearner({ status: 'fresh', data: data({ L01: choiceLesson }) }));
  expect(screen.getByRole('button', { name: 'came' }).parentElement?.getAttribute('lang')).toBe('en');
});

test.skip('a red card of a gap summary has an English prompt', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) }));
  await gapSummary(user);
  const card = screen.getByText('Card 1 · Fill the gap').closest('li') as HTMLElement;
  expect((card.querySelector('p') as HTMLElement).getAttribute('lang')).toBe('en');
});

test.skip('a red card of a vocab summary has a native prompt', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: vocabLesson }) }));
  await user.type(field(), 'sit{Enter}');
  await user.click(nextButton());
  await user.type(field(), 'get up{Enter}');
  await user.click(nextButton());
  expect(screen.getByRole('heading', { level: 1, name: 'Session done' })).toBeDefined();
  expect(screen.getByText('wstawać').getAttribute('lang')).toBe('pl');
  expect(screen.getByText('wstawać').getAttribute('dir')).toBe('auto');
});

test.skip('the model check has a native explanation and an English correction', async () => {
  const user = await answerCard(gapLesson, 'is working');
  await user.click(askButton());
  const corrected = await screen.findByText('She is working in an office.');
  expect(corrected.getAttribute('lang')).toBe('en');
  expect(screen.getByText('It works, but it sounds formal.').getAttribute('lang')).toBe('pl');
  expect(screen.getByText('It works, but it sounds formal.').getAttribute('dir')).toBe('auto');
});

test('the Describe hint and the letter pattern are English', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }), false, undefined, described('Done.').port);
  await throughLetters(user);
  await user.click(describeButton());
  expect((await screen.findByText('Done.')).getAttribute('lang')).toBe('en');
  const region = screen.getByText('Letters').closest('[role="status"]') as HTMLElement;
  expect(Array.from(region.querySelectorAll('[lang="en"]:not([aria-hidden="true"])'), (part) => part.textContent)).toEqual(['h', 'v', 'e', 'l']);
});

test('a connection drop after the last letter adds the used note and keeps the letters line', async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }), false, undefined, described('x').port);
  await throughLetters(user);
  const line = screen.getByText('Letters').closest('p') as HTMLElement;
  expect(screen.queryByText('Letter hints are used up.')).toBeNull();
  setOnline(false);
  const note = screen.getByText('Letter hints are used up.');
  const offline = screen.getByText('Describe needs a connection.');
  expect(note.closest('[role="status"]')).not.toBeNull();
  expect(line.parentElement?.getAttribute('role')).toBe('status');
  expect(line.parentElement?.contains(note)).toBe(false);
  expect(screen.getByText('Letters').closest('p')).toBe(line);
  expect([note, offline].map((each) => each.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
  await waitFor(() => expect([note, offline].map((each) => each.getAttribute('aria-hidden'))).toEqual([null, null]));
});

const checkWithFailedHints = (result: ModelCheck): ReturnType<typeof checkModel> => {
  const request = vi.fn(() => Promise.resolve({ data: result }));
  const hint = vi.fn(() => Promise.reject(new FunctionsError('internal', 'x')));
  return { port: { callable: vi.fn((name: string) => (name === 'check' ? request : hint)) }, request };
};

const toTheEndOfTheLadder = async (user: UserEvent): Promise<void> => {
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  while (screen.queryByRole('button', { name: 'Next letter' }) !== null) await user.click(screen.getByRole('button', { name: 'Next letter' }));
  await user.click(describeButton());
  await screen.findByRole('button', { name: "I don't know" });
};

const answerOutcomes = (port: LearnerPort): unknown[] =>
  vi
    .mocked(port.write)
    .mock.calls.flatMap(([ops]) => ops.flatMap((op) => op.fields))
    .flatMap(({ path, value }) => (path[0] === 'r' && value.kind === 'value' ? [(value.value as { o?: string }).o] : []));

test.skip("I don't know records a wrong answer, reveals the answer, calls no model and returns the card in the redo round", async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: gapLesson }) });
  const model = checkWithFailedHints(acceptableCheck);
  const user = await startSession(port, false, undefined, model.port);
  await toTheEndOfTheLadder(user);
  waitOutGiveUpGuard();
  await user.click(iDontKnow());
  const verdict = screen.getByRole('region', { name: 'Not quite' });
  expect(verdict.getAttribute('data-tone')).toBe('bad');
  expect(verdict.textContent).toContain('She WORKS in an office.');
  expect(verdict.textContent).toContain('Present simple for habits.');
  expect(answerOutcomes(port)).toEqual(['wrong']);
  expect(noAsk()).toBeNull();
  expect(model.request).not.toHaveBeenCalled();
  await user.click(nextButton());
  expect(screen.getByText('2 of 2')).toBeDefined();
  await user.type(field(), 'works{Enter}');
  await user.click(nextButton());
  await user.click(screen.getByRole('button', { name: 'Redo wrong' }));
  expect(screen.getByText('1 of 1')).toBeDefined();
  expect(screen.getByText('in an office.', { exact: false })).toBeDefined();
});

const toTheCachedDescribe = async (user: UserEvent): Promise<void> => {
  await throughLetters(user);
  await user.click(describeButton());
  await screen.findByText('Cached text.');
  await user.type(field(), 'wrong{Enter}');
  await user.click(nextButton());
  await user.type(field(), 'have lived{Enter}');
  await user.click(nextButton());
  await user.click(screen.getByRole('button', { name: 'Redo wrong' }));
  await throughLetters(user);
};

test.skip('a double tap on the last Next letter does not give up and a later single tap does', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const port = fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) });
  const user = await startSession(port);
  await throughLetters(user, 2);
  await user.dblClick(screen.getByRole('button', { name: 'Next letter' }));
  expect(answerOutcomes(port)).toEqual([]);
  expect(field().readOnly).toBe(false);
  waitOutGiveUpGuard();
  await user.click(iDontKnow());
  expect(answerOutcomes(port)).toEqual(['wrong']);
});

test.skip('two single-count taps on the last Next letter inside the guard window record nothing and a tap after it records wrong', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const port = fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) });
  const user = await startSession(port);
  await throughLetters(user, 2);
  fireEvent.click(screen.getByRole('button', { name: 'Next letter' }), { detail: 1 });
  fireEvent.click(iDontKnow(), { detail: 1 });
  expect(answerOutcomes(port)).toEqual([]);
  expect(field().readOnly).toBe(false);
  waitOutGiveUpGuard();
  fireEvent.click(iDontKnow(), { detail: 1 });
  await waitFor(() => expect(answerOutcomes(port)).toEqual(['wrong']));
});

test.skip('a double tap on Describe with a cached hint does not give up', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const port = fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) });
  const user = await startSession(port, false, undefined, described('Cached text.').port);
  await toTheCachedDescribe(user);
  const before = answerOutcomes(port);
  await user.dblClick(describeButton());
  expect(screen.getByText('Cached text.')).toBeDefined();
  expect(answerOutcomes(port)).toEqual(before);
  waitOutGiveUpGuard();
  await user.click(iDontKnow());
  expect(answerOutcomes(port)).toEqual([...before, 'wrong']);
});

test.skip('two single-count taps on Describe with a cached hint inside the guard window record nothing and a tap after it records wrong', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const port = fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) });
  const user = await startSession(port, false, undefined, described('Cached text.').port);
  await toTheCachedDescribe(user);
  const before = answerOutcomes(port);
  fireEvent.click(describeButton(), { detail: 1 });
  fireEvent.click(iDontKnow(), { detail: 1 });
  expect(answerOutcomes(port)).toEqual(before);
  waitOutGiveUpGuard();
  fireEvent.click(iDontKnow(), { detail: 1 });
  await waitFor(() => expect(answerOutcomes(port)).toEqual([...before, 'wrong']));
});

test("a press right after a reconnect turns I don't know into Describe sends nothing and a later press sends the request", async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const model = described('Text.');
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }), false, undefined, model.port);
  await throughLetters(user);
  const button = iDontKnow();
  act(() => button.focus());
  waitOutGiveUpGuard();
  setOnline(true);
  expect(describeButton()).toBe(button);
  expect(document.activeElement).toBe(button);
  await user.click(button);
  expect(model.request).not.toHaveBeenCalled();
  waitOutGiveUpGuard();
  await user.click(button);
  expect(model.request).toHaveBeenCalledTimes(1);
});

test("a repeated key press on I don't know is ignored", async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }));
  await throughLetters(user);
  expect(fireEvent.keyDown(iDontKnow(), { key: 'Enter', repeat: true })).toBe(false);
  expect(fireEvent.keyDown(iDontKnow(), { key: 'Enter' })).toBe(true);
});

test("a report opened after I don't know has no answer and no verdict", async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) });
  const user = await startSession(port);
  await throughLetters(user);
  waitOutGiveUpGuard();
  await user.click(iDontKnow());
  await user.click(screen.getByRole('button', { name: 'More' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Report an error' }));
  expect(screen.queryByText('A snapshot of this card and your answer is attached.')).toBeNull();
  const send = await screen.findByRole<HTMLButtonElement>('button', { name: 'Send report' });
  await waitFor(() => expect(send.disabled).toBe(false));
  await user.click(send);
  const report = vi
    .mocked(port.write)
    .mock.calls.flatMap(([ops]) => ops)
    .find((op) => op.path === reportPath('learner-1', 1));
  const sent = (name: string): unknown => report?.fields.find((each) => each.path.join('.') === name)?.value;
  expect(sent('userAnswer')).toEqual({ kind: 'value', value: null });
  expect(sent('verdict')).toEqual({ kind: 'value', value: null });
});

test("I don't know on a translate card starts no automatic check", async () => {
  const model = checkWithFailedHints(wrongCheck);
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: translateLesson }) }), false, undefined, model.port);
  await toTheEndOfTheLadder(user);
  waitOutGiveUpGuard();
  await user.click(iDontKnow());
  expect(screen.getByRole('region', { name: 'Not quite' }).textContent).toContain('I work from home.');
  await act(async () => undefined);
  expect(model.request).not.toHaveBeenCalled();
  expect(screen.queryByText('Claude: not correct')).toBeNull();
  expect(noAsk()).toBeNull();
});

test("I don't know after a shown description records a wrong answer", async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) });
  const user = await startSession(port, false, undefined, described('Something about living in a place.').port);
  await throughLetters(user);
  await user.click(describeButton());
  await screen.findByText('Something about living in a place.');
  waitOutGiveUpGuard();
  await user.click(iDontKnow());
  expect(screen.getByRole('region', { name: 'Not quite' }).textContent).toContain('They HAVE LIVED here for years.');
  expect(answerOutcomes(port)).toEqual(['wrong']);
});

test('a pending Describe keeps the focus on its button, which is off and sends no second request', async () => {
  const pending = deferred<{ data: unknown }>();
  const model = fakeModel(() => pending.promise);
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }), false, undefined, model.port);
  await throughLetters(user);
  const button = describeButton();
  await user.click(button);
  expect(describeButton()).toBe(button);
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
  await user.click(button);
  expect(model.request).toHaveBeenCalledTimes(1);
});

test.each([
  ['a shown description', () => Promise.resolve({ data: { hint: 'Shown text.' } }), 'Shown text.'],
  ['a failed description', () => Promise.reject(new FunctionsError('internal', 'x')), 'No description this time.'],
  ['an off refusal', () => Promise.reject(new FunctionsError('resource-exhausted', 'x')), 'Describe is off until you reopen the app.'],
])("the focus stays on the ladder button when it reads I don't know after %s", async (_case, request, text) => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) });
  const user = await startSession(port, false, undefined, fakeModel(request).port);
  await throughLetters(user);
  const button = describeButton();
  await user.click(button);
  await screen.findByText(text);
  expect(iDontKnow()).toBe(button);
  expect(button.disabled).toBe(false);
  expect(document.activeElement).toBe(button);
});

test.skip("the focus stays on the ladder button when it reads I don't know after a cached text", async () => {
  const port = fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) });
  const user = await startSession(port, false, undefined, described('Cached text.').port);
  await toTheCachedDescribe(user);
  const button = describeButton();
  await user.click(button);
  expect(iDontKnow()).toBe(button);
  expect(button.disabled).toBe(false);
  expect(document.activeElement).toBe(button);
});

test("the focus stays on the ladder button when it reads I don't know after the last letter with no model", async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }));
  await throughLetters(user, 2);
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Next letter' });
  await user.click(button);
  expect(iDontKnow()).toBe(button);
  expect(button.disabled).toBe(false);
  expect(document.activeElement).toBe(button);
});

test('a card with no letters keeps the focus on Hint when its Describe is refused as off', async () => {
  const model = fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x')));
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: bangLesson }) }), false, undefined, model.port);
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Hint' });
  await user.click(button);
  await screen.findByText('Describe is off until you reopen the app.');
  expect(screen.getByRole('button', { name: 'Hint' })).toBe(button);
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
  const note = screen.getByText('Describe is off until you reopen the app.');
  expect(note.id).not.toBe('');
  expect(button.getAttribute('aria-describedby')).toBe(note.id);
});

const heldKeys = (name: string): boolean[] =>
  ['Enter', 'Tab'].map((key) => fireEvent.keyDown(screen.getByRole('button', { name }), { key, repeat: true }));

test.skip("Hint, Next letter, Describe, I don't know and Next ignore a held Enter and let a held Tab through", async () => {
  const user = await startSession(fakeLearner({ status: 'fresh', data: data({ L01: livedLesson }) }), false, undefined, described('Text.').port);
  const ignored = [false, true];
  expect(heldKeys('Hint')).toEqual(ignored);
  await user.click(screen.getByRole('button', { name: 'Hint' }));
  expect(heldKeys('Next letter')).toEqual(ignored);
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  await user.click(screen.getByRole('button', { name: 'Next letter' }));
  expect(heldKeys('Describe')).toEqual(ignored);
  await user.click(describeButton());
  await screen.findByText('Text.');
  expect(heldKeys("I don't know")).toEqual(ignored);
  await user.type(field(), 'have lived{Enter}');
  expect(heldKeys('Next')).toEqual(ignored);
});

test.skip('a connection drop moves the focus to Next only from the Ask that it hides', async () => {
  await answerCard(gapLesson, 'sleeps');
  const more = screen.getByRole('button', { name: 'More' });
  act(() => more.focus());
  setOnline(false);
  expect(noAsk()).toBeNull();
  expect(document.activeElement).toBe(more);
  setOnline(true);
  act(() => askButton().focus());
  setOnline(false);
  expect(noAsk()).toBeNull();
  expect(document.activeElement).toBe(nextButton());
});
