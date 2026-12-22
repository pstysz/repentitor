import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Timestamp } from 'firebase/firestore';
import { FunctionsError } from 'firebase/functions';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import type { ModelPort } from '../model/ModelCalls.tsx';
import { type PickerConfig, pickDoc, pickerConfig, preloadPicker } from '../profile/picker.ts';
import type { ProfilePort } from '../profile/port.ts';
import { type Source, SYNC_TIMEOUT_MS, sourceOf } from '../sync/source.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

vi.mock('../profile/picker.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../profile/picker.ts')>()),
  pickerConfig: vi.fn(),
  pickDoc: vi.fn(),
  preloadPicker: vi.fn(),
}));

const NOW = Date.parse('2026-12-09T20:00:00Z');
const at = (hour: number, minute: number): Timestamp => Timestamp.fromMillis(Date.UTC(2026, 11, 9, hour, minute));

const source = (id: string, sync: Record<string, unknown> = {}, rest: Record<string, unknown> = {}): Source =>
  sourceOf(id, { docId: `doc-${id}`, sync: { title: `Unit ${id}`, ...sync }, ...rest });

const finished = (sync: Record<string, unknown> = {}): Record<string, unknown> => ({ lastRunAt: at(17, 30), result: 'ok', ...sync });

function fakeModel(request: (data: unknown) => Promise<{ data: unknown }>): { port: ModelPort; request: ReturnType<typeof vi.fn> } {
  const fn = vi.fn(request);
  return { port: { callable: vi.fn(() => fn) }, request: fn };
}

const idleModel = (): ReturnType<typeof fakeModel> => fakeModel(() => Promise.resolve({ data: {} }));

function mount(profile: ProfilePort, model?: ModelPort): void {
  history.replaceState(null, '', '#/sync');
  render(
    <LanguageProvider>
      <App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={profile} model={model} />
    </LanguageProvider>,
  );
}

function open(sources: Source[], model: ModelPort | null = idleModel().port): void {
  mount(fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en' } }, sources), model ?? undefined);
}

const linkConfig: PickerConfig = { apiKey: 'key', clientId: 'client', appId: '123' };

function openLink(sources: Source[] = [], model: ModelPort = idleModel().port, config: PickerConfig | null = linkConfig): void {
  vi.mocked(pickerConfig).mockReturnValue(config);
  open(sources, model);
}

const linkButton = (name = 'Link Google Doc'): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name });

const linkStatus = (): HTMLElement => within(linkButton().parentElement as HTMLElement).getByRole('status');

const deferred = <T,>(): { promise: Promise<T>; resolve: (value: T) => void } => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
};

const NEW_TAB = '(opens in a new tab)';

const block = (title: string): HTMLElement =>
  screen.getByRole('heading', { level: 2, name: new RegExp(`^${title}( \\(opens in a new tab\\))?$`) }).closest('li') as HTMLElement;

const countsLine = (item: HTMLElement): string | undefined =>
  within(item).getAllByText((_text, element) => element?.tagName === 'P' && / sections? (has|have) a lesson$/.test(element.textContent ?? ''))[0]
    ?.textContent;

const textLine = (item: HTMLElement, text: string): HTMLElement =>
  within(item).getByText(
    (_content, element) =>
      element !== null && element.textContent === text && !Array.from(element.children).some((child) => child.textContent === text),
  );

const refreshButton = (title: string): HTMLButtonElement => within(block(title)).getByRole<HTMLButtonElement>('button', { name: 'Refresh' });

beforeEach(() => {
  vi.mocked(pickerConfig).mockReset().mockReturnValue(null);
  vi.mocked(pickDoc).mockReset().mockResolvedValue(null);
  vi.mocked(preloadPicker).mockReset().mockResolvedValue();
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the view', () => {
  test('the band holds Back to Profile and the title, the lead follows', () => {
    open([source('a', finished())]);
    expect(screen.getByRole('heading', { level: 1, name: 'Linked Docs' })).toBeDefined();
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/profile');
    expect(screen.getByText('RepENtitor reads your linked Docs and writes a lesson for each new or changed section.')).toBeDefined();
  });

  test('the sources show in the order of the listener', () => {
    open([source('b', finished()), source('a', finished())]);
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent?.replace(` ${NEW_TAB}`, ''))).toEqual([
      'Unit b',
      'Unit a',
    ]);
  });

  test('null sources show the loading status', () => {
    const profile = fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en' } });
    vi.mocked(profile.watchSources).mockImplementation(() => () => undefined);
    mount(profile, idleModel().port);
    expect(screen.getByText('Loading…')).toBeDefined();
    expect(screen.getByRole('heading', { level: 1, name: 'Linked Docs' })).toBeDefined();
  });
});

