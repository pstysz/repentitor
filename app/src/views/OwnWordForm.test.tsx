import { wordPagePath } from '@repentitor/core/store/paths';
import type { Word, WordPage } from '@repentitor/core/store/words';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort, WriteOp } from '../learner/port.ts';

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

function open(hash: string, learner: LearnerPort = fakeLearner({ status: 'fresh', data: data() })): LearnerPort {
  history.replaceState(null, '', hash);
  render(<App learner={learner} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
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
