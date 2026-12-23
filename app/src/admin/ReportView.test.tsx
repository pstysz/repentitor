import { newIssueUrl } from '@repentitor/core/report/issue';
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { spinner } from '../theme/button.css.ts';
import * as styles from './admin.css.ts';
import { offlineLineId } from './pages.tsx';
import type { AdminPort, AdminReport } from './port.ts';
import { ReportView } from './ReportView.tsx';
import { adminReport, fakeAdminPort, mountAdmin, watchEmptyStatuses } from './test-port.tsx';

const text = { title: 'Report on L03 v1: accept', body: '## Steps to reproduce\n1. Open item `v1` of lesson `L03`.\n' };

const denied = Object.assign(new Error('denied'), { code: 'functions/permission-denied' });

function mount(over: Partial<AdminPort> = {}, report: AdminReport = adminReport()): { port: AdminPort; onBack: () => void; onDone: () => void } {
  const port = fakeAdminPort({ issueText: vi.fn(async () => text), ...over });
  const onBack = vi.fn();
  const onDone = vi.fn();
  mountAdmin(<ReportView report={report} onBack={onBack} onDone={onDone} />, port);
  return { port, onBack, onDone };
}

const CREATE_LINK = 'Create issue (opens in a new tab)';

const dialog = (): HTMLElement => screen.getByRole('alertdialog');

async function enterIssue(value: string): Promise<void> {
  await userEvent.type(screen.getByLabelText('Issue number'), value);
}

afterEach(() => {
  vi.restoreAllMocks();
});

test('a needs-code report shows the report and the steps', async () => {
  mount();
  expect(await screen.findByRole('link', { name: CREATE_LINK })).toBeDefined();
  expect(screen.getByText('The second answer is fine too.')).toBeDefined();
  expect(screen.getByText('get up')).toBeDefined();
  expect(screen.getByText('The checker ignores the second answer.')).toBeDefined();
  expect(screen.getAllByRole('listitem').map((step) => within(step).getByRole('heading').textContent)).toEqual([
    'Create the issue',
    'Record the issue number',
  ]);
  expect(screen.getByRole('button', { name: 'Reject report' })).toBeDefined();
});

test('the report text of the learner and the model carries its language', () => {
  mount({}, adminReport({ nativeLanguage: 'de' }));
  expect(screen.getByText('get up').getAttribute('lang')).toBe('en');
  expect(screen.getByText('The checker ignores the second answer.').getAttribute('lang')).toBe('en');
  expect(screen.getByText('The second answer is fine too.').getAttribute('lang')).toBe('de');
  expect(screen.getByText('The second answer is fine too.').getAttribute('dir')).toBe('auto');
  expect(screen.getByText('My answer should be accepted').hasAttribute('lang')).toBe(false);
});

test('the comment has no language when the native language is unknown', () => {
  mount();
  expect(screen.getByText('The second answer is fine too.').hasAttribute('lang')).toBe(false);
});

test('Create issue is a link to the new issue with the sanitized text', async () => {
  const { port } = mount();
  const link = await screen.findByRole('link', { name: CREATE_LINK });
  expect(port.issueText).toHaveBeenCalledWith(adminReport());
  expect(link.getAttribute('href')).toBe(newIssueUrl(text));
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toBe('noopener noreferrer');
});

