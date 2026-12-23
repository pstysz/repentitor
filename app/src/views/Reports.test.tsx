import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { WordPage } from '@repentitor/core/store/words';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import type { LearnerData } from '../learner/port.ts';
import type { ProfileData, ReportRow } from '../profile/port.ts';
import { readSeen, writeSeen } from '../reports/seen.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner, liveLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

const lesson3 = {
  id: 'L03',
  kind: 'lesson',
  number: 3,
  items: [
    { id: 'c01', kind: 'correction', native: 'Ona pracuje w biurze.', full: 'She WORKS in an office.' },
    { id: 'v01', kind: 'vocab', native: 'obudzić się', en: 'wake up' },
  ],
  exercises: [],
} as unknown as LessonDoc;

const homework2 = {
  id: 'H02',
  kind: 'homework',
  number: 2,
  items: [],
  exercises: [{ id: 'e01', type: 'translate', native: 'Pracuję w domu.' }],
} as unknown as LessonDoc;

const ownPage = {
  schemaVersion: 1,
  updatedAt: null,
  words: { w1: { native: 'okno', en: 'window', example: '', note: '', accept: [], at: 0 } },
} as unknown as WordPage;

const data = (): LearnerData => ({
  lessons: { L03: lesson3, H02: homework2 },
  progress: {},
  words: { '2026-02': ownPage },
  stats: {},
  removed: {},
});

const now = Date.parse('2026-03-02T12:00:00+01:00');
const seenAt = Date.parse('2026-03-02T09:00:00+01:00');
const SEEN_KEY = 'repentitor.reportsSeen.learner-1';

const report = (over: Partial<ReportRow> & { id: string }): ReportRow => ({
  key: 'L03:v01',
  status: 'open',
  createdAt: Date.parse('2026-03-01T10:00:00Z'),
  snapshot: null,
  ...over,
});

const answered = (at: string, rest: Partial<NonNullable<ReportRow['resolution']>> = {}): NonNullable<ReportRow['resolution']> => ({
  at: Date.parse(at),
  ...rest,
});

const fixtures = (): ReportRow[] => [
  report({
    id: 'r4',
    key: 'L03:v01',
    status: 'fixed',
    createdAt: Date.parse('2026-03-01T23:30:00Z'),
    resolution: answered('2026-03-03T23:30:00Z', { note: 'Dodałem tę odpowiedź.' }),
  }),
  report({ id: 'r3', key: 'own:w1', status: 'rejected', resolution: answered('2026-02-20T10:00:00Z', { code: 'rejected' }) }),
  report({
    id: 'r2',
    key: 'L03:gone',
    status: 'issued',
    snapshot: { full: 'He go to school.' },
    resolution: answered('2026-02-21T10:00:00Z', { code: 'issued' }),
  }),
  report({ id: 'r1', key: 'L09:c01', status: 'open' }),
];

let port: ReturnType<typeof fakeProfile>;

function open(
  rows: ReportRow[] | Promise<ReportRow[]>,
  profile: Partial<ProfileData> = {},
  learner = fakeLearner({ status: 'fresh', data: data() }),
): void {
  history.replaceState(null, '', '#/profile/reports');
  port = fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en', answeredReports: 3, ...profile } });
  vi.mocked(port.reports).mockReturnValue(Promise.resolve(rows));
  render(
    <LanguageProvider>
      <App learner={learner} auth={signedIn} profile={port} />
    </LanguageProvider>,
  );
}

