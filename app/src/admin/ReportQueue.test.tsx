import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import * as styles from './admin.css.ts';
import { offlineLineId } from './pages.tsx';
import type { AdminPort, AdminReport, Cursor, Page } from './port.ts';
import { ReportQueue } from './ReportQueue.tsx';
import { adminReport, fakeAdminPort, mountAdmin, watchEmptyStatuses } from './test-port.tsx';

const waiting = adminReport({ id: '3', key: 'L03:v1', status: 'needs-code' });
const limited = adminReport({ id: '2', key: 'own:w7', status: 'limited', createdAt: Date.parse('2026-12-07T10:00:00Z') });
const answered = adminReport({
  id: '1',
  key: 'L04:ex:gap2',
  status: 'open',
  createdAt: Date.parse('2026-12-06T10:00:00Z'),
  resolution: { at: Date.parse('2026-12-07T09:00:00Z'), code: 'failed', note: 'Try again tomorrow.' },
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const rows = (): HTMLElement[] => screen.getAllByRole('listitem');

const cursor = (): Cursor => ({}) as unknown as Cursor;

const page = (entries: AdminReport[], next: Cursor | null = null): Page<AdminReport> => ({ entries, next });

const queueOf = (...entries: AdminReport[]) => vi.fn(async () => page(entries));

const deferred = () => {
  let resolve: (value: Page<AdminReport>) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<Page<AdminReport>>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

const OLDER_FAILED = 'Older reports could not be loaded. Select Show older to try again.';
const OLDER_NONE = 'No reports were added. Select Show older to keep looking.';
const OLDER_BUSY = 'Loading older…';

const olderButton = () => screen.getByRole('button', { name: 'Show older' }) as HTMLButtonElement;

const queryOlderButton = () => screen.queryByRole('button', { name: 'Show older' });

const paged = (...reads: Promise<Page<AdminReport>>[]): AdminPort => {
  const reportQueue = vi.fn();
  for (const read of reads) reportQueue.mockReturnValueOnce(read);
  return fakeAdminPort({ reportQueue });
};

const newest = (next: Cursor = cursor()) => Promise.resolve(page([waiting], next));

const older = () => Promise.resolve(page([limited, answered]));

const reread = () => Promise.resolve(page([waiting, limited], cursor()));

const openFirstRow = () => userEvent.click(screen.getByRole('button', { name: /L03 · v1/ }));

const back = () => userEvent.click(screen.getByRole('button', { name: 'Back to reports' }));

async function recordFirstRow(): Promise<void> {
  await openFirstRow();
  await recordOpenReport();
}

async function recordOpenReport(): Promise<void> {
  await userEvent.type(await screen.findByLabelText('Issue number'), '498');
  await userEvent.click(screen.getByRole('button', { name: 'Record issue' }));
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Record issue' }));
}

test('the tab lists each row with the target, the status, the resolution and the dates', async () => {
  const port = fakeAdminPort({ reportQueue: queueOf(waiting, limited, answered) });
  mountAdmin(<ReportQueue />, port);
  await screen.findByRole('list');
  expect(rows()).toHaveLength(3);
  const [first, second, third] = rows() as [HTMLElement, HTMLElement, HTMLElement];
  expect(within(first).getByText('L03 · v1')).toBeDefined();
  expect(within(first).getByText('Needs an app fix')).toBeDefined();
  expect(within(first).getByText('Sent Dec 8')).toBeDefined();
  expect(within(second).getByText('Own word')).toBeDefined();
  expect(within(third).getByText('L04 · gap2')).toBeDefined();
  expect(within(third).getByText('This report could not be handled automatically.')).toBeDefined();
  expect(within(third).getByText('Try again tomorrow.')).toBeDefined();
  expect(within(third).getByText('Sent Dec 6')).toBeDefined();
  expect(within(third).getByText('Answered Dec 7')).toBeDefined();
  expect(within(third).getByText('Sent')).toBeDefined();
  expect(within(third).getByText('Answered')).toBeDefined();
  expect(within(first).queryByText(/^Answered/)).toBeNull();
});

test('the resolution note of a row carries the native language of the learner', async () => {
  mountAdmin(<ReportQueue />, fakeAdminPort({ reportQueue: queueOf({ ...answered, nativeLanguage: 'de' }) }));
  await screen.findByRole('list');
  expect(screen.getByText('Try again tomorrow.').getAttribute('lang')).toBe('de');
  expect(screen.getByText('Try again tomorrow.').getAttribute('dir')).toBe('auto');
});

test('a limited row has the warn chip', async () => {
  mountAdmin(<ReportQueue />, fakeAdminPort({ reportQueue: queueOf(waiting, limited) }));
  await screen.findByRole('list');
  const chip = within(rows()[1] as HTMLElement).getByText('Waiting');
  const plain = within(rows()[0] as HTMLElement).getByText('Needs an app fix');
  expect(chip.className).toBe(styles.state.warn);
  expect(plain.className).toBe(styles.state.plain);
});

test('an empty queue shows the empty line', async () => {
  mountAdmin(<ReportQueue />);
  expect(await screen.findByText('No open reports.')).toBeDefined();
  expect(screen.queryByRole('list')).toBeNull();
});

test('a failed read shows the offline line', async () => {
  mountAdmin(<ReportQueue />, fakeAdminPort({ reportQueue: vi.fn().mockRejectedValue(new Error('denied')) }));
  expect(await screen.findByText('The reports could not be loaded. Open them again when you are online.')).toBeDefined();
  expect(screen.queryByRole('list')).toBeNull();
});

test('offline starts no read', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const port = fakeAdminPort();
  mountAdmin(<ReportQueue />, port);
  expect(port.reportQueue).not.toHaveBeenCalled();
});

test('the read starts when the connection returns', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const port = fakeAdminPort({ reportQueue: queueOf(waiting) });
  mountAdmin(<ReportQueue />, port);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  await screen.findByRole('list');
  expect(port.reportQueue).toHaveBeenCalledTimes(1);
});

test('a row opens the report view and Back returns to the list', async () => {
  mountAdmin(<ReportQueue />, fakeAdminPort({ reportQueue: queueOf(waiting) }));
  await userEvent.click(await screen.findByRole('button', { name: /L03 · v1/ }));
  expect(screen.getByRole('button', { name: 'Back to reports' })).toBeDefined();
  expect(screen.queryByRole('button', { name: /L03 · v1/ })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'L03 · v1' }));
  await userEvent.click(screen.getByRole('button', { name: 'Back to reports' }));
  expect(screen.getByRole('button', { name: /L03 · v1/ })).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /L03 · v1/ }));
});

