import { ankiText } from '@repentitor/core/export/anki';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { Word, WordPage } from '@repentitor/core/store/words';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { FunctionsError } from 'firebase/functions';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData } from '../learner/port.ts';
import type { ModelPort } from '../model/ModelCalls.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

const exported = {
  format: 'repentitor-export',
  version: 1,
  exportedAt: '2026-12-02T23:30:00.000Z',
  auth: {
    uid: 'u1',
    email: 'ada@example.com',
    displayName: 'Ada',
    providerIds: ['google.com'],
    creationTime: '2026-01-01T10:00:00.000Z',
    lastSignInTime: null,
  },
  documents: { 'accounts/u1': { uiLanguage: 'en' } },
};

const json = JSON.stringify(exported, null, 2);

const fileName = 'repentitor-export-2026-12-03.json';

function fakeModel(request: (data: unknown) => Promise<{ data: unknown }>): { port: ModelPort; request: ReturnType<typeof vi.fn> } {
  const fn = vi.fn(request);
  return { port: { callable: vi.fn(() => fn) }, request: fn };
}

const answering = (): ReturnType<typeof fakeModel> => fakeModel(() => Promise.resolve({ data: exported }));

function open(model: ModelPort): void {
  history.replaceState(null, '', '#/export');
  render(
    <App
      learner={fakeLearner({ status: 'loading' })}
      auth={signedIn}
      profile={fakeProfile({ status: 'present', data: presentData })}
      model={model}
    />,
  );
}

const allData = () => within(screen.getByRole('region', { name: 'All my data' }));

const download = (): HTMLButtonElement => allData().getByRole<HTMLButtonElement>('button', { name: 'Download all my data' });

const show = (): HTMLButtonElement => allData().getByRole<HTMLButtonElement>('button', { name: 'Show as text' });

const off = (button: HTMLButtonElement): boolean => button.getAttribute('aria-disabled') === 'true';

const press = async (button: HTMLButtonElement): Promise<void> => {
  await act(async () => fireEvent.click(button));
};

let saved: { blob: Blob; href: string; name: string }[];
let revoked: string[];

