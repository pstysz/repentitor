import { exerciseKey, itemKey } from '@repentitor/core/entry/key';
import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import type { EntryState } from '@repentitor/core/srs/state';
import { DAY } from '@repentitor/core/srs/time';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { progressPath } from '@repentitor/core/store/paths';
import type { WordPage } from '@repentitor/core/store/words';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FunctionsError } from 'firebase/functions';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort } from '../learner/port.ts';
import type { ModelPort } from '../model/ModelCalls.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

const NOW = Date.parse('2026-12-04T12:00:00+01:00');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const answers = (outcomes: RatedOutcome[], last = NOW - DAY): EntryState['recent'] =>
  outcomes.map((o, i) => ({ t: last - (outcomes.length - 1 - i) * 1000, o }));

const reviewed = (hard: EntryState['hard'], recent: EntryState['recent'] = answers(['correct'])): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability: 2,
  stabilityFast: 2,
  difficulty: 5,
  scheduledDays: 2,
  learningStep: 0,
  reps: recent.length,
  lapses: 0,
  lastReviewAt: recent.at(-1)?.t ?? NOW - DAY,
  dueAt: NOW + DAY,
  v: 1,
  recent,
  hard,
});

const marked = (at: number): EntryState['hard'] => ({ state: 'hard', at, auto: false });

const vocab = (id: string, native: string, en: string): LessonDoc['items'][number] => ({
  id,
  kind: 'vocab',
  native,
  en,
  accept: [en],
  alt: [],
  context: `I ${en.toUpperCase()} often.`,
  note: '',
  tags: [],
  source: 'tutor',
});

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

const translate: LessonDoc['exercises'][number] = {
  id: 'e1',
  type: 'translate',
  prompt: 'Translate the sentence.',
  explain: 'Use the present simple.',
  native: 'Pracuję w domu.',
  answer: 'I work from home.',
  accept: ['I work from home.'],
};

const lessonOf = (items: LessonDoc['items'], exercises: LessonDoc['exercises'] = []): LessonDoc => ({
  schemaVersion: 1,
  id: 'L01',
  kind: 'lesson',
  number: 1,
  title: 'Lesson 1',
  topic: 'Daily routine',
  date: '2026-01-12',
  dateApprox: false,
  order: 1,
  items,
  grammar: [],
  exercises,
  updatedAt: 1,
});

const getUp = vocab('v1', 'wstawać', 'get up');

const ownPage = (state: EntryState): WordPage =>
  ({
    schemaVersion: 1,
    updatedAt: null,
    words: { w1: { native: 'kot', en: 'cat', example: '', note: '', accept: [], at: NOW - 9 * DAY } },
    items: { w1: state },
  }) as unknown as WordPage;

type Setup = {
  items?: Record<string, EntryState>;
  exercises?: Record<string, EntryState>;
  lesson?: LessonDoc;
  own?: EntryState;
  removed?: LearnerData['removed'];
};

const dataOf = ({ items = {}, exercises = {}, lesson = lessonOf([getUp, correction], [translate]), own, removed = {} }: Setup): LearnerData => ({
  lessons: { L01: lesson },
  progress: { L01: { schemaVersion: 1, updatedAt: null, items, exercises } },
  words: own === undefined ? {} : { '2026-12': ownPage(own) },
  removed,
  stats: {},
});

function open(data: LearnerData, model?: ModelPort): LearnerPort {
  history.replaceState(null, '', '#/library/tricky');
  const port = fakeLearner({ status: 'fresh', data });
  render(<App learner={port} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} model={model} />);
  return port;
}

const trickyRows = (): HTMLElement[] => within(screen.getByRole('list', { name: 'Tricky' })).getAllByRole('listitem');

const confused = (): HTMLElement => screen.getByRole('region', { name: 'Often confused' });

const confusedRows = (): HTMLElement[] => within(within(confused()).getByRole('list')).getAllByRole('listitem');

const lead = (): HTMLElement => screen.getByText(/^Tricky tasks come back at least every 7 days/);

const hardWrites = (port: LearnerPort, path: string): unknown[] =>
  vi
    .mocked(port.write)
    .mock.calls.flatMap(([ops]) => ops.filter((op) => op.path === progressPath('learner-1', 'L01')).flatMap((op) => op.fields))
    .flatMap((field) => (field.path.join('.') === path && field.value.kind === 'value' ? [field.value.value] : []));