test('the header row shows with rows', async () => {
  mountAdmin(<ReportQueue />, fakeAdminPort({ reportQueue: queueOf(waiting) }));
  await screen.findByRole('list');
  const head = screen.getByText('Resolution').closest('[aria-hidden="true"]') as HTMLElement;
  for (const column of ['Report', 'Status', 'Resolution', 'Sent', 'Answered']) {
    expect(within(head).getByText(column)).toBeDefined();
  }
});

test('the header row does not show with an empty queue', async () => {
  mountAdmin(<ReportQueue />);
  await screen.findByText('No open reports.');
  expect(screen.queryByText('Resolution')).toBeNull();
});

test('a recorded report leaves the queue after the read repeats', async () => {
  const port = fakeAdminPort({
    reportQueue: vi
      .fn()
      .mockResolvedValueOnce(page([waiting]))
      .mockResolvedValueOnce(page([waiting])),
  });
  mountAdmin(<ReportQueue />, port);
  await userEvent.click(await screen.findByRole('button', { name: /L03 · v1/ }));
  await userEvent.type(await screen.findByLabelText('Issue number'), '498');
  await userEvent.click(screen.getByRole('button', { name: 'Record issue' }));
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Record issue' }));
  expect(await screen.findByText('No open reports.')).toBeDefined();
  expect(port.recordIssue).toHaveBeenCalledWith({ uid: 'learner-1', reportId: '3', issue: 498 });
  expect(port.reportQueue).toHaveBeenCalledTimes(2);
});

