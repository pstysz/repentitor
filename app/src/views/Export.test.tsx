import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { FunctionsError } from 'firebase/functions';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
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

const download = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Download all my data' });

const show = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Show as text' });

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
    expect(download().disabled).toBe(false);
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
    expect(download().disabled).toBe(true);
    expect(show().disabled).toBe(true);
    const reason = download().getAttribute('aria-describedby');
    expect(document.getElementById(reason ?? '')?.textContent).toBe('Export needs a connection.');
    expect(show().getAttribute('aria-describedby')).toBe(reason);
    expect(document.getElementById(reason ?? '')?.closest('[role="status"]')).not.toBeNull();
  });

  test('going offline disables both buttons until the connection is back', () => {
    open(answering().port);
    expect(download().disabled).toBe(false);
    act(() => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
    });
    expect(download().disabled).toBe(true);
    expect(show().disabled).toBe(true);
    act(() => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(download().disabled).toBe(false);
    expect(screen.queryByText('Export needs a connection.')).toBeNull();
  });

  test('a busy export disables both buttons', async () => {
    let finish: (value: { data: unknown }) => void = () => undefined;
    open(fakeModel(() => new Promise((resolve) => (finish = resolve))).port);
    await press(download());
    expect(download().disabled).toBe(true);
    expect(download().getAttribute('aria-busy')).toBe('true');
    expect(show().disabled).toBe(true);
    await act(async () => finish({ data: exported }));
    expect(download().disabled).toBe(false);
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
});

describe('Download fallback: a textarea with Copy', () => {
  test('Show as text opens a read-only textarea labelled by the file name', async () => {
    const model = answering();
    open(model.port);
    expect(show().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('textbox')).toBeNull();
    await press(show());
    expect(show().getAttribute('aria-expanded')).toBe('true');
    const text = screen.getByRole<HTMLTextAreaElement>('textbox', { name: fileName });
    expect(text.readOnly).toBe(true);
    expect(text.value).toBe(json);
    expect(model.request).toHaveBeenCalledTimes(1);
    expect(saved).toHaveLength(0);
    await press(show());
    expect(show().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('textbox')).toBeNull();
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
