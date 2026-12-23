import type { Word, WordPage } from '@repentitor/core/store/words';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort } from '../learner/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner, liveLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

const word = (native: string, en: string, at: string): Word => ({ native, en, example: '', note: '', accept: [], at: Date.parse(at) });

const page = (words: Record<string, Word>): WordPage => ({ schemaVersion: 1, updatedAt: null, words }) as unknown as WordPage;

const data = (words: Record<string, Word>): LearnerData => ({ lessons: {}, progress: {}, words: { '2026-02': page(words) }, removed: {}, stats: {} });

const three = (): LearnerData =>
  data({
    w1: word('kot', 'cat', '2026-02-04T23:30:00Z'),
    w2: word('pies', '', '2026-02-06T10:00:00Z'),
    w3: word('dom', 'House', '2026-02-01T10:00:00Z'),
  });

function open(learner: LearnerPort = fakeLearner({ status: 'fresh', data: three() })): LearnerPort {
  history.replaceState(null, '', '#/library/words');
  render(<App learner={learner} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
  return learner;
}

const main = (): HTMLElement => screen.getByRole('main');

const rows = (): HTMLElement[] => within(within(main()).getByRole('list')).getAllByRole('link');

const practise = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Practise own words' });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('My words: the list newest first, words without English stay out of review, word search, practise own words, two-click delete', () => {
  test('the band holds the Library title and the view switch marks My words as current', () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toBeDefined();
    const views = screen.getByRole('navigation', { name: 'Library views' });
    expect(within(views).getByRole('link', { name: 'My words' }).getAttribute('aria-current')).toBe('page');
    expect(within(views).getByRole('link', { name: 'Lessons' }).getAttribute('aria-current')).toBeNull();
  });

  test('rows come newest first and link to the word form', () => {
    open();
    expect(rows().map((row) => row.getAttribute('href'))).toEqual(['#/library/words/w2', '#/library/words/w1', '#/library/words/w3']);
  });

  test('a row shows the English, the native text and Added with the learner date', () => {
    open();
    const cat = rows()[1] as HTMLElement;
    expect(within(cat).getByText('cat')).toBeDefined();
    expect(within(cat).getByText('kot')).toBeDefined();
    expect(within(cat).getByText('Added Feb 5')).toBeDefined();
  });

  test('a word without English shows No English yet and the chip Out of review', () => {
    open();
    const dog = rows()[0] as HTMLElement;
    expect(within(dog).getByText('No English yet')).toBeDefined();
    expect(within(dog).getByText('pies')).toBeDefined();
    expect(within(dog).getByText('Out of review')).toBeDefined();
    expect(within(rows()[1] as HTMLElement).queryByText('Out of review')).toBeNull();
    expect(screen.getByText('A word without English stays out of review. Add the English to practise it.')).toBeDefined();
  });

  test('the English title is marked en and the native text is marked with the profile language', () => {
    open();
    const cat = rows()[1] as HTMLElement;
    expect(within(cat).getByText('cat').getAttribute('lang')).toBe('en');
    expect(within(cat).getByText('kot').getAttribute('lang')).toBe('pl');
    expect(within(cat).getByText('kot').getAttribute('dir')).toBe('auto');
  });

  test('the No English yet title has no lang and the native text is marked with the profile language', () => {
    open();
    const dog = rows()[0] as HTMLElement;
    expect(within(dog).getByText('No English yet').hasAttribute('lang')).toBe(false);
    expect(within(dog).getByText('pies').getAttribute('lang')).toBe('pl');
    expect(within(dog).getByText('pies').getAttribute('dir')).toBe('auto');
  });

  test('the search filters on native and English text, case-insensitive', async () => {
    const user = userEvent.setup();
    open();
    const search = screen.getByRole('searchbox', { name: 'Search my words' });
    await user.type(search, 'HOUSE');
    expect(rows().map((row) => row.getAttribute('href'))).toEqual(['#/library/words/w3']);
    await user.clear(search);
    await user.type(search, 'PIE');
    expect(rows().map((row) => row.getAttribute('href'))).toEqual(['#/library/words/w2']);
  });

  test('a search without a match shows one line', async () => {
    const user = userEvent.setup();
    open();
    await user.type(screen.getByRole('searchbox', { name: 'Search my words' }), ' xyz ');
    expect(screen.getByText('No words match “xyz”')).toBeDefined();
    expect(within(main()).queryByRole('list')).toBeNull();
  });

  test('Practise own words starts a session with the native text of a trainable word', async () => {
    const user = userEvent.setup();
    open(
      fakeLearner({ status: 'fresh', data: data({ w1: word('kot', 'cat', '2026-02-04T23:30:00Z'), w2: word('pies', '', '2026-02-06T10:00:00Z') }) }),
    );
    await waitFor(() => expect(practise().disabled).toBe(false));
    await user.click(practise());
    expect(screen.getByText('1 of 1')).toBeDefined();
    expect(screen.getByText('kot')).toBeDefined();
  });

  test.skip('a Practise own words session counts as an own session', async () => {
    const user = userEvent.setup();
    const learner = open(fakeLearner({ status: 'fresh', data: data({ w1: word('kot', 'cat', '2026-02-04T23:30:00Z') }) }));
    await waitFor(() => expect(practise().disabled).toBe(false));
    await user.click(practise());
    await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'cat{Enter}');
    await user.click(screen.getByRole('button', { name: 'End' }));
    const modes = vi
      .mocked(learner.write)
      .mock.calls.flatMap(([ops]) => ops.flatMap((op) => op.fields))
      .flatMap(({ path }) => (path[2] === 'telemetry' && path[3] === 'sessions' ? [String(path[4])] : []));
    expect(modes).toEqual(['own']);
  });

  test('Practise own words is disabled when no word is trainable', async () => {
    const { port, emit } = liveLearner({ status: 'fresh', data: data({ w1: word('kot', 'cat', '2026-02-04T23:30:00Z') }) });
    open(port);
    await waitFor(() => expect(practise().disabled).toBe(false));
    emit({ status: 'fresh', data: data({ w1: word('kot', '', '2026-02-04T23:30:00Z') }) });
    await waitFor(() => expect(practise().disabled).toBe(true));
  });

  test('Add word links to the new word form', () => {
    open();
    expect(screen.getByRole('link', { name: 'Add word' }).getAttribute('href')).toBe('#/library/words/new');
  });

  test('an empty list shows one line and Add word, without search and Practise', () => {
    open(fakeLearner({ status: 'fresh', data: { lessons: {}, progress: {}, words: {}, removed: {}, stats: {} } }));
    expect(screen.getByText('No words yet. Add a word you met outside your lessons.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Add word' }).getAttribute('href')).toBe('#/library/words/new');
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Practise own words' })).toBeNull();
  });

  test('the view shows Loading while the learner state loads', () => {
    open(fakeLearner({ status: 'loading' }));
    expect(screen.getByText('Loading…')).toBeDefined();
  });
});
