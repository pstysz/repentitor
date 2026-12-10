import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Timestamp } from 'firebase/firestore';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import type { ModelPort } from '../model/ModelCalls.tsx';
import type { ProfilePort } from '../profile/port.ts';
import { type Source, SYNC_TIMEOUT_MS, sourceOf } from '../sync/source.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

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

const NEW_TAB = '(opens in a new tab)';

const block = (title: string): HTMLElement =>
  screen.getByRole('heading', { level: 2, name: new RegExp(`^${title}( \\(opens in a new tab\\))?$`) }).closest('li') as HTMLElement;

const countsLine = (item: HTMLElement): string | undefined =>
  within(item).getAllByText((_text, element) => element?.tagName === 'P' && / sections? (has|have) a lesson$/.test(element.textContent ?? ''))[0]
    ?.textContent;

const refreshButton = (title: string): HTMLButtonElement => within(block(title)).getByRole<HTMLButtonElement>('button', { name: 'Refresh' });

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the view', () => {
  test('the band holds Back to Profile and the title, the lead follows', () => {
    open([source('a', finished())]);
    expect(screen.getByRole('heading', { level: 1, name: 'Sync' })).toBeDefined();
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
    expect(screen.getByRole('heading', { level: 1, name: 'Sync' })).toBeDefined();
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

describe('the result and the meta lines', () => {
  test('the result line sits in a status region that is mounted before any result', () => {
    open([source('a'), source('b', finished())]);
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
    expect(within(item).getByText('Last run Dec 9, 18:30')).toBeDefined();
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
    expect(within(block('Unit a')).getByText('failed 2 times in a row')).toBeDefined();
  });

  test('one failed run reads in the singular', () => {
    open([source('a', finished({ result: 'failed', cause: 'error', failedRuns: 1 }))]);
    expect(within(block('Unit a')).getByText('failed 1 time in a row')).toBeDefined();
  });

  test('a source that never ran shows no result, no last run and no sections line, and Refresh is enabled', () => {
    open([source('a')]);
    const item = block('Unit a');
    expect(item.textContent).toBe(`Unit a ${NEW_TAB}Refresh`);
    expect(refreshButton('Unit a').disabled).toBe(false);
  });
});

describe('the queued state', () => {
  const queued = (sync: Record<string, unknown> = {}): Source =>
    source('a', { result: 'deferred', deferredAt: at(18, 30), ...sync }, { sections: { '1': { hash: 'h' } } });

  test('a queued source shows the clock line, the queued meta and the notice', () => {
    open([queued()]);
    const item = block('Unit a');
    expect(within(item).getByText('Queued for import')).toBeDefined();
    expect(within(item).getByText('Queued Dec 9, 19:30')).toBeDefined();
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
    expect(refreshButton('Unit a').disabled).toBe(true);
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

  test('readError asks to link the Doc again with a link to Profile', () => {
    open([source('a', finished({ result: 'failed', cause: 'readError', failedRuns: 1 }))]);
    expect(within(block('Unit a')).getByRole('link', { name: 'Link the Doc again' }).getAttribute('href')).toBe('#/profile');
  });

  test('another cause shows no link to link the Doc again', () => {
    open([source('a', finished({ result: 'failed', cause: 'emptyBody', failedRuns: 1 }))]);
    expect(screen.queryByRole('link', { name: 'Link the Doc again' })).toBeNull();
  });

  test('a paused source shows only the paused notice with its cause', () => {
    open([source('a', finished({ result: 'failed', cause: 'emptyBody', failedRuns: 3, paused: true }))]);
    const item = block('Unit a');
    expect(within(item).getByText('Paused after repeated failures')).toBeDefined();
    expect(within(item).getByText('Last cause: This Doc is empty. Refresh runs it now. A run that works returns it to the schedule.')).toBeDefined();
    expect(within(item).getByText('Paused. Not on the schedule.')).toBeDefined();
    expect(within(item).queryByText('This Doc is empty', { selector: 'p' })).toBeNull();
    expect(within(item).queryByRole('link', { name: 'Link the Doc again' })).toBeNull();
    expect(refreshButton('Unit a').disabled).toBe(false);
  });

  test('a paused source with the cause readError shows the link', () => {
    open([source('a', finished({ result: 'failed', cause: 'readError', failedRuns: 3, paused: true }))]);
    expect(within(block('Unit a')).getByRole('link', { name: 'Link the Doc again' }).getAttribute('href')).toBe('#/profile');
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
    expect(refreshButton('Unit a').disabled).toBe(true);
    expect(refreshButton('Unit a').getAttribute('aria-busy')).toBe('true');
    expect(refreshButton('Unit b').disabled).toBe(false);
    await act(async () => finish());
    expect(refreshButton('Unit a').disabled).toBe(false);
    expect(refreshButton('Unit a').getAttribute('aria-busy')).toBeNull();
  });

  test('a young lease shows Sync in progress and disables only that source', () => {
    open([source('a', finished(), { lease: { runId: 'r', at: Date.now() - 1_000 } }), source('b', finished())]);
    expect(within(block('Unit a')).getByText('Sync in progress')).toBeDefined();
    expect(refreshButton('Unit a').disabled).toBe(true);
    expect(within(block('Unit b')).queryByText('Sync in progress')).toBeNull();
    expect(refreshButton('Unit b').disabled).toBe(false);
  });

  test('a young request after the last run shows Sync in progress', () => {
    open([source('a', finished({ requestedAt: Timestamp.fromMillis(Date.now() - 1_000) }))]);
    expect(within(block('Unit a')).getByText('Sync in progress')).toBeDefined();
    expect(refreshButton('Unit a').disabled).toBe(true);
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
    expect(refreshButton('Unit a').disabled).toBe(false);
  });

  test('the in-progress state ends at the timeout', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    open([source('a', finished(), { lease: { runId: 'r', at: NOW - 1_000 } })]);
    expect(refreshButton('Unit a').disabled).toBe(true);
    act(() => {
      vi.advanceTimersByTime(SYNC_TIMEOUT_MS - 1_001);
    });
    expect(refreshButton('Unit a').disabled).toBe(true);
    act(() => {
      vi.advanceTimersByTime(2);
    });
    expect(within(block('Unit a')).queryByText('Sync in progress')).toBeNull();
    expect(refreshButton('Unit a').disabled).toBe(false);
  });

  test('already-exists shows Sync in progress until the last run changes', async () => {
    const model = fakeModel(() => Promise.reject({ code: 'functions/already-exists' }));
    const profile = fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en' } }, [source('a', finished())]);
    mount(profile, model.port);
    await act(async () => fireEvent.click(refreshButton('Unit a')));
    expect(within(block('Unit a')).getByText('Sync in progress')).toBeDefined();
    expect(refreshButton('Unit a').disabled).toBe(true);
    const listener = vi.mocked(profile.watchSources).mock.calls[0]?.[1];
    act(() => listener?.([source('a', finished({ lastRunAt: at(19, 0) }))]));
    expect(within(block('Unit a')).queryByText('Sync in progress')).toBeNull();
    expect(refreshButton('Unit a').disabled).toBe(false);
  });

  test('unavailable shows the maintenance line and disables every Refresh', async () => {
    const model = fakeModel(() => Promise.reject({ code: 'functions/unavailable' }));
    open([source('a', finished()), source('b', finished())], model.port);
    expect(screen.queryByText('Refresh is off while sync is off.')).toBeNull();
    await act(async () => fireEvent.click(refreshButton('Unit a')));
    expect(screen.getByText('Refresh is off while sync is off.')).toBeDefined();
    expect(refreshButton('Unit a').disabled).toBe(true);
    expect(refreshButton('Unit b').disabled).toBe(true);
  });

  test('another error shows the failure under that source only', async () => {
    const model = fakeModel(() => Promise.reject({ code: 'functions/failed-precondition' }));
    open([source('a', finished()), source('b', finished())], model.port);
    await act(async () => fireEvent.click(refreshButton('Unit a')));
    expect(within(block('Unit a')).getByText('Refresh did not start. Try again.')).toBeDefined();
    expect(within(block('Unit b')).queryByText('Refresh did not start. Try again.')).toBeNull();
    expect(refreshButton('Unit a').disabled).toBe(false);
  });

  test('offline shows the connection line and disables every Refresh', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    open([source('a', finished()), source('b', finished())]);
    expect(screen.getByText('Refresh needs a connection.')).toBeDefined();
    expect(refreshButton('Unit a').disabled).toBe(true);
    expect(refreshButton('Unit b').disabled).toBe(true);
  });

  test('without a model port no source shows Refresh', () => {
    open([source('a', finished())], null);
    expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull();
  });
});