async function rejectFirstRow(): Promise<void> {
  await openFirstRow();
  await userEvent.click(screen.getByRole('button', { name: 'Reject report' }));
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reject report' }));
}

async function finishThenReread(finish: () => Promise<void>): Promise<ReturnType<typeof deferred>> {
  const reread = deferred();
  mountAdmin(<ReportQueue />, paged(Promise.resolve(page([waiting])), reread.promise));
  await screen.findByRole('list');
  await finish();
  return reread;
}

test.each([
  { action: 'Record', finish: recordFirstRow },
  { action: 'Reject', finish: rejectFirstRow },
])('after $action the focus moves to the first row once the rows are back', async ({ finish }) => {
  const reread = await finishThenReread(finish);
  expect(screen.queryByRole('list')).toBeNull();
  await act(async () => reread.resolve(page([waiting, limited, answered])));
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Own word/ }));
});

test.each([
  { action: 'Record', finish: recordFirstRow },
  { action: 'Reject', finish: rejectFirstRow },
])('after $action of the last report the focus moves to the empty line', async ({ finish }) => {
  const reread = await finishThenReread(finish);
  await act(async () => reread.resolve(page([waiting])));
  expect(document.activeElement).toBe(screen.getByText('No open reports.'));
});

test('after a record that leaves no rows and a cursor the focus moves to Show older', async () => {
  const reread = await finishThenReread(recordFirstRow);
  await act(async () => reread.resolve(page([waiting], cursor())));
  expect(document.activeElement).toBe(olderButton());
});

test('after a record a failed read moves the focus to the failure line', async () => {
  const reread = await finishThenReread(recordFirstRow);
  await act(async () => reread.reject(new Error('offline')));
  expect(document.activeElement).toBe(screen.getByText('The reports could not be loaded. Open them again when you are online.'));
});

const withOutside = (
  <>
    <button type="button">Outside</button>
    <ReportQueue />
  </>
);

const outsideButton = () => screen.getByRole('button', { name: 'Outside' });

test('after a record a focus moved outside the queue stays there once the rows are back', async () => {
  const reread = deferred();
  mountAdmin(withOutside, paged(Promise.resolve(page([waiting])), reread.promise));
  await screen.findByRole('list');
  await recordFirstRow();
  act(() => outsideButton().focus());
  await act(async () => reread.resolve(page([waiting, limited])));
  expect(rows()).toHaveLength(1);
  expect(document.activeElement).toBe(outsideButton());
});

test('after a record the focus moves to the first row when the dialog returned it to a control outside the queue', async () => {
  const reread = deferred();
  mountAdmin(withOutside, paged(Promise.resolve(page([waiting])), reread.promise));
  await screen.findByRole('list');
  await openFirstRow();
  await userEvent.type(await screen.findByLabelText('Issue number'), '498');
  act(() => outsideButton().focus());
  fireEvent.click(screen.getByRole('button', { name: 'Record issue' }));
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Record issue' }));
  expect(document.activeElement).toBe(outsideButton());
  await act(async () => reread.resolve(page([waiting, limited])));
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Own word/ }));
});

test('after a record a read repeated on reconnect moves the focus from the failure line to the first row', async () => {
  const failing = deferred();
  const repeated = deferred();
  mountAdmin(<ReportQueue />, paged(Promise.resolve(page([waiting])), failing.promise, repeated.promise));
  await screen.findByRole('list');
  await recordFirstRow();
  await act(async () => failing.reject(new Error('offline')));
  expect(document.activeElement).toBe(screen.getByText('The reports could not be loaded. Open them again when you are online.'));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  await act(async () => repeated.resolve(page([waiting, limited])));
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Own word/ }));
});

test('Show older calls the port with the cursor, appends the page and goes away at the last page', async () => {
  const next = cursor();
  const port = paged(newest(next), older());
  mountAdmin(<ReportQueue />, port);
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  expect(port.reportQueue).toHaveBeenLastCalledWith(next);
  expect(rows()).toHaveLength(3);
  expect(queryOlderButton()).toBeNull();
});