async function enabled(name: string): Promise<HTMLButtonElement> {
  const button = screen.getByRole<HTMLButtonElement>('button', { name });
  await waitFor(() => {
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBeNull();
  });
  return button;
}

describe('Hard entries view: Practise tricky, the list by marked time, the mistake counter, remove', () => {
  test('the band holds the Library title, the switch marks Tricky and the lead shows', () => {
    open(dataOf({ items: { v1: reviewed(marked(NOW - DAY)) } }));
    expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toBeDefined();
    const views = screen.getByRole('navigation', { name: 'Library views' });
    expect(within(views).getByRole('link', { name: 'Tricky' }).getAttribute('aria-current')).toBe('page');
    expect(lead().textContent).toBe(
      'Tricky tasks come back at least every 7 days. The mark goes away after 3 correct answers in a row, each 3 days apart.',
    );
  });

  test('the list holds hard entries by marked time, newest first, and leaves out unmarked ones', () => {
    open(
      dataOf({
        items: { v1: reviewed(marked(NOW - 3 * DAY)), c1: reviewed(marked(NOW - DAY)) },
        exercises: { e1: reviewed({ state: 'off', at: NOW - DAY, auto: true }) },
        own: reviewed(marked(NOW - 2 * DAY)),
      }),
    );
    expect(trickyRows().map((row) => row.querySelector('span span')?.textContent)).toEqual(['She WORKS here.', 'cat', 'get up']);
  });

  test('a row shows the title, the native text, the source and the mistake line', () => {
    const recent = answers(['wrong', 'correct', 'wrong', 'wrong', 'typo', 'wrong', 'correct', 'wrong']);
    open(dataOf({ items: { v1: reviewed(marked(NOW - 3 * DAY), recent) }, own: reviewed(marked(NOW - 2 * DAY)) }));
    const [own, vocabulary] = trickyRows() as [HTMLElement, HTMLElement];
    expect(within(vocabulary).getByText('wstawać')).toBeDefined();
    expect(within(vocabulary).getByText('Lesson 1 · Vocabulary')).toBeDefined();
    expect(vocabulary.textContent).toContain('Marked Dec 1 · 5 of 8 wrong');
    expect(within(vocabulary).getByText('5').tagName).toBe('STRONG');
    expect(within(own).getByText('kot')).toBeDefined();
    expect(within(own).getByText('My words')).toBeDefined();
    expect(own.textContent).toContain('Marked Dec 2 · 0 of 1 wrong');
  });

  test('a correction and an exercise show their source and no native line', () => {
    open(dataOf({ items: { c1: reviewed(marked(NOW - 2 * DAY)) }, exercises: { e1: reviewed(marked(NOW - DAY)) } }));
    const [exercise, fix] = trickyRows() as [HTMLElement, HTMLElement];
    expect(within(exercise).getByText('Lesson 1 · Exercise')).toBeDefined();
    expect(within(fix).getByText('Lesson 1 · Correction')).toBeDefined();
    expect(within(fix).queryByText('Ona tu pracuje.')).toBeNull();
  });

  test('a row marks the language of its title, its native text and the hidden title of the button', () => {
    open(
      dataOf({
        items: { v1: reviewed(marked(NOW - 3 * DAY)), c1: reviewed(marked(NOW - 2 * DAY)) },
        exercises: { e1: reviewed(marked(NOW - DAY)) },
      }),
    );
    const [exercise, fix, vocabulary] = trickyRows() as [HTMLElement, HTMLElement, HTMLElement];
    const marks = (row: HTMLElement, attribute: 'lang' | 'dir'): (string | null | undefined)[] => [
      row.querySelector('span span')?.getAttribute(attribute),
      row.querySelector('button span')?.getAttribute(attribute),
    ];
    expect(marks(vocabulary, 'lang')).toEqual(['en', 'en']);
    expect(within(vocabulary).getByText('wstawać').getAttribute('lang')).toBe('pl');
    expect(within(vocabulary).getByText('wstawać').getAttribute('dir')).toBe('auto');
    expect(marks(fix, 'lang')).toEqual(['en', 'en']);
    expect(marks(exercise, 'lang')).toEqual(['pl', 'pl']);
    expect(marks(exercise, 'dir')).toEqual(['auto', 'auto']);
    expect(within(exercise).getAllByText('Pracuję w domu.')).toHaveLength(2);
  });

  test('Not tricky names the task, writes off, drops the row and focuses the lead', async () => {
    const user = userEvent.setup();
    const port = open(dataOf({ items: { v1: reviewed(marked(NOW - 3 * DAY)), c1: reviewed(marked(NOW - DAY)) } }));
    await user.click(await enabled('Not tricky get up'));
    expect(hardWrites(port, 'items.v1.hard')).toEqual([{ state: 'off', at: NOW, auto: false }]);
    expect(trickyRows()).toHaveLength(1);
    expect(document.activeElement).toBe(lead());
  });

  test('unmarking the last entry shows the empty line and hides Practise tricky', async () => {
    const user = userEvent.setup();
    open(dataOf({ items: { v1: reviewed(marked(NOW - DAY)) } }));
    await user.click(await enabled('Not tricky get up'));
    expect(screen.getByText('No tricky tasks yet. Mark a task as tricky in More after an answer, or in a lesson.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Practise tricky' })).toBeNull();
    expect(document.activeElement).toBe(lead());
  });

  test('a removed hard entry is absent', () => {
    open(
      dataOf({
        items: { v1: reviewed(marked(NOW - DAY)), c1: reviewed(marked(NOW - 2 * DAY)) },
        removed: { L01: { schemaVersion: 1, updatedAt: null, items: { c1: NOW - DAY } } },
      }),
    );
    expect(trickyRows().map((row) => row.querySelector('span span')?.textContent)).toEqual(['get up']);
  });

  test('an empty list shows the lead and one line, without Practise tricky', () => {
    open(dataOf({ items: { v1: reviewed(null) } }));
    expect(lead()).toBeDefined();
    expect(screen.getByText('No tricky tasks yet. Mark a task as tricky in More after an answer, or in a lesson.')).toBeDefined();
    expect(screen.queryByRole('list', { name: 'Tricky' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Practise tricky' })).toBeNull();
  });

  test.skip('Practise tricky starts a session of the hard cards, and End counts a hard session', async () => {
    const user = userEvent.setup();
    const port = open(dataOf({ items: { v1: reviewed(marked(NOW - DAY)), c1: reviewed(null) } }));
    await user.click(await enabled('Practise tricky'));
    expect(screen.getByText('1 of 1')).toBeDefined();
    expect(screen.getByText('wstawać')).toBeDefined();
    await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'get up{Enter}');
    await user.click(screen.getByRole('button', { name: 'End' }));
    const modes = vi
      .mocked(port.write)
      .mock.calls.flatMap(([ops]) => ops.flatMap((op) => op.fields))
      .flatMap(({ path }) => (path[2] === 'telemetry' && path[3] === 'sessions' ? [String(path[4])] : []));
    expect(modes).toEqual(['hard']);
    expect(await screen.findByRole('list', { name: 'Tricky' })).toBeDefined();
  });

  test('Practise tricky is disabled when no hard entry has a session card', async () => {
    open(dataOf({ exercises: { e1: reviewed(marked(NOW - DAY)) } }));
    expect(trickyRows()).toHaveLength(1);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Not tricky Pracuję w domu.' }).disabled).toBe(false));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Practise tricky' }).disabled).toBe(true);
  });

  test('Practise tricky takes a hard translate card while model features are on', async () => {
    const user = userEvent.setup();
    open(dataOf({ exercises: { e1: reviewed(marked(NOW - DAY)) } }), { callable: vi.fn() });
    await user.click(await enabled('Practise tricky'));
    expect(screen.getByText('1 of 1')).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Translate the sentence' })).toBeDefined();
  });

  test('the view shows Loading while the learner state loads', () => {
    history.replaceState(null, '', '#/library/tricky');
    render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
    expect(screen.getByText('Loading…')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Practise tricky' })).toBeNull();
  });

  test('a cached state without lessons shows Loading, not the empty line', () => {
    history.replaceState(null, '', '#/library/tricky');
    const empty: LearnerData = { lessons: {}, progress: {}, words: {}, removed: {}, stats: {} };
    render(
      <App
        learner={fakeLearner({ status: 'cached', data: empty })}
        auth={signedIn}
        profile={fakeProfile({ status: 'present', data: presentData })}
      />,
    );
    expect(screen.getByText('Loading…')).toBeDefined();
    expect(screen.queryByText(/^No tricky tasks yet/)).toBeNull();
  });

  test('a cached state with lessons shows the list', () => {
    history.replaceState(null, '', '#/library/tricky');
    const port = fakeLearner({ status: 'cached', data: dataOf({ items: { v1: reviewed(marked(NOW - DAY)) } }) });
    render(<App learner={port} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
    expect(trickyRows()).toHaveLength(1);
  });
});