beforeEach(() => {
  saved = [];
  revoked = [];
  let blob: Blob | undefined;
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  URL.createObjectURL = vi.fn((object: Blob | MediaSource) => {
    blob = object as Blob;
    return 'blob:export';
  });
  URL.revokeObjectURL = vi.fn((url: string) => {
    revoked.push(url);
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    if (blob !== undefined) saved.push({ blob, href: this.getAttribute('href') ?? '', name: this.download });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('JSON backup export', () => {
  test('the band holds Back to Profile and the title Export', () => {
    open(answering().port);
    const header = screen.getByRole('heading', { level: 1 }).closest('header') as HTMLElement;
    expect(within(header).getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/profile');
    expect(within(header).getByRole('heading', { level: 1, name: 'Export' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 2, name: 'All my data' })).toBeDefined();
    expect(screen.getByText('A JSON file with every part of your account: lessons, progress, words, days and reports.')).toBeDefined();
  });

  test('Download calls exportData once and saves the JSON under the account day', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const model = answering();
    open(model.port);
    await press(download());
    expect(model.port.callable).toHaveBeenCalledExactlyOnceWith('exportData', 70_000);
    expect(model.request).toHaveBeenCalledTimes(1);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.name).toBe(fileName);
    expect(saved[0]?.href).toBe('blob:export');
    expect(await saved[0]?.blob.text()).toBe(json);
    expect(revoked).toEqual([]);
    vi.advanceTimersByTime(59_999);
    expect(revoked).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(revoked).toEqual(['blob:export']);
  });

  test('a rate refusal shows the limit text', async () => {
    open(fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'EXPORT_RATE'))).port);
    await press(download());
    expect(screen.getByText('Too many exports. Try again in an hour.')).toBeDefined();
    expect(saved).toHaveLength(0);
    expect(off(download())).toBe(false);
  });

  test('another error shows the failed text', async () => {
    open(fakeModel(() => Promise.reject(new FunctionsError('internal', 'internal'))).port);
    await press(download());
    expect(screen.getByText('The export failed. Try again later.')).toBeDefined();
    expect(screen.queryByText('Too many exports. Try again in an hour.')).toBeNull();
    expect(saved).toHaveLength(0);
  });

  test('offline shows the reason and disables both buttons', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    open(answering().port);
    expect(screen.getByText('Export needs a connection.').querySelector('svg')).not.toBeNull();
    expect(off(download())).toBe(true);
    expect(off(show())).toBe(true);
    const reason = download().getAttribute('aria-describedby');
    expect(document.getElementById(reason ?? '')?.textContent).toBe('Export needs a connection.');
    expect(show().getAttribute('aria-describedby')).toBe(reason);
    expect(document.getElementById(reason ?? '')?.closest('[role="status"]')).not.toBeNull();
  });

  test('going offline disables both buttons until the connection is back', () => {
    open(answering().port);
    expect(off(download())).toBe(false);
    act(() => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
    });
    expect(off(download())).toBe(true);
    expect(off(show())).toBe(true);
    act(() => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(off(download())).toBe(false);
    expect(screen.queryByText('Export needs a connection.')).toBeNull();
  });

  test('a busy export disables both buttons', async () => {
    let finish: (value: { data: unknown }) => void = () => undefined;
    open(fakeModel(() => new Promise((resolve) => (finish = resolve))).port);
    await press(download());
    expect(off(download())).toBe(true);
    expect(download().getAttribute('aria-busy')).toBe('true');
    expect(off(show())).toBe(true);
    await act(async () => finish({ data: exported }));
    expect(off(download())).toBe(false);
    expect(saved).toHaveLength(1);
  });

  test('a busy Show as text shows a spinner', async () => {
    let finish: (value: { data: unknown }) => void = () => undefined;
    open(fakeModel(() => new Promise((resolve) => (finish = resolve))).port);
    expect(show().querySelector('[aria-hidden="true"]')).toBeNull();
    await press(show());
    expect(show().getAttribute('aria-busy')).toBe('true');
    expect(show().querySelector('[aria-hidden="true"]')).not.toBeNull();
    await act(async () => finish({ data: exported }));
    expect(show().querySelector('[aria-hidden="true"]')).toBeNull();
  });

  describe.each([
    ['Download all my data', download, show],
    ['Show as text', show, download],
  ])('%s during its own call', (_name, button, other) => {
    test.each(['success', 'failure'])('keeps the focus and sends one request up to a %s', async (outcome) => {
      let finish: () => void = () => undefined;
      const model = fakeModel(
        () =>
          new Promise((resolve, reject) => {
            finish = () => (outcome === 'success' ? resolve({ data: exported }) : reject(new FunctionsError('internal', 'internal')));
          }),
      );
      open(model.port);
      button().focus();
      await press(button());
      await press(button());
      expect(model.request).toHaveBeenCalledTimes(1);
      expect(button().disabled).toBe(false);
      expect(off(button())).toBe(true);
      expect(document.activeElement).toBe(button());
      expect(other().disabled).toBe(false);
      expect(off(other())).toBe(true);
      expect(other().getAttribute('aria-busy')).toBeNull();
      await act(async () => finish());
      expect(off(button())).toBe(false);
      expect(off(other())).toBe(false);
      expect(document.activeElement).toBe(button());
    });

    test('does not take a second press from a held Enter', () => {
      open(answering().port);
      expect(fireEvent.keyDown(button(), { key: 'Enter', repeat: true })).toBe(false);
      expect(fireEvent.keyDown(button(), { key: 'Tab', repeat: true })).toBe(true);
    });
  });
});

describe('Download fallback: a textarea with Copy', () => {
  test('Show as text opens a read-only textarea labelled by the file name', async () => {
    const model = answering();
    open(model.port);
    expect(show().getAttribute('aria-expanded')).toBe('false');
    expect(allData().queryByRole('textbox')).toBeNull();
    await press(show());
    expect(show().getAttribute('aria-expanded')).toBe('true');
    const text = screen.getByRole<HTMLTextAreaElement>('textbox', { name: fileName });
    expect(text.readOnly).toBe(true);
    expect(text.value).toBe(json);
    expect(model.request).toHaveBeenCalledTimes(1);
    expect(saved).toHaveLength(0);
    await press(show());
    expect(show().getAttribute('aria-expanded')).toBe('false');
    expect(allData().queryByRole('textbox')).toBeNull();
  });

  test('Copy writes the file to the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    open(answering().port);
    await press(show());
    await press(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(json);
  });

  test('a refused clipboard write selects the whole text', async () => {
    const writeText = vi.fn(() => Promise.reject(new Error('denied')));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    open(answering().port);
    await press(show());
    const text = screen.getByRole<HTMLTextAreaElement>('textbox', { name: fileName });
    expect(text.selectionEnd - text.selectionStart).toBe(0);
    await press(screen.getByRole('button', { name: 'Copy' }));
    expect(text.selectionStart).toBe(0);
    expect(text.selectionEnd).toBe(json.length);
  });

  test('a second action reuses the file with no second call', async () => {
    const model = answering();
    open(model.port);
    await press(download());
    await press(show());
    await press(download());
    expect(model.request).toHaveBeenCalledTimes(1);
    expect(saved).toHaveLength(2);
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: fileName }).value).toBe(json);
  });
});

type Item = LessonDoc['items'][number];