test('a queue without a cursor has no Show older', async () => {
  mountAdmin(<ReportQueue />, fakeAdminPort({ reportQueue: queueOf(waiting) }));
  await screen.findByRole('list');
  expect(queryOlderButton()).toBeNull();
});

test('Show older is disabled and busy while it loads', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise));
  await screen.findByRole('list');
  expect(olderButton().querySelector('[aria-hidden="true"]')).toBeNull();
  await userEvent.click(olderButton());
  expect(olderButton().getAttribute('aria-disabled')).toBe('true');
  expect(olderButton().getAttribute('aria-busy')).toBe('true');
  expect(olderButton().querySelector('[aria-hidden="true"]')).not.toBeNull();
  await act(async () => pending.resolve(page([limited])));
  expect(queryOlderButton()).toBeNull();
});

test('offline disables Show older', async () => {
  const port = paged(newest(), older());
  mountAdmin(<ReportQueue />, port);
  await screen.findByRole('list');
  olderButton().focus();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(olderButton().disabled).toBe(false);
  expect(olderButton().getAttribute('aria-disabled')).toBe('true');
  expect(olderButton().getAttribute('aria-describedby')).toBe(offlineLineId);
  expect(document.activeElement).toBe(olderButton());
  await userEvent.click(olderButton());
  expect(port.reportQueue).toHaveBeenCalledTimes(1);
});

test('a failed older page keeps the list, shows the load error and leaves Show older enabled', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await act(async () => pending.reject(new Error('offline')));
  expect(screen.getByText(OLDER_FAILED)).toBeDefined();
  expect(rows()).toHaveLength(1);
  expect(olderButton().getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(olderButton());
});

test('the older-page failure line hides while offline and returns online', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await act(async () => pending.reject(new Error('offline')));
  expect(screen.getByText(OLDER_FAILED)).toBeDefined();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(screen.queryByText(OLDER_FAILED)).toBeNull();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(screen.getByText(OLDER_FAILED)).toBeDefined();
});

test('the tab alone gives assistive technology its loading line', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  mountAdmin(<ReportQueue />, paged(deferred().promise));
  await act(async () => undefined);
  act(() => vi.advanceTimersByTime(300));
  expect(screen.getByText('Loading…').closest('[aria-hidden]')).toBeNull();
});

test('a failed first read fills a mounted status region', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(pending.promise));
  await screen.findByText('Loading…');
  const filled = watchEmptyStatuses();
  await act(async () => pending.reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The reports could not be loaded. Open them again when you are online.');
});

test('an empty first read fills a mounted status region', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(pending.promise));
  await screen.findByText('Loading…');
  const filled = watchEmptyStatuses();
  await act(async () => pending.resolve(page([])));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('No open reports.');
});

test('the empty line of a first read has no tabindex', async () => {
  mountAdmin(<ReportQueue />);
  const line = await screen.findByText('No open reports.');
  expect(line.hasAttribute('tabindex')).toBe(false);
});

test('a failed older page and a failed retry fill the same mounted status region', async () => {
  const firstTry = deferred();
  const retry = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), firstTry.promise, retry.promise));
  await screen.findByRole('list');
  const filled = watchEmptyStatuses();
  await userEvent.click(olderButton());
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe(OLDER_BUSY);
  await act(async () => firstTry.reject(new Error('offline')));
  expect(filled()).toHaveLength(1);
  const region = filled()[0] as HTMLElement;
  expect(region.textContent).toBe(OLDER_FAILED);
  await userEvent.click(olderButton());
  expect(region.textContent).toBe(OLDER_BUSY);
  expect(region.classList).toContain(styles.statusSlot);
  await act(async () => retry.reject(new Error('offline')));
  expect(filled()).toEqual([region]);
  expect(region.textContent).toBe(OLDER_FAILED);
});

