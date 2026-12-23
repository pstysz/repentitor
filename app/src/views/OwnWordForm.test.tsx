import { wordPagePath } from '@repentitor/core/store/paths';
import type { Word, WordPage } from '@repentitor/core/store/words';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FunctionsError } from 'firebase/functions';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort, WriteOp } from '../learner/port.ts';
import type { ModelPort } from '../model/ModelCalls.tsx';

import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

const stored: Word = { native: 'kot', en: 'cat', example: 'A cat sleeps.', note: 'pet', accept: ['kitty'], at: Date.parse('2026-02-04T10:00:00Z') };

const data = (): LearnerData => ({
  lessons: {},
  progress: {},
  words: { '2026-02': { schemaVersion: 1, updatedAt: null, words: { w1: stored } } as unknown as WordPage },
  removed: {},
  stats: {},
});

function open(hash: string, learner: LearnerPort = fakeLearner({ status: 'fresh', data: data() }), model?: ModelPort): LearnerPort {
  history.replaceState(null, '', hash);
  render(<App learner={learner} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} model={model} />);
  return learner;
}

const wordFields = (learner: LearnerPort): { op: WriteOp; id: string; value: unknown }[] =>
  vi
    .mocked(learner.write)
    .mock.calls.flatMap(([ops]) => ops)
    .flatMap((op) => op.fields.filter(({ path }) => path[0] === 'words').map(({ path, value }) => ({ op, id: String(path[1]), value })));

const save = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });

const native = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: 'Polish Required' });