const vocab = (id: string, native: string, en: string, tags: string[] = []): Item => ({
  id,
  kind: 'vocab',
  native,
  en,
  accept: [en],
  alt: [],
  context: `Use ${en}.`,
  note: '',
  tags,
  source: 'tutor',
});

const correction: Item = {
  id: 'c1',
  kind: 'correction',
  native: 'NATIVE: I am hungry.',
  full: 'I am hungry.',
  answer: 'am',
  cloze: 'I ___ hungry.',
  accept: ['am'],
  alt: [],
  note: 'Use be.',
  tags: [],
  source: 'homework',
};

const lessonOf = (number: number, topic: string, items: Item[]): LessonDoc => ({
  schemaVersion: 1,
  id: `L0${number}`,
  kind: 'lesson',
  number,
  title: `Lesson ${number}`,
  topic,
  date: '2026-01-12',
  dateApprox: false,
  order: number,
  items,
  grammar: [],
  exercises: [],
  updatedAt: 1,
});

const first = lessonOf(1, 'Present Simple', [vocab('v1', 'NATIVE: house', 'house', ['home']), vocab('v2', 'NATIVE: dog', 'dog')]);

const second = lessonOf(2, 'Past Simple', [correction]);

const wordOf = (native: string, en: string, at: string): Word => ({ native, en, example: 'Example', note: '', accept: [], at: Date.parse(at) });

const cat = wordOf('NATIVE: cat', 'cat', '2026-02-04T10:00:00Z');

const bread = wordOf('NATIVE: bread', 'bread', '2026-02-06T10:00:00Z');

const mine: LearnerData = {
  lessons: { L01: first, L02: second },
  progress: {},
  words: {
    '2026-02': {
      schemaVersion: 1,
      updatedAt: null,
      words: { w1: cat, w2: bread, w3: wordOf('NATIVE: water', '', '2026-02-07T10:00:00Z') },
    } as unknown as WordPage,
  },
  removed: { L01: { schemaVersion: 1, updatedAt: null, items: { v2: 1 } } as unknown as LearnerData['removed'][string] },
  stats: {},
};

const removedKeys = new Set(['L01:v2']);

function openAnki(state: Parameters<typeof fakeLearner>[0] = { status: 'fresh', data: mine }, model = answering()): ReturnType<typeof fakeModel> {
  history.replaceState(null, '', '#/export');
  render(<App learner={fakeLearner(state)} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} model={model.port} />);
  return model;
}

const anki = () => within(screen.getByRole('region', { name: 'Anki file' }));

const ankiDownload = (): HTMLButtonElement => anki().getByRole<HTMLButtonElement>('button', { name: 'Download Anki file' });

const ankiShow = (): HTMLButtonElement => anki().getByRole<HTMLButtonElement>('button', { name: 'Show as text' });

const box = (name: string): HTMLInputElement => anki().getByRole<HTMLInputElement>('checkbox', { name });

const selectAll = (): HTMLButtonElement => anki().getByRole<HTMLButtonElement>('button', { name: 'Select all' });

const selectNone = (): HTMLButtonElement => anki().getByRole<HTMLButtonElement>('button', { name: 'Select none' });

const lesson2 = 'Lesson 2 · Past Simple';

const lesson1 = 'Lesson 1 · Present Simple';

const words = 'My words (2)';