test.each([
  { read: 'a failed read', settle: (pending: ReturnType<typeof deferred>) => pending.reject(new Error('offline')) },
  { read: 'a rowless read with a cursor', settle: (pending: ReturnType<typeof deferred>) => pending.resolve(page([], cursor())) },
])('focus stays on Show older during and after $read', async ({ settle }) => {
  const pending = deferred();
  const port = paged(newest(), pending.promise);
  mountAdmin(<ReportQueue />, port);
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  expect(olderButton().disabled).toBe(false);
  expect(olderButton().getAttribute('aria-disabled')).toBe('true');
  expect(olderButton().getAttribute('aria-describedby')).toBeNull();
  expect(document.activeElement).toBe(olderButton());
  await userEvent.click(olderButton());
  expect(port.reportQueue).toHaveBeenCalledTimes(2);
  await act(async () => settle(pending));
  expect(olderButton().getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(olderButton());
});

test('a rowless read with a cursor left fills the region of Show older and keeps the focus', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise));
  await screen.findByRole('list');
  const filled = watchEmptyStatuses();
  await userEvent.click(olderButton());
  await act(async () => pending.resolve(page([], cursor())));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe(OLDER_NONE);
  expect(filled()[0]?.classList).toContain(styles.statusSlot);
  expect(document.activeElement).toBe(olderButton());
});

test('the line of a rowless read hides while offline and returns online', async () => {
  mountAdmin(<ReportQueue />, paged(newest(), Promise.resolve(page([], cursor()))));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  expect(screen.getByText(OLDER_NONE)).toBeDefined();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(screen.queryByText(OLDER_NONE)).toBeNull();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(screen.getByText(OLDER_NONE)).toBeDefined();
});

test('the line of a rowless read goes when the next read starts', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), Promise.resolve(page([], cursor())), pending.promise));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  expect(screen.getByText(OLDER_NONE)).toBeDefined();
  await userEvent.click(olderButton());
  expect(screen.queryByText(OLDER_NONE)).toBeNull();
});

test('the line of a rowless read does not come back after a report is recorded', async () => {
  mountAdmin(<ReportQueue />, paged(newest(), Promise.resolve(page([], cursor())), reread()));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  expect(screen.getByText(OLDER_NONE)).toBeDefined();
  await recordFirstRow();
  await screen.findByRole('list');
  expect(olderButton()).toBeDefined();
  expect(screen.queryByText(OLDER_NONE)).toBeNull();
});

test('focus moves to the first new row after Show older', async () => {
  mountAdmin(<ReportQueue />, paged(newest(), older()));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Own word/ }));
});

test('a page with no entries and a cursor shows Show older and no empty line', async () => {
  mountAdmin(<ReportQueue />, paged(Promise.resolve(page([], cursor())), older()));
  expect(await screen.findByRole('button', { name: 'Show older' })).toBeDefined();
  expect(screen.queryByText('No open reports.')).toBeNull();
  expect(screen.queryByRole('list')).toBeNull();
  expect(screen.queryByText('Resolution')).toBeNull();
  await userEvent.click(olderButton());
  expect(rows()).toHaveLength(2);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Own word/ }));
});

test('an empty last older page moves the focus to the last row', async () => {
  mountAdmin(<ReportQueue />, paged(newest(), Promise.resolve(page([]))));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  expect(queryOlderButton()).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /L03 · v1/ }));
});

test('a last older page with only a recorded report moves the focus to the last row', async () => {
  mountAdmin(<ReportQueue />, paged(newest(), reread(), Promise.resolve(page([waiting]))));
  await screen.findByRole('list');
  await recordFirstRow();
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  expect(rows()).toHaveLength(1);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Own word/ }));
});

test.each([
  { at: 'a last older page', next: null },
  { at: 'an older page with a cursor', next: cursor() },
])('$at that starts with a recorded report moves the focus to its first visible row', async ({ next }) => {
  const later = adminReport({ id: '0', key: 'L05:v2' });
  mountAdmin(<ReportQueue />, paged(newest(), reread(), Promise.resolve(page([waiting, answered, later], next))));
  await screen.findByRole('list');
  await recordFirstRow();
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  expect(rows()).toHaveLength(3);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /L04 · gap2/ }));
});