describe('the title', () => {
  test('a source with a docId shows its title as a link that opens the Doc in a new tab', () => {
    open([source('a', finished())]);
    const link = within(block('Unit a')).getByRole('link', { name: `Unit a ${NEW_TAB}` });
    const url = new URL(link.getAttribute('href') ?? '');
    expect(url.hostname).toBe('docs.google.com');
    expect(url.pathname).toBe('/document/d/doc-a/edit');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  test('a source without a title shows the Linked Doc text in the link', () => {
    open([sourceOf('a', { docId: 'doc-a' })]);
    expect(within(block('Linked Doc')).getByRole('link', { name: `Linked Doc ${NEW_TAB}` })).toBeDefined();
  });

  test('a source without a docId shows its title as text and no Refresh', () => {
    open([sourceOf('a', { sync: { title: 'No Doc', ...finished() } })]);
    const item = block('No Doc');
    expect(within(item).queryByRole('link')).toBeNull();
    expect(within(item).queryByRole('button')).toBeNull();
  });
});

describe('the link date', () => {
  test('a source with linkedAt shows Linked with the time in bold in the test zone', () => {
    open([sourceOf('a', { docId: 'doc-a', linkedAt: at(17, 30), sync: { title: 'Unit a' } })]);
    const line = textLine(block('Unit a'), 'Linked Dec 9, 18:30');
    expect(within(line).getByText('Dec 9, 18:30').tagName).toBe('STRONG');
  });

  test('the block lists the title, the result, the link date, the last run and the sections in order', () => {
    open([
      sourceOf('a', { docId: 'doc-a', linkedAt: at(17, 30), sync: { title: 'Unit a', ...finished({ sections: { inDoc: 19, withLesson: 18 } }) } }),
    ]);
    const item = block('Unit a');
    const lines = [
      within(item).getByRole('link', { name: `Unit a ${NEW_TAB}` }),
      within(item).getByText('Lessons updated'),
      textLine(item, 'Linked Dec 9, 18:30'),
      textLine(item, 'Last run Dec 9, 18:30'),
      textLine(item, '18 of 19 sections have a lesson'),
      refreshButton('Unit a'),
    ];
    for (const [earlier, later] of lines.slice(0, -1).map((line, index) => [line, lines[index + 1]] as const)) {
      expect(earlier.compareDocumentPosition(later as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  test('a source without linkedAt shows no Linked line', () => {
    open([source('a', finished())]);
    expect(within(block('Unit a')).queryByText(/^Linked /)).toBeNull();
  });
});

describe('the result and the meta lines', () => {
  test('the result line sits in a status region that is mounted before any result', () => {
    open([source('a', { lastRunAt: at(17, 30) }), source('b', finished())]);
    expect(block('Unit a').querySelector('[role="status"]')?.textContent).toBe('');
    expect(within(block('Unit b')).getByText('Lessons updated').closest('[role="status"]')).not.toBeNull();
  });

  test.each([
    ['ok', 'Lessons updated'],
    ['noChanges', 'Up to date'],
    ['waiting', 'Waiting for Claude to finish a batch'],
    ['limited', 'Limit reached. Sections wait for the next check.'],
    ['failed', 'Last run failed'],
  ])('the result %s reads %s', (result, text) => {
    open([source('a', finished({ result }))]);
    expect(within(block('Unit a')).getByText(text)).toBeDefined();
  });

  test('a finished run shows the last run time and the sections with a lesson', () => {
    open([source('a', finished({ sections: { inDoc: 19, withLesson: 18 } }))]);
    const item = block('Unit a');
    expect(within(textLine(item, 'Last run Dec 9, 18:30')).getByText('Dec 9, 18:30').tagName).toBe('STRONG');
    expect(countsLine(item)).toBe('18 of 19 sections have a lesson');
    expect(within(item).getByText('18').tagName).toBe('STRONG');
    expect(within(item).getByText('19').tagName).toBe('STRONG');
    expect(within(item).queryByText(/in a row/)).toBeNull();
  });

  test('one section reads in the singular', () => {
    open([source('a', finished({ sections: { inDoc: 1, withLesson: 0 } }))]);
    expect(countsLine(block('Unit a'))).toBe('0 of 1 section has a lesson');
  });

  test('a failed run shows the number of failed runs in a row', () => {
    open([source('a', finished({ result: 'failed', cause: 'error', failedRuns: 2 }))]);
    const line = textLine(block('Unit a'), 'failed 2 times in a row');
    expect(within(line).getByText('2').tagName).toBe('STRONG');
  });

  test('one failed run reads in the singular', () => {
    open([source('a', finished({ result: 'failed', cause: 'error', failedRuns: 1 }))]);
    expect(textLine(block('Unit a'), 'failed 1 time in a row')).toBeDefined();
  });

  test('a source that never ran shows Not run yet, no last run and no sections line, and Refresh is enabled', () => {
    open([source('a')]);
    const item = block('Unit a');
    expect(item.textContent).toBe(`Unit a ${NEW_TAB}Not run yetRefresh`);
    expect(within(item).getByText('Not run yet').closest('[role="status"]')).not.toBeNull();
    expect(item.querySelector('[role="status"] svg')).not.toBeNull();
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBeNull();
  });

  test('a source with a young request that never ran shows Sync in progress, not Not run yet', () => {
    open([source('a', { requestedAt: Timestamp.fromMillis(Date.now() - 1_000) })]);
    expect(within(block('Unit a')).queryByText('Not run yet')).toBeNull();
  });
});

describe('the queued state', () => {
  const queued = (sync: Record<string, unknown> = {}): Source =>
    source('a', { result: 'deferred', deferredAt: at(18, 30), ...sync }, { sections: { '1': { hash: 'h' } } });

  test('a queued source shows the clock line, the queued meta and the notice', () => {
    open([queued()]);
    const item = block('Unit a');
    expect(within(item).getByText('Queued for import')).toBeDefined();
    expect(within(textLine(item, 'Queued Dec 9, 19:30')).getByText('Dec 9, 19:30').tagName).toBe('STRONG');
    expect(within(item).getByText('Your first import is queued')).toBeDefined();
    expect(
      within(item).getByText(
        'RepENtitor imports a limited number of new Docs a day. The lessons arrive within days. Refresh is off until the import runs.',
      ),
    ).toBeDefined();
    expect(within(item).queryByText(/Last run/)).toBeNull();
  });

  test('a queued source shows no Sections label and no chips', () => {
    open([queued()]);
    const item = block('Unit a');
    expect(within(item).queryByText('Sections')).toBeNull();
    expect(item.querySelector('ul')).toBeNull();
  });

  test('Refresh is disabled for a queued source', () => {
    open([queued()]);
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBe('true');
  });

  test('a queued source that has a last run still shows the queued state', () => {
    open([queued({ lastRunAt: at(17, 30) })]);
    const item = block('Unit a');
    expect(within(item).getByText('Queued for import')).toBeDefined();
    expect(within(item).queryByText(/Last run/)).toBeNull();
  });

  test('a source without deferredAt shows no notice', () => {
    open([source('a', finished())]);
    expect(screen.queryByText('Your first import is queued')).toBeNull();
  });
});

describe('the notices', () => {
  test.each([
    ['readError', 'RepENtitor cannot read this Doc'],
    ['emptyBody', 'This Doc is empty'],
    ['noSections', 'No sections found'],
    ['duplicateHeadings', 'Two sections share a heading'],
    ['error', 'Something went wrong'],
    ['pipeline', 'Claude did not finish the last run'],
  ])('the cause %s shows the title %s', (cause, title) => {
    open([source('a', finished({ result: 'failed', cause, failedRuns: 1 }))]);
    expect(within(block('Unit a')).getByText(title)).toBeDefined();
  });

  test('readError asks to link the Doc again with a button and no link to Profile', () => {
    openLink([source('a', finished({ result: 'failed', cause: 'readError', failedRuns: 1 }))]);
    expect(within(block('Unit a')).getByRole('button', { name: 'Link the Doc again' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Link the Doc again' })).toBeNull();
  });

  test('Link the Doc again focuses the link button and scrolls it into view', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    openLink([source('a', finished({ result: 'failed', cause: 'readError', failedRuns: 1 }))]);
    fireEvent.click(within(block('Unit a')).getByRole('button', { name: 'Link the Doc again' }));
    expect(document.activeElement).toBe(linkButton('Link another Google Doc'));
    expect(scrollIntoView.mock.contexts).toContain(linkButton('Link another Google Doc'));
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  test('Link the Doc again offline scrolls to the disabled link button and its offline line', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    openLink([source('a', finished({ result: 'failed', cause: 'readError', failedRuns: 1 }))]);
    fireEvent.click(within(block('Unit a')).getByRole('button', { name: 'Link the Doc again' }));
    expect(scrollIntoView.mock.contexts).toContain(linkButton('Link another Google Doc'));
    expect(linkButton('Link another Google Doc').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('Linking a Doc needs a connection.')).toBeDefined();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  test('Link the Doc again is absent without the link button', () => {
    open([source('a', finished({ result: 'failed', cause: 'readError', failedRuns: 1 }))]);
    expect(screen.queryByRole('button', { name: 'Link the Doc again' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Link the Doc again' })).toBeNull();
  });

  test('another cause shows no link to link the Doc again', () => {
    openLink([source('a', finished({ result: 'failed', cause: 'emptyBody', failedRuns: 1 }))]);
    expect(screen.queryByRole('button', { name: 'Link the Doc again' })).toBeNull();
  });

  test('a paused source shows only the paused notice with its cause', () => {
    openLink([source('a', finished({ result: 'failed', cause: 'emptyBody', failedRuns: 3, paused: true }))]);
    const item = block('Unit a');
    expect(within(item).getByText('Paused after repeated failures')).toBeDefined();
    expect(within(item).getByText('Last cause: This Doc is empty. Refresh runs it now. A run that works returns it to the schedule.')).toBeDefined();
    expect(within(item).getByText('Paused. Not on the schedule.')).toBeDefined();
    expect(within(item).queryByText('This Doc is empty', { selector: 'p' })).toBeNull();
    expect(within(item).queryByRole('button', { name: 'Link the Doc again' })).toBeNull();
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBeNull();
  });

  test('a paused source with the cause readError shows the button', () => {
    openLink([source('a', finished({ result: 'failed', cause: 'readError', failedRuns: 3, paused: true }))]);
    expect(within(block('Unit a')).getByRole('button', { name: 'Link the Doc again' })).toBeDefined();
  });

  test('a paused source without a cause does not crash', () => {
    open([source('a', finished({ paused: true }))]);
    expect(within(block('Unit a')).getByText('Paused after repeated failures')).toBeDefined();
  });
});

describe('the section chips', () => {
  const sections = {
    '1': { hash: 'h1' },
    '2': { notImported: true },
    '3': { short: true },
    '4': { failures: { count: 3 } },
    '5': { failures: { count: 1 } },
    '6': { missing: true },
    '7': { inOtherSource: true },
    '8': { hash: 'h8' },
    '10': { hash: 'h10' },
  };

  function chips(): string[] {
    const list = screen.getByRole('list', { name: 'Sections' });
    return within(list)
      .getAllByRole('listitem')
      .map((item) => item.textContent ?? '');
  }

  test('each state shows its section id and word in id order, and a lesson shows no word', () => {
    open([source('a', finished(), { sections, batch: { sections: { '9': {} } } })]);
    expect(chips()).toEqual([
      '1',
      '2 · Not imported',
      '3 · Short',
      '4 · Held',
      '5 · Failed',
      '6 · Missing',
      '7 · In another Doc',
      '8',
      '9 · Waiting',
      '10',
    ]);
  });

  test('a source with no sections shows no Sections label', () => {
    open([source('a', finished())]);
    expect(screen.queryByRole('list', { name: 'Sections' })).toBeNull();
  });
});

describe('Refresh', () => {
  test('it calls refreshSync with the sourceId and is busy during the call', async () => {
    let finish: () => void = () => undefined;
    const model = fakeModel(() => new Promise((resolve) => (finish = () => resolve({ data: {} }))));
    open([source('a', finished()), source('b', finished())], model.port);
    await act(async () => fireEvent.click(refreshButton('Unit a')));
    expect(model.port.callable).toHaveBeenCalledWith('refreshSync', 30_000);
    expect(model.request).toHaveBeenCalledExactlyOnceWith({ sourceId: 'a' });
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBe('true');
    expect(refreshButton('Unit a').getAttribute('aria-busy')).toBe('true');
    expect(refreshButton('Unit b').getAttribute('aria-disabled')).toBeNull();
    await act(async () => finish());
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBeNull();
    expect(refreshButton('Unit a').getAttribute('aria-busy')).toBeNull();
  });

  test('a young lease shows Sync in progress and disables only that source', () => {
    open([source('a', finished(), { lease: { runId: 'r', at: Date.now() - 1_000 } }), source('b', finished())]);
    expect(within(block('Unit a')).getByText('Sync in progress')).toBeDefined();
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBe('true');
    expect(within(block('Unit b')).queryByText('Sync in progress')).toBeNull();
    expect(refreshButton('Unit b').getAttribute('aria-disabled')).toBeNull();
  });

  test('a young request after the last run shows Sync in progress', () => {
    open([source('a', finished({ requestedAt: Timestamp.fromMillis(Date.now() - 1_000) }))]);
    expect(within(block('Unit a')).getByText('Sync in progress')).toBeDefined();
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBe('true');
  });

  test('a young request of a source that never ran shows Sync in progress and no run lines', () => {
    open([source('a', { requestedAt: Timestamp.fromMillis(Date.now() - 1_000) })]);
    const item = block('Unit a');
    expect(within(item).getByText('Sync in progress')).toBeDefined();
    expect(within(item).queryByText(/^Last run/)).toBeNull();
  });

  test('an old lease shows no progress', () => {
    open([source('a', finished(), { lease: { runId: 'r', at: Date.now() - SYNC_TIMEOUT_MS - 1_000 } })]);
    expect(within(block('Unit a')).queryByText('Sync in progress')).toBeNull();
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBeNull();
  });

  test('the in-progress state ends at the timeout', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    open([source('a', finished(), { lease: { runId: 'r', at: NOW - 1_000 } })]);
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(SYNC_TIMEOUT_MS - 1_001);
    });
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(2);
    });
    expect(within(block('Unit a')).queryByText('Sync in progress')).toBeNull();
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBeNull();
  });

  test('already-exists shows Sync in progress until the last run changes', async () => {
    const model = fakeModel(() => Promise.reject({ code: 'functions/already-exists' }));
    const profile = fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en' } }, [source('a', finished())]);
    mount(profile, model.port);
    await act(async () => fireEvent.click(refreshButton('Unit a')));
    expect(within(block('Unit a')).getByText('Sync in progress')).toBeDefined();
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBe('true');
    const listener = vi.mocked(profile.watchSources).mock.calls[0]?.[1];
    act(() => listener?.([source('a', finished({ lastRunAt: at(19, 0) }))]));
    expect(within(block('Unit a')).queryByText('Sync in progress')).toBeNull();
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBeNull();
  });

  test('unavailable shows the maintenance line and disables every Refresh', async () => {
    const model = fakeModel(() => Promise.reject({ code: 'functions/unavailable' }));
    open([source('a', finished()), source('b', finished())], model.port);
    expect(screen.queryByText('Refresh is off while sync is off.')).toBeNull();
    await act(async () => fireEvent.click(refreshButton('Unit a')));
    expect(screen.getByText('Refresh is off while sync is off.')).toBeDefined();
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBe('true');
    expect(refreshButton('Unit b').getAttribute('aria-disabled')).toBe('true');
  });

  test('another error shows the failure under that source only', async () => {
    const model = fakeModel(() => Promise.reject({ code: 'functions/failed-precondition' }));
    open([source('a', finished()), source('b', finished())], model.port);
    await act(async () => fireEvent.click(refreshButton('Unit a')));
    expect(within(block('Unit a')).getByText('Refresh did not start. Try again.')).toBeDefined();
    expect(within(block('Unit b')).queryByText('Refresh did not start. Try again.')).toBeNull();
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBeNull();
  });

  test('offline shows the connection line and disables every Refresh', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    open([source('a', finished()), source('b', finished())]);
    expect(screen.getByText('Refresh needs a connection.')).toBeDefined();
    expect(refreshButton('Unit a').getAttribute('aria-disabled')).toBe('true');
    expect(refreshButton('Unit b').getAttribute('aria-disabled')).toBe('true');
  });

  test.each([
    ['a failure', 'functions/failed-precondition', null],
    ['already-exists', 'functions/already-exists', 'true'],
  ])('it keeps focus and ignores presses during the call and after %s', async (_name, code, off) => {
    let fail: () => void = () => undefined;
    const model = fakeModel(() => new Promise((_resolve, reject) => (fail = () => reject({ code }))));
    open([source('a', finished())], model.port);
    const button = refreshButton('Unit a');
    button.focus();
    await act(async () => fireEvent.click(button));
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
    await act(async () => fireEvent.click(button));
    expect(model.request).toHaveBeenCalledOnce();
    await act(async () => fail());
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe(off);
    expect(document.activeElement).toBe(button);
  });

  test('without a model port no source shows Refresh', () => {
    open([source('a', finished())], null);
    expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull();
  });
});

describe('the link button', () => {
  const linked = (id: string, title?: string): Source => sourceOf(id, { docId: `doc-${id}`, ...(title === undefined ? {} : { sync: { title } }) });

  test('it sits after the list and reads Link another Google Doc with a linked Doc', () => {
    openLink([linked('a', 'Lesson notes'), linked('b', 'Homework')]);
    const button = linkButton('Link another Google Doc');
    const list = screen.getAllByRole('list')[0] as HTMLElement;
    expect(list.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(list.contains(button)).toBe(false);
    expect(screen.queryByRole('button', { name: 'Link Google Doc' })).toBeNull();
    expect(button.getAttribute('aria-disabled')).toBeNull();
  });

  test('without a linked Doc it reads Link Google Doc and the view says No Doc linked yet', () => {
    openLink([]);
    expect(linkButton().textContent).toBe('Link Google Doc');
    expect(screen.getByText('No Doc linked yet.')).toBeDefined();
  });

  test('a source without a docId counts as no linked Doc', () => {
    openLink([sourceOf('seed', { sync: { title: 'Seed notes' } })]);
    expect(linkButton().textContent).toBe('Link Google Doc');
    expect(screen.getByText('No Doc linked yet.')).toBeDefined();
  });

  test('a linked Doc hides No Doc linked yet', () => {
    openLink([linked('a', 'Lesson notes')]);
    expect(screen.queryByText('No Doc linked yet.')).toBeNull();
  });

  test('a new list from the listener shows the new title and the other button text', async () => {
    vi.mocked(pickerConfig).mockReturnValue(linkConfig);
    const profile = fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en' } });
    let push: (sources: Source[]) => void = () => undefined;
    vi.mocked(profile.watchSources).mockImplementation((_uid, listener) => {
      push = listener;
      listener([]);
      return () => undefined;
    });
    mount(profile, idleModel().port);
    expect(screen.queryByText('Fresh notes')).toBeNull();
    await act(async () => push([linked('a', 'Fresh notes')]));
    expect(block('Fresh notes')).toBeDefined();
    expect(linkButton('Link another Google Doc')).toBeDefined();
  });

  test('no button shows before the first list', () => {
    vi.mocked(pickerConfig).mockReturnValue(linkConfig);
    const profile = fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en' } });
    vi.mocked(profile.watchSources).mockImplementation(() => () => undefined);
    mount(profile, idleModel().port);
    expect(screen.queryByRole('button', { name: /^Link/ })).toBeNull();
    expect(preloadPicker).not.toHaveBeenCalled();
  });

  test('it is hidden without the Picker config', () => {
    openLink([], idleModel().port, null);
    expect(screen.queryByRole('button', { name: /^Link/ })).toBeNull();
    expect(preloadPicker).not.toHaveBeenCalled();
  });

  test('it is hidden without a callable port', () => {
    vi.mocked(pickerConfig).mockReturnValue(linkConfig);
    open([], null);
    expect(screen.queryByRole('button', { name: /^Link/ })).toBeNull();
  });

  test('the view preloads the Picker scripts once when the button shows', () => {
    openLink();
    expect(preloadPicker).toHaveBeenCalledExactlyOnceWith();
  });

  test('a failed preload leaves the button enabled', async () => {
    vi.mocked(preloadPicker).mockRejectedValue(new Error('offline'));
    openLink();
    await act(async () => undefined);
    expect(linkButton().getAttribute('aria-disabled')).toBeNull();
    expect(linkStatus().textContent).toBe('');
  });

  test('a pick calls linkDoc with the Doc id and the token and says the Doc is linked', async () => {
    vi.mocked(pickDoc).mockResolvedValue({ docId: 'doc-1', token: 'token-1' });
    const model = fakeModel(() => Promise.resolve({ data: { sourceId: 'key-1' } }));
    openLink([], model.port);
    await act(async () => fireEvent.click(linkButton()));
    expect(pickDoc).toHaveBeenCalledExactlyOnceWith(linkConfig, expect.any(Function));
    expect(model.port.callable).toHaveBeenCalledWith('linkDoc', 30_000);
    expect(model.request).toHaveBeenCalledExactlyOnceWith({ docId: 'doc-1', token: 'token-1' });
    expect(linkStatus().textContent).toBe('Doc linked.');
  });

  const failedRead = { result: 'failed', cause: 'readError' };

  test.each([
    ['a new link', { sourceId: 'key-1', relinked: false }, [linked('a')], 'Doc linked.'],
    ['a re-link with healthy sources', { sourceId: 'key-1', relinked: true }, [linked('a')], 'This Doc is already linked. It was not added again.'],
    [
      'a re-link while another source has a read error',
      { sourceId: 'key-1', relinked: true },
      [linked('a'), sourceOf('b', { docId: 'doc-b', sync: failedRead })],
      'This Doc is already linked. It was not added again.',
    ],
    [
      'a re-link of a source with a read error',
      { sourceId: 'key-1', relinked: true },
      [linked('a'), sourceOf('key-1', { docId: 'doc-1', sync: failedRead })],
      'This Doc is already linked. It was not added again. RepENtitor has access to your linked Docs again.',
    ],
    [
      'a new link while a source has a read error',
      { sourceId: 'key-1', relinked: false },
      [sourceOf('b', { docId: 'doc-b', sync: failedRead })],
      'Doc linked.',
    ],
    ['an answer with a relinked that is not a boolean', { sourceId: 'key-1', relinked: 'yes' }, [linked('a')], 'Doc linked.'],
  ] as const)('the linkDoc answer of %s picks the message', async (_name, answer, sources, text) => {
    vi.mocked(pickDoc).mockResolvedValue({ docId: 'doc-1', token: 'token-1' });
    openLink([...sources], fakeModel(() => Promise.resolve({ data: answer })).port);
    const button = linkButton('Link another Google Doc');
    await act(async () => fireEvent.click(button));
    expect(within(button.parentElement as HTMLElement).getByRole('status').textContent).toBe(text);
  });

  function fakeLinkModel(storeGrant: (data: unknown) => Promise<{ data: unknown }>) {
    const linkDoc = vi.fn((_data: unknown) => Promise.resolve({ data: { sourceId: 'key-1' } }));
    const store = vi.fn(storeGrant);
    const port: ModelPort = { callable: vi.fn((name: string) => (name === 'storeGrant' ? store : linkDoc)) };
    return { port, linkDoc, store };
  }

  function exchangeThenPick(): void {
    vi.mocked(pickDoc).mockImplementation(async (_config, exchange) => ({ docId: 'doc-1', token: await exchange('code-1') }));
  }

  test('the exchange of the pick calls storeGrant with the code and linkDoc gets the token it returned', async () => {
    exchangeThenPick();
    const model = fakeLinkModel(() => Promise.resolve({ data: { token: 'token-9' } }));
    openLink([], model.port);
    await act(async () => fireEvent.click(linkButton()));
    expect(model.port.callable).toHaveBeenCalledWith('storeGrant', 30_000);
    expect(model.store).toHaveBeenCalledExactlyOnceWith({ code: 'code-1' });
    expect(model.linkDoc).toHaveBeenCalledExactlyOnceWith({ docId: 'doc-1', token: 'token-9' });
    expect(linkStatus().textContent).toBe('Doc linked.');
  });

  test('a NO_GRANT refusal of storeGrant shows the no-grant message and calls no linkDoc', async () => {
    exchangeThenPick();
    const model = fakeLinkModel(() => Promise.reject(new FunctionsError('failed-precondition', 'NO_GRANT [400]')));
    openLink([], model.port);
    await act(async () => fireEvent.click(linkButton()));
    expect(model.linkDoc).not.toHaveBeenCalled();
    expect(linkStatus().textContent).toBe('Google did not give the app access. Try again and allow access.');
    expect(linkButton().getAttribute('aria-disabled')).toBeNull();
  });

  test('a storeGrant answer without a token shows the failed message and calls no linkDoc', async () => {
    exchangeThenPick();
    const model = fakeLinkModel(() => Promise.resolve({ data: {} }));
    openLink([], model.port);
    await act(async () => fireEvent.click(linkButton()));
    expect(model.linkDoc).not.toHaveBeenCalled();
    expect(linkStatus().textContent).toBe('The Doc was not linked. Try again.');
  });

  test('the button is busy while the link runs', async () => {
    vi.mocked(pickDoc).mockResolvedValue({ docId: 'doc-1', token: 'token-1' });
    const pending = deferred<{ data: unknown }>();
    openLink([], fakeModel(() => pending.promise).port);
    await act(async () => fireEvent.click(linkButton()));
    expect(linkButton().getAttribute('aria-disabled')).toBe('true');
    expect(linkButton().getAttribute('aria-busy')).toBe('true');
    expect(linkStatus().textContent).toBe('Linking the Doc…');
    await act(async () => pending.resolve({ data: { sourceId: 'key-1' } }));
    expect(linkButton().getAttribute('aria-disabled')).toBeNull();
    expect(linkButton().getAttribute('aria-busy')).toBeNull();
    expect(linkStatus().textContent).toBe('Doc linked.');
  });

  test('the button keeps focus and ignores presses during a link and after it fails', async () => {
    vi.mocked(pickDoc).mockResolvedValue({ docId: 'doc-1', token: 'token-1' });
    let fail: () => void = () => undefined;
    const model = fakeModel(() => new Promise((_resolve, reject) => (fail = () => reject(new FunctionsError('internal', 'x')))));
    openLink([], model.port);
    const button = linkButton();
    button.focus();
    await act(async () => fireEvent.click(button));
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
    await act(async () => fireEvent.click(button));
    expect(pickDoc).toHaveBeenCalledOnce();
    await act(async () => fail());
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  test.each([
    ['permission-denied', 'NOT_EDITOR', 403, 'Only an editor can link this Doc. Ask your tutor to add you as an editor.'],
    ['already-exists', 'LINKED_ELSEWHERE', 409, 'This Doc is linked to another account.'],
    ['failed-precondition', 'SOURCE_LIMIT', 400, 'Your account has reached the limit of linked Docs.'],
    ['invalid-argument', 'NOT_A_DOC', 400, 'This file is not a Google Doc. Pick a Google Doc.'],
    ['permission-denied', 'NO_ACCESS', 403, 'The app could not open this Doc. Pick it again.'],
    ['unavailable', 'SERVICE_UNAVAILABLE', 503, 'Linking a Doc is not available right now. Try again later.'],
    ['unavailable', 'unavailable', 503, 'Linking a Doc is not available right now. Try again later.'],
    ['internal', 'DRIVE_FAILED', 500, 'The Doc was not linked. Try again.'],
    ['failed-precondition', 'NO_EMAIL', 400, 'The Doc was not linked. Try again.'],
    ['internal', 'constructor', 500, 'The Doc was not linked. Try again.'],
    ['deadline-exceeded', 'deadline-exceeded', null, 'The Doc was not linked. Try again.'],
  ] as const)('a %s %s refusal shows its message', async (code, message, status, text) => {
    vi.mocked(pickDoc).mockResolvedValue({ docId: 'doc-1', token: 'token-1' });
    const sdkMessage = status === null ? message : `${message} [${status}]`;
    openLink([], fakeModel(() => Promise.reject(new FunctionsError(code, sdkMessage))).port);
    await act(async () => fireEvent.click(linkButton()));
    expect(linkStatus().textContent).toBe(text);
    expect(linkButton().getAttribute('aria-disabled')).toBeNull();
  });

  test('a cancelled pick calls nothing and shows nothing', async () => {
    const model = fakeModel(() => Promise.resolve({ data: {} }));
    openLink([], model.port);
    await act(async () => fireEvent.click(linkButton()));
    expect(pickDoc).toHaveBeenCalledOnce();
    expect(model.request).not.toHaveBeenCalled();
    expect(linkStatus().textContent).toBe('');
  });

  test('a cancel after a refusal clears the message', async () => {
    vi.mocked(pickDoc).mockResolvedValueOnce({ docId: 'doc-1', token: 'token-1' });
    openLink([], fakeModel(() => Promise.reject(new FunctionsError('invalid-argument', 'NOT_A_DOC [400]'))).port);
    await act(async () => fireEvent.click(linkButton()));
    expect(linkStatus().textContent).toBe('This file is not a Google Doc. Pick a Google Doc.');
    await act(async () => fireEvent.click(linkButton()));
    expect(linkStatus().textContent).toBe('');
  });

  test('a Picker load failure shows the failed message and calls nothing', async () => {
    vi.mocked(pickDoc).mockRejectedValue(new Error('Failed to load'));
    const model = fakeModel(() => Promise.resolve({ data: {} }));
    openLink([], model.port);
    await act(async () => fireEvent.click(linkButton()));
    expect(model.request).not.toHaveBeenCalled();
    expect(linkStatus().textContent).toBe('The Doc was not linked. Try again.');
  });

  test('offline disables the button and says why', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    openLink();
    const line = screen.getByText('Linking a Doc needs a connection.');
    expect(linkButton().getAttribute('aria-disabled')).toBe('true');
    expect(linkButton().getAttribute('aria-describedby')).toBe(line.id);
    expect(linkStatus().contains(line)).toBe(true);
    await act(async () => fireEvent.click(linkButton()));
    expect(pickDoc).not.toHaveBeenCalled();
  });
});