describe('Often confused section with up to 12 suggestions', () => {
  const missed = (last: number): EntryState => reviewed(null, answers(['wrong', 'wrong', 'wrong'], last));

  test('13 suggested entries show the 12 with the newest last answer, newest first', () => {
    const items = Array.from({ length: 13 }, (_, i) => vocab(`v${i + 1}`, `słowo ${i + 1}`, `word ${i + 1}`));
    const states = Object.fromEntries(items.map((item, i) => [item.id, missed(NOW - (i + 1) * DAY)]));
    open(dataOf({ lesson: lessonOf(items), items: states }));
    const titles = confusedRows().map((row) => row.querySelector('span span')?.textContent);
    expect(titles).toEqual(Array.from({ length: 12 }, (_, i) => `word ${i + 1}`));
    expect(within(confused()).getByText('At least 3 mistakes since your last choice on this task.')).toBeDefined();
  });

  test('a row holds the source and only the mistakes', () => {
    open(dataOf({ items: { v1: missed(NOW - DAY) } }));
    const [row] = confusedRows() as [HTMLElement];
    expect(within(row).getByText('Lesson 1 · Vocabulary')).toBeDefined();
    expect(row.textContent).toContain('3 of 3 wrong');
    expect(row.textContent).not.toContain('Marked');
  });

  test('Mark as tricky writes the hard flag, moves the row to the list and focuses the lead', async () => {
    const user = userEvent.setup();
    const port = open(dataOf({ items: { v1: missed(NOW - DAY) } }));
    await user.click(await enabled('Mark as tricky get up'));
    expect(hardWrites(port, 'items.v1.hard')).toEqual([{ state: 'hard', at: NOW, auto: false }]);
    expect(trickyRows()).toHaveLength(1);
    expect(within(confused()).getByText('No task has 3 new mistakes.')).toBeDefined();
    expect(document.activeElement).toBe(lead());
  });

  test('a removed entry is absent', () => {
    open(
      dataOf({
        items: { v1: missed(NOW - DAY), c1: missed(NOW - DAY) },
        removed: { L01: { schemaVersion: 1, updatedAt: null, items: { v1: NOW - DAY } } },
      }),
    );
    expect(confusedRows().map((row) => row.querySelector('span span')?.textContent)).toEqual(['She WORKS here.']);
  });

  test('without a suggestion the section shows one line instead of the meta line and rows', () => {
    open(dataOf({ items: { v1: reviewed(null, answers(['wrong', 'wrong', 'correct'])) } }));
    expect(within(confused()).getByText('No task has 3 new mistakes.')).toBeDefined();
    expect(within(confused()).queryByText('At least 3 mistakes since your last choice on this task.')).toBeNull();
    expect(within(confused()).queryByRole('list')).toBeNull();
  });
});