test('Create issue is a disabled button while the text loads and when it fails', async () => {
  mount({ issueText: vi.fn().mockRejectedValue(new Error('denied')) });
  expect(await screen.findByText('The issue text could not be loaded.')).toBeDefined();
  expect((screen.getByRole('button', { name: 'Create issue' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole('link', { name: CREATE_LINK })).toBeNull();
});

test('a failed issue text read fills a mounted status region', async () => {
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<never>((_done, fail) => (reject = fail));
  mount({ issueText: vi.fn(() => pending) });
  await screen.findByRole('button', { name: 'Create issue' });
  const filled = watchEmptyStatuses();
  await act(async () => reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The issue text could not be loaded.');
  expect(filled()[0]?.classList).toContain(styles.statusSlot);
});

test('Create issue shows a spinner while the text loads', async () => {
  mount({ issueText: vi.fn(() => new Promise<never>(() => undefined)) });
  expect(screen.getByRole('button', { name: 'Create issue' }).getAttribute('aria-busy')).toBe('true');
});

test('the disabled Create issue button is described by the failure line', async () => {
  mount({ issueText: vi.fn().mockRejectedValue(new Error('denied')) });
  const line = await screen.findByText('The issue text could not be loaded.');
  expect(line.id).not.toBe('');
  expect(screen.getByRole('button', { name: 'Create issue' }).getAttribute('aria-describedby')).toBe(line.id);
});

test('the Create issue button has no description while the text loads', async () => {
  mount({ issueText: vi.fn(() => new Promise<never>(() => undefined)) });
  expect(screen.getByRole('button', { name: 'Create issue' }).getAttribute('aria-describedby')).toBeNull();
});

const retryButton = (): HTMLButtonElement => screen.getByRole('button', { name: 'Retry' });

const LOADING = 'Loading the issue text…';

test('a failed issue text read can be retried in the view', async () => {
  const issueText = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(text);
  mount({ issueText });
  const line = await screen.findByText('The issue text could not be loaded.');
  expect(retryButton().getAttribute('aria-describedby')).toBe(line.id);
  await userEvent.click(retryButton());
  const link = await screen.findByRole('link', { name: CREATE_LINK });
  expect(issueText).toHaveBeenCalledTimes(2);
  expect(link.getAttribute('href')).toBe(newIssueUrl(text));
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(screen.queryByText('The issue text could not be loaded.')).toBeNull();
  expect(document.activeElement).toBe(link);
});

test('a retry under StrictMode ends with the focus on the Create issue link', async () => {
  let failing = true;
  const issueText = vi.fn(async () => {
    if (failing) throw new Error('denied');
    return text;
  });
  mountAdmin(
    <StrictMode>
      <ReportView report={adminReport()} onBack={vi.fn()} onDone={vi.fn()} />
    </StrictMode>,
    fakeAdminPort({ issueText }),
  );
  await screen.findByText('The issue text could not be loaded.');
  failing = false;
  await userEvent.click(retryButton());
  const link = await screen.findByRole('link', { name: CREATE_LINK });
  expect(document.activeElement).toBe(link);
});

test('a focused Create issue link that goes offline gives the focus to its step title', async () => {
  mount();
  const link = await screen.findByRole('link', { name: CREATE_LINK });
  link.focus();
  const title = screen.getByRole('heading', { name: 'Create the issue' });
  const titleFocused = vi.fn();
  title.addEventListener('focus', titleFocused);
  fireEvent.change(screen.getByLabelText('Issue number'), { target: { value: '498' } });
  expect(titleFocused).not.toHaveBeenCalled();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(screen.queryByRole('link', { name: CREATE_LINK })).toBeNull();
  expect(document.activeElement).toBe(title);
});

test('Retry keeps focus and ignores presses while the text loads again', async () => {
  let fail: () => void = () => undefined;
  const issueText = vi
    .fn()
    .mockRejectedValueOnce(new Error('denied'))
    .mockImplementation(
      () =>
        new Promise<never>((_resolve, reject) => {
          fail = () => reject(new Error('denied'));
        }),
    );
  mount({ issueText });
  await screen.findByText('The issue text could not be loaded.');
  const button = retryButton();
  await userEvent.click(button);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
  expect(screen.getByRole('button', { name: 'Create issue' }).getAttribute('aria-busy')).toBe('true');
  await userEvent.click(button);
  expect(issueText).toHaveBeenCalledTimes(2);
  await act(async () => fail());
  expect(screen.getByText('The issue text could not be loaded.')).toBeDefined();
  expect(button.getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(button);
});

test('Retry is busy with a spinner only while it retries online', async () => {
  let fail: () => void = () => undefined;
  const issueText = vi
    .fn()
    .mockRejectedValueOnce(new Error('denied'))
    .mockImplementation(
      () =>
        new Promise<never>((_resolve, reject) => {
          fail = () => reject(new Error('denied'));
        }),
    );
  mount({ issueText });
  await screen.findByText('The issue text could not be loaded.');
  const button = retryButton();
  const busy = (): [string | null, boolean] => [button.getAttribute('aria-busy'), button.querySelector(`.${spinner}`) !== null];
  expect(busy()).toEqual([null, false]);
  await userEvent.click(button);
  expect(busy()).toEqual(['true', true]);
  await act(async () => fail());
  expect(busy()).toEqual([null, false]);
  await userEvent.click(button);
  expect(busy()).toEqual(['true', true]);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(busy()).toEqual([null, false]);
  expect(button.getAttribute('aria-disabled')).toBe('true');
});

test('Retry leaves the focus where the admin moved it', async () => {
  let load: () => void = () => undefined;
  const issueText = vi
    .fn()
    .mockRejectedValueOnce(new Error('denied'))
    .mockImplementation(
      () =>
        new Promise((resolve) => {
          load = () => resolve(text);
        }),
    );
  mount({ issueText });
  await screen.findByText('The issue text could not be loaded.');
  await userEvent.click(retryButton());
  await userEvent.click(screen.getByLabelText('Issue number'));
  await act(async () => load());
  expect(screen.getByRole('link', { name: CREATE_LINK })).toBeDefined();
  expect(document.activeElement).toBe(screen.getByLabelText('Issue number'));
});

test('offline disables Retry', async () => {
  const issueText = vi.fn().mockRejectedValue(new Error('denied'));
  mount({ issueText });
  await screen.findByText('The issue text could not be loaded.');
  const button = retryButton();
  button.focus();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(button.getAttribute('aria-describedby')).toBe(offlineLineId);
  expect(document.activeElement).toBe(button);
  await userEvent.click(button);
  expect(issueText).toHaveBeenCalledOnce();
});

test('Retry announces the load in the status region, only while it retries online', async () => {
  const issueText = vi
    .fn()
    .mockRejectedValueOnce(new Error('denied'))
    .mockImplementation(() => new Promise<never>(() => undefined));
  mount({ issueText });
  expect(screen.queryByText(LOADING)).toBeNull();
  const region = (await screen.findByText('The issue text could not be loaded.')).closest('[role="status"]');
  await userEvent.click(retryButton());
  expect(screen.getByText(LOADING).closest('[role="status"]')).toBe(region);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(screen.queryByText(LOADING)).toBeNull();
});

test('Retry and Create issue cancel a held Enter and accept a single one', async () => {
  mount({ issueText: vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(text) });
  await screen.findByText('The issue text could not be loaded.');
  expect(fireEvent.keyDown(retryButton(), { key: 'Enter', repeat: true })).toBe(false);
  expect(fireEvent.keyDown(retryButton(), { key: 'Enter' })).toBe(true);
  await userEvent.click(retryButton());
  const link = await screen.findByRole('link', { name: CREATE_LINK });
  expect(fireEvent.keyDown(link, { key: 'Enter', repeat: true })).toBe(false);
  expect(fireEvent.keyDown(link, { key: 'Enter' })).toBe(true);
});

test('a needs-code report shows its resolution note', () => {
  const resolution = { at: Date.parse('2026-12-09T10:00:00Z'), note: 'The app must accept both answers.' };
  mount({}, adminReport({ nativeLanguage: 'de', resolution }));
  const note = screen.getByText('The app must accept both answers.');
  expect(note.getAttribute('lang')).toBe('de');
  expect(note.getAttribute('dir')).toBe('auto');
  expect(screen.getByText('Note for the learner')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Reject report' })).toBeDefined();
});

test('Record issue stays disabled until the field holds a positive integer', async () => {
  mount();
  const record = (): HTMLButtonElement => screen.getByRole('button', { name: 'Record issue' });
  expect(record().disabled).toBe(true);
  expect(screen.getByText('Enter the issue number to record it.')).toBeDefined();
  for (const value of ['0', '-3', '1.5', 'abc', '12x']) {
    await userEvent.clear(screen.getByLabelText('Issue number'));
    await enterIssue(value);
    expect(record().disabled).toBe(true);
  }
  await userEvent.clear(screen.getByLabelText('Issue number'));
  await enterIssue('498');
  expect(record().disabled).toBe(false);
  expect(screen.queryByText('Enter the issue number to record it.')).toBeNull();
});

test('Record issue opens the confirm dialog and its Primary records the issue', async () => {
  const { port, onDone } = mount();
  await enterIssue('498');
  await userEvent.click(screen.getByRole('button', { name: 'Record issue' }));
  expect(within(dialog()).getByRole('heading', { name: 'Record issue 498?' })).toBeDefined();
  expect(within(dialog()).getByText('L03 · v1')).toBeDefined();
  expect(within(dialog()).getByRole('button', { name: 'Cancel' })).toBeDefined();
  expect(port.recordIssue).not.toHaveBeenCalled();
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Record issue' }));
  expect(port.recordIssue).toHaveBeenCalledWith({ uid: 'learner-1', reportId: '3', issue: 498 });
  expect(await screen.findByText('Recorded as issue 498.')).toBeDefined();
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

test('going offline in a dialog shows the offline line and disables the action', async () => {
  mount();
  await enterIssue('498');
  await userEvent.click(screen.getByRole('button', { name: 'Record issue' }));
  expect(within(dialog()).queryByText('The admin panel needs a connection.')).toBeNull();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  const line = within(dialog()).getByText('The admin panel needs a connection.');
  const action = within(dialog()).getByRole('button', { name: 'Record issue' });
  expect(action.getAttribute('aria-disabled')).toBe('true');
  expect(action.getAttribute('aria-describedby')).toBe(line.id);
});

test('Cancel closes the record dialog and calls nothing', async () => {
  const { port, onDone } = mount();
  await enterIssue('498');
  await userEvent.click(screen.getByRole('button', { name: 'Record issue' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(port.recordIssue).not.toHaveBeenCalled();
  expect(onDone).not.toHaveBeenCalled();
});

test('a failed record shows the failed line and keeps the dialog open', async () => {
  const { port, onDone } = mount({ recordIssue: vi.fn().mockRejectedValue(denied) });
  await enterIssue('498');
  await userEvent.click(screen.getByRole('button', { name: 'Record issue' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Record issue' }));
  expect(await within(dialog()).findByText('The change failed: permission-denied. Nothing changed.')).toBeDefined();
  expect(port.recordIssue).toHaveBeenCalledTimes(1);
  expect(onDone).not.toHaveBeenCalled();
  expect((within(dialog()).getByRole('button', { name: 'Record issue' }) as HTMLButtonElement).getAttribute('aria-disabled')).toBeNull();
});

test('Reject report opens the dialog with Keep report as the Primary and an optional note', async () => {
  const { port, onDone } = mount();
  await userEvent.click(screen.getByRole('button', { name: 'Reject report' }));
  expect(within(dialog()).getByRole('heading', { name: 'Reject this report?' })).toBeDefined();
  expect(within(dialog()).getByLabelText('Note for the learner (optional)')).toBeDefined();
  await vi.waitFor(() => expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Keep report' })));
  await userEvent.type(within(dialog()).getByLabelText('Note for the learner (optional)'), 'The task is correct.');
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Reject report' }));
  expect(port.rejectReport).toHaveBeenCalledWith({ uid: 'learner-1', reportId: '3', note: 'The task is correct.' });
  expect(await screen.findByText('Rejected.')).toBeDefined();
  expect(onDone).toHaveBeenCalledTimes(1);
});

test('the reject note field names the native language of the learner and carries it', async () => {
  mount({}, adminReport({ nativeLanguage: 'de' }));
  await userEvent.click(screen.getByRole('button', { name: 'Reject report' }));
  const note = within(dialog()).getByLabelText('Note for the learner in German (optional)');
  expect(note.getAttribute('lang')).toBe('de');
  expect(note.getAttribute('dir')).toBe('auto');
});

test('the reject note field has no language when the native language is unknown', async () => {
  mount();
  await userEvent.click(screen.getByRole('button', { name: 'Reject report' }));
  const note = within(dialog()).getByLabelText('Note for the learner (optional)');
  expect(note.hasAttribute('lang')).toBe(false);
  expect(note.getAttribute('dir')).toBe('auto');
});

test('a blank note is left out of the rejection', async () => {
  const { port } = mount();
  await userEvent.click(screen.getByRole('button', { name: 'Reject report' }));
  await userEvent.type(within(dialog()).getByLabelText('Note for the learner (optional)'), '   ');
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Reject report' }));
  expect(port.rejectReport).toHaveBeenCalledWith({ uid: 'learner-1', reportId: '3' });
});

test('Keep report closes the reject dialog and calls nothing', async () => {
  const { port } = mount();
  await userEvent.click(screen.getByRole('button', { name: 'Reject report' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Keep report' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(port.rejectReport).not.toHaveBeenCalled();
});

test('a failed rejection shows the failed line and keeps the dialog open', async () => {
  const { onDone } = mount({ rejectReport: vi.fn().mockRejectedValue(denied) });
  await userEvent.click(screen.getByRole('button', { name: 'Reject report' }));
  await userEvent.click(within(dialog()).getByRole('button', { name: 'Reject report' }));
  expect(await within(dialog()).findByText('The change failed: permission-denied. Nothing changed.')).toBeDefined();
  expect(onDone).not.toHaveBeenCalled();
});

test('the reject action keeps focus and ignores presses during the call and after it fails', async () => {
  let fail: () => void = () => undefined;
  const rejectReport = vi.fn(
    () =>
      new Promise<void>((_resolve, reject) => {
        fail = () => reject(denied);
      }),
  );
  mount({ rejectReport });
  await userEvent.click(screen.getByRole('button', { name: 'Reject report' }));
  await vi.waitFor(() => expect(document.activeElement).toBe(within(dialog()).getByRole('button', { name: 'Keep report' })));
  const button = within(dialog()).getByRole<HTMLButtonElement>('button', { name: 'Reject report' });
  button.focus();
  await act(async () => fireEvent.click(button));
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
  await act(async () => fireEvent.click(button));
  expect(rejectReport).toHaveBeenCalledOnce();
  await act(async () => fail());
  expect(button.getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(button);
});

test('a recorded report shows the issue and no actions', async () => {
  const issued = adminReport({ status: 'issued', resolution: { at: Date.parse('2026-12-09T10:00:00Z'), code: 'issued', issue: 498 } });
  const { port } = mount({}, issued);
  expect(screen.getByText('Recorded as issue 498.')).toBeDefined();
  expect(screen.getByText('Both actions are off.')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Record issue' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Reject report' })).toBeNull();
  expect(screen.queryByRole('link', { name: CREATE_LINK })).toBeNull();
  expect(port.issueText).not.toHaveBeenCalled();
});

test('a rejected report shows the rejection and its note', async () => {
  mount(
    {},
    adminReport({ status: 'rejected', resolution: { at: Date.parse('2026-12-09T10:00:00Z'), code: 'rejected', note: 'The task is correct.' } }),
  );
  expect(screen.getByText('Rejected.')).toBeDefined();
  expect(screen.getByText('The task is correct.')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Reject report' })).toBeNull();
});

test('the resolution note carries the native language of the learner', () => {
  const resolution = { at: Date.parse('2026-12-09T10:00:00Z'), code: 'rejected' as const, note: 'The task is correct.' };
  mount({}, adminReport({ status: 'rejected', nativeLanguage: 'de', resolution }));
  expect(screen.getByText('The task is correct.').getAttribute('lang')).toBe('de');
  expect(screen.getByText('The task is correct.').getAttribute('dir')).toBe('auto');
});

test('a report that waits for the retry shows no actions', async () => {
  mount({}, adminReport({ status: 'limited' }));
  expect(screen.getByText('Not waiting for an app fix.')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Record issue' })).toBeNull();
});

test('offline disables every action', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  mount();
  await enterIssue('498');
  expect(screen.queryByRole('link', { name: CREATE_LINK })).toBeNull();
  expect((screen.getByRole('button', { name: 'Create issue' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Record issue' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Reject report' }) as HTMLButtonElement).disabled).toBe(true);
});

test('Back calls onBack', async () => {
  const { onBack } = mount();
  await userEvent.click(screen.getByRole('button', { name: 'Back to reports' }));
  expect(onBack).toHaveBeenCalledTimes(1);
});