const variants = (): HTMLInputElement[] => screen.getAllByRole<HTMLInputElement>('textbox', { name: 'Accepted variants' });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Own word form: Polish required, English, example, note', () => {
  test('the band holds Back to My words and the title Add word', () => {
    open('#/library/words/new');
    const header = screen.getByRole('heading', { level: 1 }).closest('header') as HTMLElement;
    expect(within(header).getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/library/words');
    expect(within(header).getByRole('heading', { level: 1, name: 'Add word' })).toBeDefined();
  });

  test('the native field is labelled with the native language and Required', () => {
    open('#/library/words/new');
    expect(native().value).toBe('');
    expect(screen.getByText('Required')).toBeDefined();
    expect(screen.getByText('Without English the word stays out of review.')).toBeDefined();
    expect(variants()).toHaveLength(3);
    expect(variants()[0]?.placeholder).toBe('Another answer that counts');
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  test('the native word and the note carry the native language', () => {
    open('#/library/words/new');
    expect(native().getAttribute('lang')).toBe('pl');
    expect(native().getAttribute('dir')).toBe('auto');
    expect(screen.getByRole('textbox', { name: 'Note' }).getAttribute('lang')).toBe('pl');
    expect(screen.getByRole('textbox', { name: 'Note' }).getAttribute('dir')).toBe('auto');
  });

  test('Save is disabled while the native text is blank', async () => {
    const user = userEvent.setup();
    open('#/library/words/new');
    expect(save().disabled).toBe(true);
    await user.type(native(), 'kot');
    await waitFor(() => expect(save().disabled).toBe(false));
    await user.clear(native());
    await user.type(native(), '   ');
    expect(save().disabled).toBe(true);
  });

  test('Add: Save writes the trimmed fields without blank variants and returns to My words', async () => {
    const user = userEvent.setup();
    const learner = open('#/library/words/new');
    await user.type(native(), '  pies ');
    await user.type(screen.getByRole('textbox', { name: 'English' }), ' dog ');
    await user.type(screen.getByRole('textbox', { name: 'Example' }), ' A dog barks. ');
    await user.type(screen.getByRole('textbox', { name: 'Note' }), ' animal ');
    await user.type(variants()[0] as HTMLInputElement, ' hound ');
    await user.type(variants()[1] as HTMLInputElement, '   ');
    await user.type(variants()[2] as HTMLInputElement, 'pup');
    await waitFor(() => expect(save().disabled).toBe(false));
    await user.click(save());
    const [written] = wordFields(learner);
    expect(written?.id).not.toBe('w1');
    expect(written?.value).toEqual({
      kind: 'value',
      value: { native: 'pies', en: 'dog', example: 'A dog barks.', note: 'animal', accept: ['hound', 'pup'], at: expect.any(Number) },
    });
    expect(location.hash).toBe('#/library/words');
    expect(screen.getByRole('link', { name: /dog/ }).getAttribute('href')).toBe(`#/library/words/${written?.id}`);
  });

  test('Edit: a row opens the filled form and Save writes the same id and returns to My words', async () => {
    const user = userEvent.setup();
    const learner = open('#/library/words');
    await user.click(screen.getByRole('link', { name: /cat/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'Edit word' })).toBeDefined();
    expect(native().value).toBe('kot');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'English' }).value).toBe('cat');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Example' }).value).toBe('A cat sleeps.');
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Note' }).value).toBe('pet');
    expect(variants().map((input) => input.value)).toEqual(['kitty', '', '']);
    const english = screen.getByRole('textbox', { name: 'English' });
    await user.clear(english);
    await user.type(english, 'tomcat');
    await waitFor(() => expect(save().disabled).toBe(false));
    await user.click(save());
    const [written] = wordFields(learner);
    expect(written?.op.path).toBe(wordPagePath('learner-1', '2026-02'));
    expect(written?.id).toBe('w1');
    expect(written?.value).toEqual({ kind: 'value', value: { ...stored, en: 'tomcat' } });
    expect(location.hash).toBe('#/library/words');
  });

  test('Delete alone writes nothing and shows Confirm with the note', async () => {
    const user = userEvent.setup();
    const learner = open('#/library/words/w1');
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Delete' }).disabled).toBe(false));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDefined();
    expect(screen.getByText('Deleting removes the word and its progress. Back keeps it.')).toBeDefined();
    expect(wordFields(learner)).toEqual([]);
  });

  test('Delete then Confirm writes the delete op and returns to My words', async () => {
    const user = userEvent.setup();
    const learner = open('#/library/words/w1');
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Delete' }).disabled).toBe(false));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(wordFields(learner).map(({ id, value }) => ({ id, value }))).toEqual([{ id: 'w1', value: { kind: 'delete' } }]);
    expect(location.hash).toBe('#/library/words');
    expect(screen.getByText('No words yet. Add a word you met outside your lessons.')).toBeDefined();
  });

  test.each(['#/library/words/nope', '#/library/words/constructor'])('an unknown id after a fresh load shows the not found notice for %s', (hash) => {
    open(hash);
    expect(screen.getByText('This word does not exist.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Go to My words' }).getAttribute('href')).toBe('#/library/words');
  });

  test('an unknown id shows Loading while the learner state loads', () => {
    open('#/library/words/nope', fakeLearner({ status: 'loading' }));
    expect(screen.getByText('Loading…')).toBeDefined();
    expect(screen.queryByText('This word does not exist.')).toBeNull();
  });
});

