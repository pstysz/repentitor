import type { EntryState } from '@repentitor/core/srs/state';
import { DAY } from '@repentitor/core/srs/time';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { WordPage } from '@repentitor/core/store/words';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FunctionsError } from 'firebase/functions';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { AuthPort, AuthUser } from '../auth/auth.tsx';
import type { LearnerData, LearnerPort } from '../learner/port.ts';
import { MODEL_CALL_TIMEOUT_MS, type ModelPort } from '../model/ModelCalls.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner, liveLearner } from '../test-learner.ts';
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

const stateOf = (hard: EntryState['hard']): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability: 2,
  stabilityFast: 2,
  difficulty: 5,
  scheduledDays: 2,
  learningStep: 0,
  reps: 1,
  lapses: 0,
  lastReviewAt: NOW - DAY,
  dueAt: NOW + DAY,
  v: 1,
  recent: [{ t: NOW - DAY, o: 'correct' }],
  hard,
});

const marked = (daysAgo: number): EntryState => stateOf({ state: 'hard', at: NOW - daysAgo * DAY, auto: false });

const missed = (): EntryState => ({
  ...stateOf(null),
  recent: [
    { t: NOW - DAY - 2000, o: 'wrong' },
    { t: NOW - DAY - 1000, o: 'wrong' },
    { t: NOW - DAY, o: 'wrong' },
  ],
});

const getUp: LessonDoc['items'][number] = {
  id: 'v1',
  kind: 'vocab',
  native: 'wstawać',
  en: 'get up',
  accept: ['get up'],
  alt: [],
  context: 'I GET UP early.',
  note: 'czasownik frazowy',
  tags: [],
  source: 'tutor',
};

const correction: LessonDoc['items'][number] = {
  id: 'c1',
  kind: 'correction',
  native: 'Ona tu pracuje.',
  full: 'She WORKS here.',
  answer: 'WORKS',
  accept: ['WORKS'],
  alt: [],
  note: 'Dodaj -s.',
  tags: [],
  source: 'tutor',
  cloze: 'She ___ here.',
};

const gap: LessonDoc['exercises'][number] = {
  id: 'e2',
  type: 'gap',
  prompt: 'Uzupełnij lukę.',
  explain: 'Trzecia osoba ma -s.',
  sentence: 'He ___ late.',
  answer: 'sleeps',
  accept: ['sleeps'],
  alt: [],
};

const translate: LessonDoc['exercises'][number] = {
  id: 'e1',
  type: 'translate',
  prompt: 'Przetłumacz zdanie.',
  explain: 'Użyj present simple.',
  native: 'Pracuję w domu.',
  answer: 'I work from home.',
  accept: ['I work from home.'],
};

const lessonOf = (explanations?: LessonDoc['explanations']): LessonDoc => ({
  schemaVersion: 1,
  id: 'L01',
  kind: 'lesson',
  number: 1,
  title: 'Lesson 1',
  topic: 'Daily routine',
  date: '2026-01-12',
  dateApprox: false,
  order: 1,
  items: [getUp, correction],
  grammar: [],
  exercises: [translate, gap],
  updatedAt: 1,
  ...(explanations === undefined ? {} : { explanations }),
});

type Setup = {
  items?: Record<string, EntryState>;
  exercises?: Record<string, EntryState>;
  own?: EntryState;
  explanations?: LessonDoc['explanations'];
};

const dataOf = ({ items = {}, exercises = {}, own, explanations }: Setup): LearnerData => ({
  lessons: { L01: lessonOf(explanations) },
  progress: { L01: { schemaVersion: 1, updatedAt: null, items, exercises } },
  words:
    own === undefined
      ? {}
      : {
          '2026-12': {
            schemaVersion: 1,
            updatedAt: null,
            words: { w1: { native: 'kot', en: 'cat', example: '', note: 'zwierzę domowe', accept: [], at: NOW - 9 * DAY } },
            items: { w1: own },
          } as unknown as WordPage,
        },
  removed: {},
  stats: {},
});

const fakeModel = (request: (data: unknown) => Promise<{ data: unknown }>): { port: ModelPort; request: ReturnType<typeof vi.fn> } => {
  const fn = vi.fn(request);
  return { port: { callable: vi.fn(() => fn) }, request: fn };
};