describe('Anki export: lesson and own word selection, a tab-separated .txt file, the deck and tag scheme', () => {
  test('the group lists the lessons newest first, then My words with its count, all checked', () => {
    openAnki();
    const group = anki().getByRole('group', { name: 'In the Anki file' });
    const boxes = within(group).getAllByRole<HTMLInputElement>('checkbox');
    expect(boxes.map((each) => each.closest('label')?.textContent)).toEqual([lesson2, lesson1, words]);
    expect(boxes.every((each) => each.checked)).toBe(true);
  });

  test('Download saves repentitor-anki.txt as text with no function call', async () => {
    const model = openAnki();
    await press(ankiDownload());
    expect(saved).toHaveLength(1);
    expect(saved[0]?.name).toBe('repentitor-anki.txt');
    expect(saved[0]?.blob.type).toBe('text/plain');
    expect(await saved[0]?.blob.text()).toBe(ankiText([second, first], [bread, cat], removedKeys));
    expect(model.port.callable).not.toHaveBeenCalled();
    expect(model.request).not.toHaveBeenCalled();
  });

  test('a removed item and a word without English are not in the file', async () => {
    openAnki();
    await press(ankiDownload());
    const text = (await saved[0]?.blob.text()) ?? '';
    expect(text).toContain('NATIVE: house');
    expect(text).not.toContain('NATIVE: dog');
    expect(text).not.toContain('NATIVE: water');
  });

  test('unchecking a lesson drops its lines and unchecking My words drops the own words', async () => {
    openAnki();
    fireEvent.click(box(lesson2));
    await press(ankiDownload());
    expect(await saved[0]?.blob.text()).toBe(ankiText([first], [bread, cat], removedKeys));
    fireEvent.click(box(words));
    await press(ankiDownload());
    expect(await saved[1]?.blob.text()).toBe(ankiText([first], [], removedKeys));
    fireEvent.click(box(lesson2));
    await press(ankiDownload());
    expect(await saved[2]?.blob.text()).toBe(ankiText([second, first], [], removedKeys));
  });

  test('with nothing checked both buttons are disabled and an open textarea closes', async () => {
    openAnki();
    await press(ankiShow());
    expect(anki().getByRole('textbox', { name: 'repentitor-anki.txt' })).toBeDefined();
    for (const name of [lesson2, lesson1, words]) fireEvent.click(box(name));
    expect(ankiDownload().disabled).toBe(true);
    expect(ankiShow().disabled).toBe(true);
    expect(anki().getByText('Pick at least one lesson or My words.')).toBeDefined();
    expect(anki().queryByRole('textbox')).toBeNull();
    expect(ankiShow().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(box(words));
    expect(anki().queryByText('Pick at least one lesson or My words.')).toBeNull();
    expect(ankiDownload().disabled).toBe(false);
    expect(ankiShow().disabled).toBe(false);
    expect(anki().queryByRole('textbox')).toBeNull();
  });

  test('Select all and Select none sit in the group above the first row', () => {
    openAnki();
    const group = anki().getByRole('group', { name: 'In the Anki file' });
    const firstBox = within(group).getAllByRole('checkbox')[0] as HTMLElement;
    for (const control of [selectAll(), selectNone()]) {
      expect(group.contains(control)).toBe(true);
      expect(control.compareDocumentPosition(firstBox) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(control.disabled).toBe(false);
    }
  });

  test('Select none unchecks every row, disables both buttons and closes an open textarea', async () => {
    openAnki();
    await press(ankiShow());
    expect(anki().getByRole('textbox', { name: 'repentitor-anki.txt' })).toBeDefined();
    await press(selectNone());
    for (const name of [lesson2, lesson1, words]) expect(box(name).checked).toBe(false);
    expect(ankiDownload().disabled).toBe(true);
    expect(ankiShow().disabled).toBe(true);
    expect(anki().getByText('Pick at least one lesson or My words.')).toBeDefined();
    expect(anki().queryByRole('textbox')).toBeNull();
    expect(selectNone().disabled).toBe(false);
  });

  test('Select all checks every row and restores the whole file', async () => {
    openAnki();
    fireEvent.click(box(lesson2));
    fireEvent.click(box(words));
    await press(selectAll());
    for (const name of [lesson2, lesson1, words]) expect(box(name).checked).toBe(true);
    await press(ankiDownload());
    expect(await saved[0]?.blob.text()).toBe(ankiText([second, first], [bread, cat], removedKeys));
  });

  test('Show as text does not take a second press from a held Enter', () => {
    openAnki();
    expect(fireEvent.keyDown(ankiShow(), { key: 'Enter', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(ankiShow(), { key: 'Tab', repeat: true })).toBe(true);
  });

  test('Show as text opens a read-only textarea that follows the selection', async () => {
    const model = openAnki();
    expect(ankiShow().getAttribute('aria-expanded')).toBe('false');
    expect(anki().queryByRole('textbox')).toBeNull();
    await press(ankiShow());
    expect(ankiShow().getAttribute('aria-expanded')).toBe('true');
    const text = anki().getByRole<HTMLTextAreaElement>('textbox', { name: 'repentitor-anki.txt' });
    expect(text.readOnly).toBe(true);
    expect(text.value).toBe(ankiText([second, first], [bread, cat], removedKeys));
    fireEvent.click(box(words));
    expect(text.value).toBe(ankiText([second, first], [], removedKeys));
    expect(model.request).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
    await press(ankiShow());
    expect(anki().queryByRole('textbox')).toBeNull();
  });

  test('Copy writes the file to the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    openAnki();
    await press(ankiShow());
    await press(anki().getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(ankiText([second, first], [bread, cat], removedKeys));
  });

  test('offline both buttons stay enabled', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    openAnki();
    expect(ankiDownload().disabled).toBe(false);
    expect(ankiShow().disabled).toBe(false);
  });

  test('a cached state lists the cached lessons', () => {
    openAnki({ status: 'cached', data: mine });
    expect(box(lesson2).checked).toBe(true);
  });

  test('while loading the section shows Loading with no checkbox or button', () => {
    openAnki({ status: 'loading' });
    expect(anki().getByText('Loading…')).toBeDefined();
    expect(anki().queryByRole('checkbox')).toBeNull();
    expect(anki().queryByRole('button')).toBeNull();
  });
});