test('an empty last older page of a queue with no rows moves the focus to the empty line', async () => {
  mountAdmin(<ReportQueue />, paged(Promise.resolve(page([], cursor())), Promise.resolve(page([]))));
  await userEvent.click(await screen.findByRole('button', { name: 'Show older' }));
  expect(document.activeElement).toBe(screen.getByText('No open reports.'));
});

test('appended pages stay after Back and the focus returns to the row', async () => {
  const port = paged(newest(), older());
  mountAdmin(<ReportQueue />, port);
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await userEvent.click(screen.getByRole('button', { name: /L04 · gap2/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Back to reports' }));
  expect(rows()).toHaveLength(3);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /L04 · gap2/ }));
  expect(port.reportQueue).toHaveBeenCalledTimes(2);
});

test('after a record the queue reads the first page again and hides the recorded report', async () => {
  const port = paged(newest(), older(), reread());
  mountAdmin(<ReportQueue />, port);
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await recordFirstRow();
  await screen.findByRole('list');
  expect(port.reportQueue).toHaveBeenCalledTimes(3);
  expect(port.reportQueue).toHaveBeenLastCalledWith();
  expect(rows()).toHaveLength(1);
  expect(screen.queryByRole('button', { name: /L03 · v1/ })).toBeNull();
});

test('an older page that arrives after the new read is dropped', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise, reread()));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await recordFirstRow();
  await screen.findByRole('list');
  expect(olderButton().getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Own word/ }));
  await act(async () => pending.resolve(page([limited, answered])));
  expect(rows()).toHaveLength(1);
  expect(olderButton().getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Own word/ }));
});

test('an older page that fails after the new read shows no error', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise, reread()));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await recordFirstRow();
  await screen.findByRole('list');
  await act(async () => pending.reject(new Error('offline')));
  expect(screen.queryByText(OLDER_FAILED)).toBeNull();
  expect(olderButton().getAttribute('aria-disabled')).toBeNull();
});

test('a rowless page that arrives after Back fills the region of Show older and leaves the focus on the opened row', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await openFirstRow();
  await back();
  const region = screen.getByText(OLDER_BUSY).closest('[role="status"]');
  expect(region).not.toBeNull();
  const filled = watchEmptyStatuses();
  await act(async () => pending.resolve(page([], cursor())));
  expect(filled()).toHaveLength(0);
  expect(screen.getByText(OLDER_NONE).closest('[role="status"]')).toBe(region);
  expect(region?.textContent).toBe(OLDER_NONE);
  expect(region?.classList).toContain(styles.statusSlot);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /L03 · v1/ }));
});

test.each([
  { read: 'a failed read', settle: (pending: ReturnType<typeof deferred>) => pending.reject(new Error('offline')), line: OLDER_FAILED },
  { read: 'a rowless read', settle: (pending: ReturnType<typeof deferred>) => pending.resolve(page([], cursor())), line: OLDER_NONE },
])('Back after $read ended behind a report mounts the status region before its line is exposed', async ({ settle, line }) => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await openFirstRow();
  await act(async () => settle(pending));
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole('button', { name: 'Back to reports' }));
  const text = screen.getByText(line);
  const region = text.closest('[role="status"]');
  expect(region).not.toBeNull();
  expect(text.getAttribute('aria-hidden')).toBe('true');
  act(() => vi.advanceTimersByTime(299));
  expect(text.getAttribute('aria-hidden')).toBe('true');
  act(() => vi.advanceTimersByTime(1));
  expect(text.getAttribute('aria-hidden')).toBeNull();
  expect(text.closest('[role="status"]')).toBe(region);
  expect(olderButton().getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /L03 · v1/ }));
});

async function failOlderBehindReport(): Promise<void> {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await openFirstRow();
  await act(async () => pending.reject(new Error('offline')));
}

const clickBack = () => fireEvent.click(screen.getByRole('button', { name: 'Back to reports' }));

const clickFirstRow = () => fireEvent.click(screen.getByRole('button', { name: /L03 · v1/ }));