const deferred = <T,>(): { promise: Promise<T>; resolve: (value: T) => void } => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const fresh = { memo: 'Wstawać to get up.', compare: 'Get up to nie wake up.', examples: ['I get up at 7.', 'She gets up late.', 'Get up now!'] };

const answering = (data: unknown = fresh): ReturnType<typeof fakeModel> => fakeModel(() => Promise.resolve({ data }));

function open(data: LearnerData, model?: ModelPort): void {
  openWith(fakeLearner({ status: 'fresh', data }), model);
}

function openWith(learner: LearnerPort, model?: ModelPort): void {
  history.replaceState(null, '', '#/library/tricky');
  render(<App learner={learner} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} model={model} />);
}

const explain = (title: string): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: `Explain differently ${title}` });

const again = (title: string): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: `Explain once more ${title}` });

const rowOf = (title: string): HTMLElement => screen.getByRole('button', { name: `Not tricky ${title}` }).closest('li') as HTMLElement;

const press = async (button: HTMLButtonElement): Promise<void> => {
  await act(async () => fireEvent.click(button));
};

const describes = (button: HTMLButtonElement, line: HTMLElement): void => {
  expect(button.getAttribute('aria-describedby')).toBe(line.id);
  expect(screen.getAllByRole('status').some((region) => region.contains(line))).toBe(true);
};

const shows = (row: HTMLElement, explanation: { memo: string; compare: string; examples: string[] }): void => {
  expect(within(row).getByText(explanation.memo).getAttribute('lang')).toBe('pl');
  expect(within(row).getByText(explanation.memo).getAttribute('dir')).toBe('auto');
  expect(within(row).getByText(explanation.compare).getAttribute('lang')).toBe('pl');
  expect(within(row).getByText(explanation.compare).getAttribute('dir')).toBe('auto');
  const list = within(row)
    .getByText(explanation.examples[0] as string)
    .closest('ul') as HTMLElement;
  expect(list.getAttribute('lang')).toBe('en');
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(explanation.examples);
};

const profile = { nativeLanguage: 'pl', level: 'B1' };