const items = (): HTMLElement[] => within(screen.getByRole('main')).getAllByRole('listitem');

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  writeSeen(localStorage, 'learner-1', { count: 1, at: seenAt });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('the reports view', () => {
  test('shows Loading while the read is pending', () => {
    open(new Promise<ReportRow[]>(() => undefined));
    expect(screen.getByText('Loading…')).toBeDefined();
    expect(within(screen.getByRole('main')).queryByRole('list')).toBeNull();
  });

  test('the band holds Back to Profile and the title Reports', async () => {
    open([]);
    await screen.findByText('No reports yet.');
    const header = screen.getByRole('heading', { level: 1 }).closest('header') as HTMLElement;
    expect(within(header).getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/profile');
    expect(within(header).getByRole('heading', { level: 1, name: 'Reports' })).toBeDefined();
  });

  test('reads once with the uid and shows the lead', async () => {
    open(fixtures());
    await screen.findByText('The reports you sent, newest first, with their answers.');
    expect(port.reports).toHaveBeenCalledTimes(1);
    expect(port.reports).toHaveBeenCalledWith('learner-1');
  });

  test('the rows come in the order of the read with their live, snapshot or missing titles', async () => {
    open(fixtures());
    await screen.findByText('wake up');
    expect(items().map((row) => (row.firstElementChild as HTMLElement).textContent)).toEqual([
      'wake up',
      'window',
      'He go to school.',
      'A task that no longer exists',
    ]);
  });

  test('a live row names its place and a missing target has none', async () => {
    open(fixtures());
    await screen.findByText('wake up');
    const [live, own, , gone] = items() as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    expect(within(live).getByText('Lesson 3 · Vocabulary')).toBeDefined();
    expect(within(own).queryByText(/^(Lesson|Homework) \d/)).toBeNull();
    expect(within(gone).queryByText(/^(Lesson|Homework) \d/)).toBeNull();
  });

  test('a translate exercise shows its native text with the native language mark', async () => {
    open([report({ id: 'r1', key: 'H02:ex:e01' })]);
    const title = await screen.findByText('Pracuję w domu.');
    expect(title.getAttribute('lang')).toBe('pl');
    expect(title.getAttribute('dir')).toBe('auto');
    expect(within(items()[0] as HTMLElement).getByText('Homework 2 · Exercise')).toBeDefined();
  });

  test('a snapshot with only a native field shows it with the native language mark', async () => {
    open([report({ id: 'r1', key: 'H02:ex:gone', snapshot: { native: 'Idę do domu.' } })]);
    const title = await screen.findByText('Idę do domu.');
    expect(title.getAttribute('lang')).toBe('pl');
    expect(title.getAttribute('dir')).toBe('auto');
  });

  test.each([
    ['open', 'Open'],
    ['limited', 'Waiting'],
    ['needs-code', 'Needs an app fix'],
    ['fixed', 'Fixed'],
    ['rejected', 'Not changed'],
    ['issued', 'App fix planned'],
  ] as const)('the status %s renders the chip %s', async (status, label) => {
    open([report({ id: 'r1', status })]);
    expect(await screen.findByText(label)).toBeDefined();
  });

  test('only a fixed report carries the green chip', async () => {
    open([report({ id: 'r3', status: 'fixed' }), report({ id: 'r2', status: 'rejected' }), report({ id: 'r1', status: 'open' })]);
    const fixed = await screen.findByText('Fixed');
    expect(fixed.className).not.toBe(screen.getByText('Not changed').className);
    expect(screen.getByText('Open').className).toBe(screen.getByText('Not changed').className);
  });

  test.each([
    ['missing', 'This task no longer exists.'],
    ['failed', 'This report could not be handled automatically.'],
    ['issued', 'The app will get a fix for this.'],
    ['rejected', 'The task stays as it is.'],
    ['shipped', 'The fix for this is in the app now.'],
  ] as const)('the code %s renders its text', async (code, text) => {
    open([report({ id: 'r1', status: 'fixed', resolution: answered('2026-02-20T10:00:00Z', { code }) })]);
    expect(await screen.findByText(text)).toBeDefined();
  });

  test('a code renders in Polish with the Polish UI language', async () => {
    open([report({ id: 'r1', status: 'rejected', resolution: answered('2026-02-20T10:00:00Z', { code: 'rejected' }) })], { uiLanguage: 'pl' });
    expect(await screen.findByText('Zadanie zostaje bez zmian.')).toBeDefined();
    expect(screen.getByText('Bez zmian')).toBeDefined();
  });

  test('a shipped fix renders its chip and note in Polish', async () => {
    open([report({ id: 'r1', status: 'fixed', resolution: answered('2026-02-20T10:00:00Z', { code: 'shipped' }) })], { uiLanguage: 'pl' });
    expect(await screen.findByText('Poprawka jest już w aplikacji.')).toBeDefined();
    expect(screen.getByText('Poprawione')).toBeDefined();
  });

  test('the note carries the native language', async () => {
    open(fixtures());
    const note = await screen.findByText('Dodałem tę odpowiedź.');
    expect(note.getAttribute('lang')).toBe('pl');
    expect(note.getAttribute('dir')).toBe('auto');
  });

  test('the filing and answer dates render in Europe/Berlin', async () => {
    open(fixtures());
    await screen.findByText('wake up');
    const first = items()[0] as HTMLElement;
    expect(within(first).getByText('Sent Mar 2')).toBeDefined();
    expect(within(first).getByText('Answered Mar 4')).toBeDefined();
    const unanswered = items()[3] as HTMLElement;
    expect(within(unanswered).getByText(/^Sent /)).toBeDefined();
    expect(within(unanswered).queryByText(/^Answered /)).toBeNull();
  });

  test('only rows answered after the stored seen time carry New', async () => {
    open(fixtures());
    await screen.findByText('wake up');
    expect(items().map((row) => within(row).queryByText('New') !== null)).toEqual([true, false, false, false]);
  });

  test('with no stored seen state no row carries New', async () => {
    localStorage.clear();
    open(fixtures());
    await screen.findByText('wake up');
    expect(screen.queryByText('New')).toBeNull();
  });

  test('after the read the seen state holds the answer count and the time and the Profile dot is gone', async () => {
    open(fixtures());
    expect(screen.getByText('New report answers')).toBeDefined();
    await screen.findByText('wake up');
    await waitFor(() => expect(readSeen(localStorage, 'learner-1')).toEqual({ count: 3, at: now }));
    expect(screen.queryByText('New report answers')).toBeNull();
    expect(screen.getAllByText('New')).toHaveLength(1);
  });

  test('an empty list shows one line and still sets the seen state', async () => {
    open([]);
    expect(await screen.findByText('No reports yet.')).toBeDefined();
    await waitFor(() => expect(readSeen(localStorage, 'learner-1')).toEqual({ count: 3, at: now }));
  });

  test('a failed read shows one line, keeps the seen state and keeps the dot', async () => {
    history.replaceState(null, '', '#/profile/reports');
    port = fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en', answeredReports: 3 } });
    vi.mocked(port.reports).mockRejectedValue(new Error('offline'));
    render(
      <LanguageProvider>
        <App learner={fakeLearner({ status: 'fresh', data: data() })} auth={signedIn} profile={port} />
      </LanguageProvider>,
    );
    const line = await screen.findByText('Your reports could not load. Open them again when you are online.');
    expect(line.closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByText('No reports yet.')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null')).toEqual({ count: 1, at: seenAt });
    expect(screen.getByText('New report answers')).toBeDefined();
  });

  test('waits for the learner state before it shows rows and writes the seen state', async () => {
    const learner = liveLearner({ status: 'loading' });
    open(fixtures(), {}, learner.port);
    await act(async () => undefined);
    expect(screen.getByText('Loading…')).toBeDefined();
    await waitFor(() => expect(port.reports).toHaveBeenCalledTimes(1));
    expect(readSeen(localStorage, 'learner-1')).toEqual({ count: 1, at: seenAt });
    act(() => learner.emit({ status: 'fresh', data: data() }));
    await screen.findByText('wake up');
    await waitFor(() => expect(readSeen(localStorage, 'learner-1')).toEqual({ count: 3, at: now }));
  });
});