function expectHeldThenExposed(line: string): void {
  const text = screen.getByText(line);
  const region = text.closest('[role="status"]');
  expect(region).not.toBeNull();
  expect(text.getAttribute('aria-hidden')).toBe('true');
  act(() => vi.advanceTimersByTime(299));
  expect(text.getAttribute('aria-hidden')).toBe('true');
  act(() => vi.advanceTimersByTime(1));
  expect(text.getAttribute('aria-hidden')).toBeNull();
  expect(text.closest('[role="status"]')).toBe(region);
}

test('Back while an older read runs mounts the status region before the loading line is exposed', async () => {
  mountAdmin(<ReportQueue />, paged(newest(), deferred().promise));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await openFirstRow();
  vi.useFakeTimers();
  clickBack();
  expectHeldThenExposed(OLDER_BUSY);
});

test('a line still held when a report opens again is held again on the next Back', async () => {
  await failOlderBehindReport();
  vi.useFakeTimers();
  clickBack();
  act(() => vi.advanceTimersByTime(100));
  clickFirstRow();
  clickBack();
  expectHeldThenExposed(OLDER_FAILED);
});

test('a line held on Back while offline is still held after a reconnect inside a report', async () => {
  await failOlderBehindReport();
  vi.useFakeTimers();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });
  clickBack();
  expect(screen.queryByText(OLDER_FAILED)).toBeNull();
  act(() => vi.advanceTimersByTime(300));
  clickFirstRow();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  clickBack();
  expectHeldThenExposed(OLDER_FAILED);
});

test('a failure line that showed before a report opened is not hidden again on Back', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await act(async () => pending.reject(new Error('offline')));
  await openFirstRow();
  await back();
  expect(screen.getByText(OLDER_FAILED).getAttribute('aria-hidden')).toBeNull();
});

test('a rowless page that arrives after the new read shows no line', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise, reread()));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await recordFirstRow();
  await screen.findByRole('list');
  await act(async () => pending.resolve(page([], cursor())));
  expect(olderButton()).toBeDefined();
  expect(screen.queryByText(OLDER_NONE)).toBeNull();
});

test('a rowless page that arrives while a report is open shows no line after the report is recorded', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise, reread()));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await openFirstRow();
  await act(async () => pending.resolve(page([], cursor())));
  await recordOpenReport();
  await screen.findByRole('list');
  expect(olderButton()).toBeDefined();
  expect(screen.queryByText(OLDER_NONE)).toBeNull();
});

test('a failed read that ends after Back shows the failure line and no rowless line', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await openFirstRow();
  await back();
  await act(async () => pending.reject(new Error('offline')));
  expect(screen.getByText(OLDER_FAILED)).toBeDefined();
  expect(screen.queryByText(OLDER_NONE)).toBeNull();
});

test('a read that fails while a report is open leaves no rowless line after the report is recorded', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise, reread()));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await openFirstRow();
  await act(async () => pending.reject(new Error('offline')));
  await recordOpenReport();
  await screen.findByRole('list');
  expect(olderButton()).toBeDefined();
  expect(screen.queryByText(OLDER_NONE)).toBeNull();
});

test('an older page that arrives after Back leaves the focus on the opened row', async () => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await userEvent.click(screen.getByRole('button', { name: /L03 · v1/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Back to reports' }));
  await act(async () => pending.resolve(page([limited, answered])));
  expect(rows()).toHaveLength(3);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /L03 · v1/ }));
});

test.each([
  { at: 'an empty last older page', entries: [], row: /L03 · v1/ },
  { at: 'a last older page', entries: [limited, answered], row: /Own word/ },
])('$at that arrives after Back moves the focus from Show older to a row', async ({ entries, row }) => {
  const pending = deferred();
  mountAdmin(<ReportQueue />, paged(newest(), pending.promise));
  await screen.findByRole('list');
  await userEvent.click(olderButton());
  await openFirstRow();
  await back();
  await userEvent.tab();
  expect(document.activeElement).toBe(olderButton());
  await act(async () => pending.resolve(page(entries)));
  expect(queryOlderButton()).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: row }));
});