describe('Explain differently on a marked row', () => {
  test('a vocab row calls explain with its fields and shows the new explanation', async () => {
    const model = answering();
    open(dataOf({ items: { v1: marked(1) } }), model.port);
    await press(explain('get up'));
    expect(model.port.callable).toHaveBeenCalledWith('explain', MODEL_CALL_TIMEOUT_MS);
    expect(model.request).toHaveBeenCalledExactlyOnceWith({
      target: { key: 'L01:v1', page: null },
      entry: { prompt: 'wstawać', answer: 'get up', note: 'czasownik frazowy' },
      profile,
      previous: null,
    });
    shows(rowOf('get up'), fresh);
    expect(again('get up')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Explain differently get up' })).toBeNull();
  });

  test('a stored explanation shows on load, goes as previous and the new answer replaces it', async () => {
    const stored = { memo: 'Stare memo.', compare: 'Stare porównanie.', examples: ['Old one.', 'Old two.', 'Old three.'] };
    const model = answering();
    open(dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: stored } } }), model.port);
    shows(rowOf('get up'), stored);
    await press(again('get up'));
    expect(model.request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ previous: stored }));
    shows(rowOf('get up'), fresh);
    expect(screen.queryByText('Stare memo.')).toBeNull();
  });

  test('a stored legacy explanation shows and goes as previous without its time', async () => {
    const legacy = { memo: 'Legacy memo.', compare: 'Legacy porównanie.', examples: ['One.', 'Two.'], at: NOW - 30 * DAY };
    const model = answering();
    open(dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: legacy } } }), model.port);
    shows(rowOf('get up'), { memo: legacy.memo, compare: legacy.compare, examples: legacy.examples });
    await press(again('get up'));
    const [request] = model.request.mock.calls[0] as [{ previous: unknown }];
    expect(request.previous).toStrictEqual({ memo: legacy.memo, compare: legacy.compare, examples: ['One.', 'Two.'] });
  });

  test('a stored value that is not an explanation shows nothing and sends no previous', async () => {
    const model = answering();
    open(dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: 'broken' } } }), model.port);
    expect(within(rowOf('get up')).queryByText('broken')).toBeNull();
    await press(explain('get up'));
    expect(model.request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ previous: null }));
  });

  test('an own word sends its page and its fields', async () => {
    const model = answering();
    open(dataOf({ own: marked(1) }), model.port);
    await press(explain('cat'));
    expect(model.request).toHaveBeenCalledExactlyOnceWith({
      target: { key: 'own:w1', page: '2026-12' },
      entry: { prompt: 'kot', answer: 'cat', note: 'zwierzę domowe' },
      profile,
      previous: null,
    });
  });

  test('a correction sends the native text, the full sentence as stored and the note', async () => {
    const model = answering();
    open(dataOf({ items: { c1: marked(1) } }), model.port);
    await press(explain('She WORKS here.'));
    expect(model.request).toHaveBeenCalledExactlyOnceWith({
      target: { key: 'L01:c1', page: null },
      entry: { prompt: 'Ona tu pracuje.', answer: 'She WORKS here.', note: 'Dodaj -s.' },
      profile,
      previous: null,
    });
  });

  test('a gap exercise sends the instruction and the sentence, the answer and the explanation', async () => {
    const model = answering();
    open(dataOf({ exercises: { e2: marked(1) } }), model.port);
    await press(explain('He ___ late.'));
    expect(model.request).toHaveBeenCalledExactlyOnceWith({
      target: { key: 'L01:ex:e2', page: null },
      entry: { prompt: 'Uzupełnij lukę.\nHe ___ late.', answer: 'sleeps', note: 'Trzecia osoba ma -s.' },
      profile,
      previous: null,
    });
  });

  test('a translate exercise sends the native sentence, the answer and the explanation', async () => {
    const model = answering();
    open(dataOf({ exercises: { e1: marked(1) } }), model.port);
    await press(explain('Pracuję w domu.'));
    expect(model.request).toHaveBeenCalledExactlyOnceWith({
      target: { key: 'L01:ex:e1', page: null },
      entry: { prompt: 'Pracuję w domu.', answer: 'I work from home.', note: 'Użyj present simple.' },
      profile,
      previous: null,
    });
  });

  test('an Often confused row has no Explain button', () => {
    open(dataOf({ items: { v1: marked(1), c1: missed() } }), answering().port);
    const confused = screen.getByRole('region', { name: 'Often confused' });
    expect(within(confused).getByRole('button', { name: 'Mark as tricky She WORKS here.' })).toBeDefined();
    expect(within(confused).queryByRole('button', { name: /^Explain/ })).toBeNull();
  });

  test('the button name carries the task title as a hidden suffix', () => {
    open(dataOf({ items: { v1: marked(1) } }), answering().port);
    const suffix = within(explain('get up')).getByText('get up');
    expect(suffix.tagName).toBe('SPAN');
    expect(suffix.className).toBe(within(screen.getByRole('button', { name: 'Not tricky get up' })).getByText('get up').className);
  });

  test('the hidden suffix of an English title is marked en', () => {
    open(dataOf({ items: { v1: marked(1) } }), answering().port);
    expect(within(explain('get up')).getByText('get up').getAttribute('lang')).toBe('en');
  });

  test('the hidden suffix of a native title is marked with the native language', () => {
    open(dataOf({ exercises: { e1: marked(1) } }), answering().port);
    expect(within(explain('Pracuję w domu.')).getByText('Pracuję w domu.').getAttribute('lang')).toBe('pl');
    expect(within(explain('Pracuję w domu.')).getByText('Pracuję w domu.').getAttribute('dir')).toBe('auto');
  });

  test('busy disables only that row with the busy line and keeps another row enabled', async () => {
    const pending = deferred<{ data: unknown }>();
    open(dataOf({ items: { v1: marked(1), c1: marked(2) } }), fakeModel(() => pending.promise).port);
    await press(explain('get up'));
    const button = explain('get up');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-busy')).toBe('true');
    describes(button, within(rowOf('get up')).getByText('Writing an explanation…'));
    expect(explain('She WORKS here.').getAttribute('aria-disabled')).toBeNull();
    await act(async () => pending.resolve({ data: fresh }));
    expect(screen.queryByText('Writing an explanation…')).toBeNull();
    expect(again('get up').getAttribute('aria-busy')).toBeNull();
  });

  test('a failed call shows the failed line under the row and keeps the button enabled', async () => {
    open(dataOf({ items: { v1: marked(1), c1: marked(2) } }), fakeModel(() => Promise.reject(new FunctionsError('failed-precondition', 'x'))).port);
    await press(explain('get up'));
    const button = explain('get up');
    expect(button.getAttribute('aria-disabled')).toBeNull();
    describes(button, within(rowOf('get up')).getByText('No explanation this time. Try again later.'));
    expect(within(rowOf('She WORKS here.')).queryByText('No explanation this time. Try again later.')).toBeNull();
  });

  test('offline hides the buttons, shows one line with the icon under the lead and keeps a stored explanation', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const stored = { memo: 'Stare memo.', compare: 'Stare porównanie.', examples: ['Old one.', 'Old two.', 'Old three.'] };
    open(dataOf({ items: { v1: marked(1), c1: marked(2) }, explanations: { items: { v1: stored } } }), answering().port);
    expect(screen.queryByRole('button', { name: /^Explain/ })).toBeNull();
    const [line] = screen.getAllByText('Explanations need a connection.') as [HTMLElement];
    expect(screen.getAllByText('Explanations need a connection.')).toHaveLength(1);
    expect(line.querySelector('svg')).not.toBeNull();
    const lead = screen.getByText(/^Tricky tasks come back at least every 7 days/);
    expect(lead.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.compareDocumentPosition(screen.getByRole('list', { name: 'Tricky' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    shows(rowOf('get up'), stored);
  });

  test('a refusal without a retry time hides the buttons and shows the off line', async () => {
    open(dataOf({ items: { v1: marked(1), c1: marked(2) } }), fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x'))).port);
    await press(explain('get up'));
    expect(screen.queryByRole('button', { name: /^Explain/ })).toBeNull();
    expect(screen.getAllByText('Explanations are off until you reopen the app.')).toHaveLength(1);
    expect(screen.queryByText('No explanation this time. Try again later.')).toBeNull();
  });

  test('a burst wait disables the buttons and shows the local time', async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 2, 12, 0, 0));
    const retryAt = Date.UTC(2026, 11, 2, 13, 0, 0);
    open(
      dataOf({ items: { v1: marked(1), c1: marked(2) } }),
      fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x', { retryAt }))).port,
    );
    await press(explain('get up'));
    expect(explain('get up').getAttribute('aria-disabled')).toBe('true');
    expect(explain('She WORKS here.').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getAllByText('Explanations are back at 14:00.')).toHaveLength(1);
    const line = screen.getByText('Explanations are back at 14:00.');
    describes(explain('get up'), line);
    describes(explain('She WORKS here.'), line);
    expect(screen.queryByText('No explanation this time. Try again later.')).toBeNull();
  });

  test('a successful call announces the done line in the row status region', async () => {
    open(dataOf({ items: { v1: marked(1), c1: marked(2) } }), answering().port);
    await press(explain('get up'));
    const line = within(rowOf('get up')).getByText('The new explanation is above.');
    describes(again('get up'), line);
    expect(within(rowOf('She WORKS here.')).queryByText('The new explanation is above.')).toBeNull();
  });

  test('a refusal without a retry time moves focus from the pressed button to the lead', async () => {
    open(dataOf({ items: { v1: marked(1), c1: marked(2) } }), fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x'))).port);
    const button = explain('get up');
    button.focus();
    await press(button);
    expect(screen.queryByRole('button', { name: /^Explain/ })).toBeNull();
    expect(document.activeElement).toBe(screen.getByText(/^Tricky tasks come back at least every 7 days/));
  });

  test('going offline during the call moves focus to the lead when the call ends', async () => {
    const pending = deferred<void>();
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const unavailable = async (): Promise<{ data: unknown }> => {
      await pending.promise;
      throw new FunctionsError('unavailable', 'x');
    };
    open(dataOf({ items: { v1: marked(1) } }), fakeModel(unavailable).port);
    const button = explain('get up');
    button.focus();
    await press(button);
    online.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.queryByRole('button', { name: /^Explain/ })).toBeNull();
    await act(async () => pending.resolve());
    expect(document.activeElement).toBe(screen.getByText(/^Tricky tasks come back at least every 7 days/));
  });

  test('the pressed button keeps focus and ignores presses during the call and in a wait', async () => {
    const pending = deferred<void>();
    const model = fakeModel(async () => {
      await pending.promise;
      throw new FunctionsError('resource-exhausted', 'x', { retryAt: NOW + 60 * 60 * 1000 });
    });
    open(dataOf({ items: { v1: marked(1) } }), model.port);
    const button = explain('get up');
    button.focus();
    await press(button);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
    await press(button);
    expect(model.request).toHaveBeenCalledOnce();
    await act(async () => pending.resolve());
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
  });

  test('going offline during the call moves focus to the lead at once', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    open(dataOf({ items: { v1: marked(1) } }), fakeModel(() => new Promise(() => undefined)).port);
    const button = explain('get up');
    button.focus();
    await press(button);
    online.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.queryByRole('button', { name: /^Explain/ })).toBeNull();
    expect(document.activeElement).toBe(screen.getByText(/^Tricky tasks come back at least every 7 days/));
  });

  test('a legacy explanation with empty parts renders no empty element', () => {
    const legacy = { memo: '', compare: 'Tylko porównanie.', examples: [], at: NOW - 30 * DAY };
    open(dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: legacy } } }), answering().port);
    const row = rowOf('get up');
    expect(within(row).getByText('Tylko porównanie.')).toBeDefined();
    expect(row.querySelectorAll('p[lang]')).toHaveLength(1);
    expect(within(row).queryByRole('list')).toBeNull();
    expect(again('get up')).toBeDefined();
  });

  test('a legacy explanation with no comparison and repeated examples renders each example without a key warning', () => {
    const error = vi.spyOn(console, 'error');
    const legacy = { memo: 'Memo.', compare: '', examples: ['Same.', 'Same.'] };
    open(dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: legacy } } }), answering().port);
    const row = rowOf('get up');
    expect(row.querySelectorAll('p[lang]')).toHaveLength(1);
    expect(
      within(within(row).getByRole('list'))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Same.', 'Same.']);
    expect(error).not.toHaveBeenCalled();
  });

  test('a fresh explanation stays after a visit to My words and goes as previous', async () => {
    const user = userEvent.setup();
    const model = answering();
    open(dataOf({ items: { v1: marked(1) } }), model.port);
    await press(explain('get up'));
    const views = (): HTMLElement => screen.getByRole('navigation', { name: 'Library views' });
    await user.click(within(views()).getByRole('link', { name: 'My words' }));
    expect(await screen.findByRole('link', { name: 'Add word' })).toBeDefined();
    expect(screen.queryByText(fresh.memo)).toBeNull();
    await user.click(within(views()).getByRole('link', { name: 'Tricky' }));
    expect(await screen.findByRole('list', { name: 'Tricky' })).toBeDefined();
    shows(rowOf('get up'), fresh);
    await press(again('get up'));
    expect(model.request).toHaveBeenLastCalledWith(expect.objectContaining({ previous: fresh }));
  });

  test('a fresh explanation goes on an account change', async () => {
    let emit: (user: AuthUser | null) => void = () => undefined;
    const auth: AuthPort = {
      onChange: (listener) => {
        emit = listener;
        listener({ uid: 'learner-1', name: 'Ada Lovelace' });
        return () => undefined;
      },
      signIn: async () => undefined,
      reauthenticate: vi.fn(async () => undefined),
      signOut: async () => undefined,
      isAdmin: async () => false,
    };
    history.replaceState(null, '', '#/library/tricky');
    render(
      <App
        learner={fakeLearner({ status: 'fresh', data: dataOf({ items: { v1: marked(1) } }) })}
        auth={auth}
        profile={fakeProfile({ status: 'present', data: presentData })}
        model={answering().port}
      />,
    );
    await press(explain('get up'));
    shows(rowOf('get up'), fresh);
    act(() => emit({ uid: 'learner-2', name: 'Grace Hopper' }));
    expect(within(rowOf('get up')).queryByText(fresh.memo)).toBeNull();
    expect(within(rowOf('get up')).queryByText('The new explanation is above.')).toBeNull();
    expect(explain('get up')).toBeDefined();
  });

  test('a reload with a different stored explanation replaces a fresh one and goes as previous', async () => {
    const stored = { memo: 'Stare memo.', compare: 'Stare porównanie.', examples: ['Old one.', 'Old two.', 'Old three.'] };
    const newer = { memo: 'Nowsze memo.', compare: 'Nowsze porównanie.', examples: ['New one.', 'New two.', 'New three.'] };
    const model = answering();
    const learner = liveLearner({ status: 'fresh', data: dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: stored } } }) });
    openWith(learner.port, model.port);
    await press(again('get up'));
    shows(rowOf('get up'), fresh);
    act(() => learner.emit({ status: 'fresh', data: dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: newer } } }) }));
    shows(rowOf('get up'), newer);
    await press(again('get up'));
    expect(model.request).toHaveBeenLastCalledWith(expect.objectContaining({ previous: newer }));
  });

  test('a result that arrives after a reload during the call shows with its done line and goes as previous', async () => {
    const stored = { memo: 'Stare memo.', compare: 'Stare porównanie.', examples: ['Old one.', 'Old two.', 'Old three.'] };
    const newer = { memo: 'Nowsze memo.', compare: 'Nowsze porównanie.', examples: ['New one.', 'New two.', 'New three.'] };
    const pending = deferred<{ data: unknown }>();
    const model = fakeModel(() => pending.promise);
    const learner = liveLearner({ status: 'fresh', data: dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: stored } } }) });
    openWith(learner.port, model.port);
    await press(again('get up'));
    act(() => learner.emit({ status: 'fresh', data: dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: newer } } }) }));
    await act(async () => pending.resolve({ data: fresh }));
    shows(rowOf('get up'), fresh);
    expect(within(rowOf('get up')).getByText('The new explanation is above.')).toBeDefined();
    model.request.mockResolvedValue({ data: fresh });
    await press(again('get up'));
    expect(model.request).toHaveBeenLastCalledWith(expect.objectContaining({ previous: fresh }));
  });

  test('a result that arrives after a reload while the view is closed shows on return and goes as previous', async () => {
    const user = userEvent.setup();
    const stored = { memo: 'Stare memo.', compare: 'Stare porównanie.', examples: ['Old one.', 'Old two.', 'Old three.'] };
    const newer = { memo: 'Nowsze memo.', compare: 'Nowsze porównanie.', examples: ['New one.', 'New two.', 'New three.'] };
    const pending = deferred<{ data: unknown }>();
    const model = fakeModel(() => pending.promise);
    const learner = liveLearner({ status: 'fresh', data: dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: stored } } }) });
    openWith(learner.port, model.port);
    await press(again('get up'));
    const views = (): HTMLElement => screen.getByRole('navigation', { name: 'Library views' });
    await user.click(within(views()).getByRole('link', { name: 'My words' }));
    expect(await screen.findByRole('link', { name: 'Add word' })).toBeDefined();
    act(() => learner.emit({ status: 'fresh', data: dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: newer } } }) }));
    await act(async () => pending.resolve({ data: fresh }));
    await user.click(within(views()).getByRole('link', { name: 'Tricky' }));
    expect(await screen.findByRole('list', { name: 'Tricky' })).toBeDefined();
    shows(rowOf('get up'), fresh);
    model.request.mockResolvedValue({ data: fresh });
    await press(again('get up'));
    expect(model.request).toHaveBeenLastCalledWith(expect.objectContaining({ previous: fresh }));
  });

  test('a result that arrives after a reload reached the learner data but before its render shows with its done line', async () => {
    const stored = { memo: 'Stare memo.', compare: 'Stare porównanie.', examples: ['Old one.', 'Old two.', 'Old three.'] };
    const newer = { memo: 'Nowsze memo.', compare: 'Nowsze porównanie.', examples: ['New one.', 'New two.', 'New three.'] };
    const pending = deferred<{ data: unknown }>();
    const model = fakeModel(() => pending.promise);
    const learner = liveLearner({ status: 'fresh', data: dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: stored } } }) });
    openWith(learner.port, model.port);
    await press(again('get up'));
    await act(async () => {
      learner.emit({ status: 'fresh', data: dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: newer } } }) });
      pending.resolve({ data: fresh });
      await new Promise((settled) => setTimeout(settled, 0));
      expect(screen.queryByText(newer.memo)).toBeNull();
      expect(screen.getByText(stored.memo)).toBeDefined();
    });
    shows(rowOf('get up'), fresh);
    expect(within(rowOf('get up')).getByText('The new explanation is above.')).toBeDefined();
    model.request.mockResolvedValue({ data: fresh });
    await press(again('get up'));
    expect(model.request).toHaveBeenLastCalledWith(expect.objectContaining({ previous: fresh }));
  });

  test('a result that arrives after an account change does not show for the next account', async () => {
    let emit: (user: AuthUser | null) => void = () => undefined;
    const auth: AuthPort = {
      onChange: (listener) => {
        emit = listener;
        listener({ uid: 'learner-1', name: 'Ada Lovelace' });
        return () => undefined;
      },
      signIn: async () => undefined,
      reauthenticate: vi.fn(async () => undefined),
      signOut: async () => undefined,
      isAdmin: async () => false,
    };
    const pending = deferred<{ data: unknown }>();
    history.replaceState(null, '', '#/library/tricky');
    render(
      <App
        learner={fakeLearner({ status: 'fresh', data: dataOf({ items: { v1: marked(1) } }) })}
        auth={auth}
        profile={fakeProfile({ status: 'present', data: presentData })}
        model={fakeModel(() => pending.promise).port}
      />,
    );
    await press(explain('get up'));
    act(() => emit({ uid: 'learner-2', name: 'Grace Hopper' }));
    await act(async () => pending.resolve({ data: fresh }));
    expect(within(rowOf('get up')).queryByText(fresh.memo)).toBeNull();
    expect(within(rowOf('get up')).queryByText('The new explanation is above.')).toBeNull();
    expect(explain('get up')).toBeDefined();
  });

  test('a reload with the same stored explanation keeps a fresh one', async () => {
    const stored = { memo: 'Stare memo.', compare: 'Stare porównanie.', examples: ['Old one.', 'Old two.', 'Old three.'] };
    const model = answering();
    const learner = liveLearner({ status: 'fresh', data: dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: stored } } }) });
    openWith(learner.port, model.port);
    await press(again('get up'));
    act(() => learner.emit({ status: 'fresh', data: dataOf({ items: { v1: marked(1) }, explanations: { items: { v1: { ...stored } } } }) }));
    shows(rowOf('get up'), fresh);
    await press(again('get up'));
    expect(model.request).toHaveBeenLastCalledWith(expect.objectContaining({ previous: fresh }));
  });

  test('a refusal on one row moves focus from another row busy button to the lead', async () => {
    const first = deferred<void>();
    const second = deferred<{ data: unknown }>();
    const replies = [
      async (): Promise<{ data: unknown }> => {
        await first.promise;
        throw new FunctionsError('resource-exhausted', 'x');
      },
      (): Promise<{ data: unknown }> => second.promise,
    ];
    open(dataOf({ items: { v1: marked(1), c1: marked(2) } }), fakeModel(() => (replies.shift() as () => Promise<{ data: unknown }>)()).port);
    await press(explain('get up'));
    const other = explain('She WORKS here.');
    other.focus();
    await press(other);
    expect(document.activeElement).toBe(other);
    await act(async () => {
      first.resolve();
      await new Promise((settled) => setTimeout(settled, 0));
    });
    expect(screen.queryByRole('button', { name: /^Explain/ })).toBeNull();
    const lead = screen.getByText(/^Tricky tasks come back at least every 7 days/);
    expect(document.activeElement).toBe(lead);
    await act(async () => second.resolve({ data: fresh }));
    expect(document.activeElement).toBe(lead);
  });

  test.skip('a fresh explanation stays after Practise tricky and the return to the list', async () => {
    const user = userEvent.setup();
    open(dataOf({ items: { v1: marked(1) } }), answering().port);
    await press(explain('get up'));
    shows(rowOf('get up'), fresh);
    await user.click(screen.getByRole('button', { name: 'Practise tricky' }));
    expect(screen.queryByText(fresh.memo)).toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'get up{Enter}');
    await user.click(screen.getByRole('button', { name: 'End' }));
    expect(await screen.findByRole('list', { name: 'Tricky' })).toBeDefined();
    shows(rowOf('get up'), fresh);
    expect(again('get up')).toBeDefined();
  });

  test('an empty marked list shows no Explain status line', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    open(dataOf({ items: { v1: stateOf(null) } }), answering().port);
    expect(screen.getByText('No tricky tasks yet. Mark a task as tricky in More after an answer, or in a lesson.')).toBeDefined();
    expect(screen.queryByText('Explanations need a connection.')).toBeNull();
  });
});