describe('New sentences with Claude: up to 8 hard entries, generated cards for the session only', () => {
  const fakeModel = (request: (data: unknown) => Promise<{ data: unknown }>): { port: ModelPort; request: ReturnType<typeof vi.fn> } => {
    const fn = vi.fn(request);
    return { port: { callable: vi.fn(() => fn) }, request: fn };
  };

  const answering = (items: unknown[]): ReturnType<typeof fakeModel> => fakeModel(() => Promise.resolve({ data: { items } }));

  const deferred = (): { promise: Promise<{ data: unknown }>; resolve: (items: unknown[]) => void } => {
    let done: (value: { data: unknown }) => void = () => undefined;
    const promise = new Promise<{ data: unknown }>((resolve) => {
      done = resolve;
    });
    return { promise, resolve: (items) => done({ data: { items } }) };
  };

  const gapExercise: LessonDoc['exercises'][number] = {
    id: 'e2',
    type: 'gap',
    prompt: 'Fill in the verb.',
    explain: 'Use the present simple.',
    itemId: 'v1',
    sentence: 'She ___ early.',
    answer: 'gets up',
    accept: ['gets up'],
    alt: [],
  };

  const generated = {
    key: exerciseKey('L01', 'e2'),
    sentence: 'He ___ at six.',
    answer: 'gets up',
    accept: ['wakes up'],
    native: 'On wstaje o szóstej.',
    explain: 'Habits take the present simple.',
  };

  const exerciseData = (): LearnerData =>
    dataOf({
      lesson: lessonOf([getUp, correction], [translate, gapExercise]),
      items: { v1: reviewed(null) },
      exercises: { e2: reviewed(marked(NOW - DAY)) },
    });

  const sentences = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'New sentences with Claude' });

  const press = async (): Promise<void> => {
    const user = userEvent.setup();
    await user.click(await enabled('New sentences with Claude'));
  };

  const progressFields = (port: LearnerPort): string[] =>
    vi
      .mocked(port.write)
      .mock.calls.flatMap(([ops]) => ops.filter((op) => op.path === progressPath('learner-1', 'L01')).flatMap((op) => op.fields))
      .map((field) => field.path.join('.'));

  test('the button sits under Practise tricky and sends the 8 newest marked entries with the profile', async () => {
    const items = Array.from({ length: 9 }, (_, i) => vocab(`v${i + 1}`, `słowo ${i + 1}`, `word ${i + 1}`));
    const states = Object.fromEntries(items.map((item, i) => [item.id, reviewed(marked(NOW - (i + 1) * DAY))]));
    const model = answering([]);
    open(dataOf({ lesson: lessonOf(items), items: states }), model.port);
    const practise = screen.getByRole('button', { name: 'Practise tricky' });
    expect(practise.compareDocumentPosition(sentences()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await press();
    expect(model.port.callable).toHaveBeenCalledWith('newSentences', expect.any(Number));
    expect(model.request).toHaveBeenCalledExactlyOnceWith({
      entries: Array.from({ length: 8 }, (_, i) => ({
        key: itemKey('L01', `v${i + 1}`),
        prompt: `słowo ${i + 1}`,
        answer: `word ${i + 1}`,
        note: '',
      })),
      profile: { nativeLanguage: 'pl', level: 'B1' },
    });
  });

  test.skip('a generated card shows the label and the native cue, and More holds no Report an error', async () => {
    open(exerciseData(), answering([generated]).port);
    await press();
    expect(await screen.findByText('New sentence by Claude')).toBeDefined();
    expect(screen.getByText('On wstaje o szóstej.')).toBeDefined();
    expect(screen.getByRole('heading', { level: 1, name: 'Fill the gap' })).toBeDefined();
    const user = userEvent.setup();
    await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'wakes up{Enter}');
    await user.click(screen.getByRole('button', { name: 'More' }));
    expect(await screen.findByRole('menuitem', { name: 'Not tricky' })).toBeDefined();
    expect(screen.queryByRole('menuitem', { name: /Report/ })).toBeNull();
  });

  test.skip('a correct answer on a card generated from an exercise reviews only the source entry and stores no generated text', async () => {
    const port = open(exerciseData(), answering([generated]).port);
    await press();
    const user = userEvent.setup();
    await user.type(await screen.findByRole('textbox', { name: 'Your answer' }), 'gets up{Enter}');
    expect(progressFields(port).filter((path) => path !== 'updatedAt')).toEqual(['exercises.e2']);
    const written = JSON.stringify(vi.mocked(port.write).mock.calls);
    expect(written).not.toContain(generated.sentence);
    expect(written).not.toContain(generated.native);
  });

  test('items of an unsent key start no session and show the failed line', async () => {
    open(exerciseData(), answering([{ ...generated, key: itemKey('L01', 'c1') }]).port);
    await press();
    expect(screen.getByText('No new sentences this time. Try again later.')).toBeDefined();
    expect(sentences().getAttribute('aria-disabled')).toBeNull();
    expect(screen.queryByText('New sentence by Claude')).toBeNull();
  });

  test('an empty result shows the failed line, keeps the button enabled and starts no session', async () => {
    open(exerciseData(), answering([]).port);
    await press();
    expect(screen.getByText('No new sentences this time. Try again later.')).toBeDefined();
    expect(sentences().getAttribute('aria-disabled')).toBeNull();
    expect(screen.getByRole('list', { name: 'Tricky' })).toBeDefined();
  });

  test('busy disables the button with the spinner and the busy line until the result', async () => {
    const pending = deferred();
    open(exerciseData(), fakeModel(() => pending.promise).port);
    await press();
    expect(sentences().getAttribute('aria-disabled')).toBe('true');
    expect(sentences().getAttribute('aria-busy')).toBe('true');
    expect(sentences().querySelector('[aria-hidden="true"]')).not.toBeNull();
    const line = screen.getByText('Writing new sentences…');
    expect(sentences().getAttribute('aria-describedby')).toBe(line.id);
    await act(async () => pending.resolve([]));
    expect(screen.queryByText('Writing new sentences…')).toBeNull();
    expect(sentences().getAttribute('aria-busy')).toBeNull();
  });

  test('a result that arrives after Practise tricky started a session starts no generated session', async () => {
    const pending = deferred();
    open(exerciseData(), fakeModel(() => pending.promise).port);
    await press();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Practise tricky' }));
    expect(screen.getByText('1 of 1')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'End' }));
    expect(await screen.findByRole('list', { name: 'Tricky' })).toBeDefined();
    await act(async () => pending.resolve([generated]));
    expect(screen.queryByText('New sentence by Claude')).toBeNull();
    expect(screen.getByRole('list', { name: 'Tricky' })).toBeDefined();
  });

  test('a failed call shows the failed line and keeps the button enabled', async () => {
    open(exerciseData(), fakeModel(() => Promise.reject(new FunctionsError('internal', 'x'))).port);
    await press();
    expect(screen.getByText('No new sentences this time. Try again later.')).toBeDefined();
    expect(sentences().getAttribute('aria-disabled')).toBeNull();
  });

  test('the button is disabled with a line when no marked entry has a session card', async () => {
    open(dataOf({ exercises: { e1: reviewed(marked(NOW - DAY)) } }), answering([]).port);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Not tricky Pracuję w domu.' }).disabled).toBe(false));
    expect(sentences().getAttribute('aria-disabled')).toBe('true');
    const line = screen.getByText('New sentences need a tricky task you can practise.');
    expect(sentences().getAttribute('aria-describedby')).toBe(line.id);
  });

  const pressFocused = async (request: () => Promise<{ data: unknown }>): Promise<{ button: HTMLButtonElement; model: ReturnType<typeof vi.fn> }> => {
    const model = fakeModel(request);
    open(exerciseData(), model.port);
    const button = await enabled('New sentences with Claude');
    button.focus();
    await act(async () => fireEvent.click(button));
    return { button, model: model.request };
  };

  test('the button keeps focus and ignores presses during the call and in a wait', async () => {
    let fail: () => void = () => undefined;
    const retryAt = NOW + 60 * 60 * 1000;
    const { button, model } = await pressFocused(
      () => new Promise((_resolve, reject) => (fail = () => reject(new FunctionsError('resource-exhausted', 'x', { retryAt })))),
    );
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
    await act(async () => fireEvent.click(button));
    expect(model).toHaveBeenCalledOnce();
    await act(async () => fail());
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
  });

  test('a refusal without a retry time moves focus from the hidden button to the lead', async () => {
    await pressFocused(() => Promise.reject(new FunctionsError('resource-exhausted', 'x')));
    expect(screen.queryByRole('button', { name: 'New sentences with Claude' })).toBeNull();
    expect(document.activeElement).toBe(lead());
  });

  test('going offline during the call moves focus to the lead at once', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    await pressFocused(() => new Promise(() => undefined));
    online.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.queryByRole('button', { name: 'New sentences with Claude' })).toBeNull();
    expect(document.activeElement).toBe(lead());
  });

  test('the button is absent with an empty list', () => {
    open(dataOf({ items: { v1: reviewed(null) } }), answering([]).port);
    expect(screen.queryByRole('button', { name: 'New sentences with Claude' })).toBeNull();
  });

  test('offline hides the button and says why with the struck-out cloud', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    open(exerciseData(), answering([generated]).port);
    expect(screen.queryByRole('button', { name: 'New sentences with Claude' })).toBeNull();
    expect(screen.getByText('New sentences need a connection.').querySelector('svg')).not.toBeNull();
  });

  test('a refusal without a retry time hides the button and says it is off', async () => {
    open(exerciseData(), fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x'))).port);
    await press();
    expect(screen.queryByRole('button', { name: 'New sentences with Claude' })).toBeNull();
    expect(screen.getByText('New sentences are off until you reopen the app.')).toBeDefined();
    expect(screen.queryByText('No new sentences this time. Try again later.')).toBeNull();
  });

  test('a burst wait disables the button with the local time', async () => {
    const retryAt = NOW + 60 * 60 * 1000;
    open(exerciseData(), fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x', { retryAt }))).port);
    await press();
    expect(sentences().getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('New sentences are back at 13:00.')).toBeDefined();
    expect(screen.queryByText('No new sentences this time. Try again later.')).toBeNull();
  });
});