describe('Own word form: Suggest with Claude', () => {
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

  const suggested = { en: 'dog', example: 'A dog barks.', note: 'animal', accept: ['hound', 'pup', 'doggy'] };

  const answering = (data: unknown = suggested): ReturnType<typeof fakeModel> => fakeModel(() => Promise.resolve({ data }));

  const openNew = (model: ModelPort): LearnerPort => open('#/library/words/new', undefined, model);

  const suggest = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Suggest with Claude' });

  const english = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: 'English' });

  const example = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: 'Example' });

  const note = (): HTMLTextAreaElement => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Note' });

  const type = (input: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
    fireEvent.change(input, { target: { value } });
  };

  const values = (): string[] => [english().value, example().value, note().value, ...variants().map((input) => input.value)];

  const press = async (): Promise<void> => {
    await act(async () => fireEvent.click(suggest()));
  };

  const describes = (line: HTMLElement): void => {
    expect(suggest().getAttribute('aria-describedby')).toBe(line.id);
    expect(screen.getAllByRole('status').some((region) => region.contains(line))).toBe(true);
  };

  test('the button sits under the native field and fills only the empty fields', async () => {
    openNew(answering().port);
    expect(native().compareDocumentPosition(suggest()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(suggest().compareDocumentPosition(english()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    type(native(), 'pies');
    type(english(), 'hound dog');
    await press();
    expect(values()).toEqual(['hound dog', 'A dog barks.', 'animal', 'hound', 'pup', 'doggy']);
  });

  test('an echoed variant adds no variant when one slot is filled', async () => {
    openNew(answering({ ...suggested, accept: ['kitty'] }).port);
    type(native(), 'kot');
    type(variants()[1] as HTMLInputElement, 'kitty');
    await press();
    expect(variants().map((input) => input.value)).toEqual(['', 'kitty', '']);
  });

  test('English, example, note and one variant filled disable the button with the nothing-to-fill line', () => {
    openNew(answering().port);
    type(native(), 'pies');
    type(english(), 'dog');
    type(example(), 'A dog barks.');
    type(note(), 'animal');
    type(variants()[2] as HTMLInputElement, 'pup');
    expect(suggest().getAttribute('aria-disabled')).toBe('true');
    describes(screen.getByText('Nothing left to fill. Claude adds variants only when all three are empty.'));
  });

  test('the edit state shows the button and a full stored word disables it from the start', () => {
    open('#/library/words/w1', undefined, answering().port);
    expect(screen.getByRole('heading', { level: 1, name: 'Edit word' })).toBeDefined();
    expect(suggest().getAttribute('aria-disabled')).toBe('true');
    describes(screen.getByText('Nothing left to fill. Claude adds variants only when all three are empty.'));
  });

  test('a variant typed during the call blocks the variant fill', async () => {
    const pending = deferred<{ data: unknown }>();
    openNew(fakeModel(() => pending.promise).port);
    type(native(), 'pies');
    await press();
    type(variants()[2] as HTMLInputElement, 'pup');
    await act(async () => pending.resolve({ data: suggested }));
    expect(values()).toEqual(['dog', 'A dog barks.', 'animal', '', '', 'pup']);
  });

  test('the request holds the trimmed fields, the filled variants and the profile', async () => {
    const model = answering();
    openNew(model.port);
    type(native(), '  pies ');
    type(english(), ' dog ');
    type(note(), ' animal ');
    type(variants()[1] as HTMLInputElement, ' hound ');
    type(variants()[2] as HTMLInputElement, '   ');
    await press();
    expect(model.port.callable).toHaveBeenCalledWith('suggestWord', expect.any(Number));
    expect(model.request).toHaveBeenCalledExactlyOnceWith({
      word: { native: 'pies', en: 'dog', example: '', note: 'animal', accept: ['hound'] },
      profile: { nativeLanguage: 'pl', level: 'B1' },
    });
  });

  test('the fill writes nothing until Save', async () => {
    const learner = openNew(answering().port);
    type(native(), 'pies');
    await press();
    expect(english().value).toBe('dog');
    expect(wordFields(learner)).toEqual([]);
    expect(location.hash).toBe('#/library/words/new');
    await act(async () => fireEvent.click(save()));
    expect(wordFields(learner).map(({ value }) => value)).toEqual([
      { kind: 'value', value: { native: 'pies', ...suggested, at: expect.any(Number) } },
    ]);
  });

  test('the button is disabled while the native text is blank', () => {
    openNew(answering().port);
    expect(suggest().getAttribute('aria-disabled')).toBe('true');
    describes(screen.getByText('Type the word first.'));
    type(native(), '   ');
    expect(suggest().getAttribute('aria-disabled')).toBe('true');
    type(native(), 'pies');
    expect(suggest().getAttribute('aria-disabled')).toBeNull();
    expect(screen.queryByText('Type the word first.')).toBeNull();
  });

  test('busy shows the busy line and disables the button', async () => {
    const pending = deferred<{ data: unknown }>();
    openNew(fakeModel(() => pending.promise).port);
    type(native(), 'pies');
    await press();
    expect(suggest().getAttribute('aria-disabled')).toBe('true');
    expect(suggest().getAttribute('aria-busy')).toBe('true');
    describes(screen.getByText('Writing a suggestion…'));
    await act(async () => pending.resolve({ data: suggested }));
    expect(screen.queryByText('Writing a suggestion…')).toBeNull();
    expect(suggest().getAttribute('aria-busy')).toBeNull();
  });

  test('a failed call shows the failed line and keeps the button enabled', async () => {
    openNew(fakeModel(() => Promise.reject(new FunctionsError('failed-precondition', 'x'))).port);
    type(native(), 'pies');
    await press();
    expect(suggest().getAttribute('aria-disabled')).toBeNull();
    describes(screen.getByText('No suggestion this time. Try again later.'));
    expect(values()).toEqual(['', '', '', '', '', '']);
  });

  test('offline hides the button and says why', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    openNew(answering().port);
    expect(screen.queryByRole('button', { name: 'Suggest with Claude' })).toBeNull();
    expect(screen.getByText('Word suggestion needs a connection.').querySelector('svg')).not.toBeNull();
  });

  test('a refusal without a retry time hides the button and says it is off', async () => {
    openNew(fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x'))).port);
    type(native(), 'pies');
    await press();
    expect(screen.queryByRole('button', { name: 'Suggest with Claude' })).toBeNull();
    expect(screen.getByText('Word suggestion is off until you reopen the app.')).toBeDefined();
    expect(screen.queryByText('No suggestion this time. Try again later.')).toBeNull();
  });

  test('a burst wait disables the button with the local time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 11, 2, 12, 0, 0));
    const retryAt = Date.UTC(2026, 11, 2, 13, 0, 0);
    try {
      openNew(fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x', { retryAt }))).port);
      type(native(), 'pies');
      await press();
      expect(suggest().getAttribute('aria-disabled')).toBe('true');
      describes(screen.getByText('Word suggestion is back at 14:00.'));
      expect(screen.queryByText('No suggestion this time. Try again later.')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  const pressFocused = async (request: () => Promise<{ data: unknown }>): Promise<{ button: HTMLButtonElement; model: ReturnType<typeof vi.fn> }> => {
    const model = fakeModel(request);
    openNew(model.port);
    type(native(), 'pies');
    const button = suggest();
    button.focus();
    await press();
    return { button, model: model.request };
  };

  const statusOf = (text: string): HTMLElement => screen.getByText(text).closest('[role="status"]') as HTMLElement;

  test('the button keeps focus and ignores presses during the call and in a wait', async () => {
    let fail: () => void = () => undefined;
    const retryAt = Date.now() + 60 * 60 * 1000;
    const { button, model } = await pressFocused(
      () => new Promise((_resolve, reject) => (fail = () => reject(new FunctionsError('resource-exhausted', 'x', { retryAt })))),
    );
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
    await press();
    expect(model).toHaveBeenCalledOnce();
    await act(async () => fail());
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
  });

  test('a refusal without a retry time moves focus from the hidden button to the status line', async () => {
    await pressFocused(() => Promise.reject(new FunctionsError('resource-exhausted', 'x')));
    expect(screen.queryByRole('button', { name: 'Suggest with Claude' })).toBeNull();
    expect(document.activeElement).toBe(statusOf('Word suggestion is off until you reopen the app.'));
  });

  test('going offline during the call moves focus to the status line at once', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    await pressFocused(() => new Promise(() => undefined));
    online.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.queryByRole('button', { name: 'Suggest with Claude' })).toBeNull();
    expect(document.activeElement).toBe(statusOf('Word suggestion needs a connection.'));
  });

  test('a field typed into during the call keeps the learner text', async () => {
    const pending = deferred<{ data: unknown }>();
    openNew(fakeModel(() => pending.promise).port);
    type(native(), 'pies');
    await press();
    type(english(), 'hound dog');
    type(note(), 'my note');
    await act(async () => pending.resolve({ data: suggested }));
    expect(values()).toEqual(['hound dog', 'A dog barks.', 'my note', 'hound', 'pup', 'doggy']);
  });

  test('the done line shows after a fill and goes on the next change', async () => {
    openNew(answering().port);
    type(native(), 'pies');
    await press();
    expect(suggest().getAttribute('aria-disabled')).toBe('true');
    describes(screen.getByText('Claude filled the empty fields. Check them before you save.'));
    expect(screen.queryByText('Nothing left to fill. Claude adds variants only when all three are empty.')).toBeNull();
    type(note(), 'animal, pet');
    expect(screen.queryByText('Claude filled the empty fields. Check them before you save.')).toBeNull();
    expect(suggest().getAttribute('aria-disabled')).toBe('true');
    describes(screen.getByText('Nothing left to fill. Claude adds variants only when all three are empty.'));
  });

  test('a field cleared during the call stays empty when the answer echoes it', async () => {
    const pending = deferred<{ data: unknown }>();
    openNew(fakeModel(() => pending.promise).port);
    type(native(), 'pies');
    type(english(), 'dog');
    await press();
    type(english(), '');
    await act(async () => pending.resolve({ data: suggested }));
    expect(values()).toEqual(['', 'A dog barks.', 'animal', 'hound', 'pup', 'doggy']);
  });

  test('a variant cleared during the call stays empty when the answer echoes it', async () => {
    const pending = deferred<{ data: unknown }>();
    openNew(fakeModel(() => pending.promise).port);
    type(native(), 'pies');
    type(variants()[0] as HTMLInputElement, 'hound');
    await press();
    type(variants()[0] as HTMLInputElement, '');
    await act(async () => pending.resolve({ data: { ...suggested, accept: ['hound'] } }));
    expect(variants().map((input) => input.value)).toEqual(['', '', '']);
  });

  test('a native word changed during the call drops the answer', async () => {
    const pending = deferred<{ data: unknown }>();
    openNew(fakeModel(() => pending.promise).port);
    type(native(), 'pies');
    await press();
    type(native(), 'kot');
    await act(async () => pending.resolve({ data: suggested }));
    expect(values()).toEqual(['', '', '', '', '', '']);
    expect(screen.queryByText('Claude filled the empty fields. Check them before you save.')).toBeNull();
    expect(screen.queryByText('Writing a suggestion…')).toBeNull();
    expect(suggest().getAttribute('aria-disabled')).toBeNull();
  });

  test('the failed line goes on the next change', async () => {
    openNew(fakeModel(() => Promise.reject(new FunctionsError('failed-precondition', 'x'))).port);
    type(native(), 'pies');
    await press();
    expect(screen.getByText('No suggestion this time. Try again later.')).toBeDefined();
    type(english(), 'dog');
    expect(screen.queryByText('No suggestion this time. Try again later.')).toBeNull();
    expect(suggest().getAttribute('aria-disabled')).toBeNull();
  });

  test('a fill without variants keeps the button enabled with the done line', async () => {
    openNew(answering({ ...suggested, accept: [] }).port);
    type(native(), 'pies');
    await press();
    expect(variants().map((input) => input.value)).toEqual(['', '', '']);
    expect(suggest().getAttribute('aria-disabled')).toBeNull();
    describes(screen.getByText('Claude filled the empty fields. Check them before you save.'));
  });
});
