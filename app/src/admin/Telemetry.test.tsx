import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { admin } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { hidden } from '../training/session.css.ts';
import * as chartStyles from '../views/progress/charts.css.ts';
import type { AdminPort, DayRow } from './port.ts';
import { fakeAdminPort, watchEmptyStatuses } from './test-port.tsx';

const DAYS = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 10, 14 + i)).toISOString().slice(0, 10));

const fixture: DayRow[] = [
  {
    day: '2026-12-11',
    active: 7,
    telemetry: {
      sessions: { quick: 2, lesson: 1 },
      answers: {
        vocab: { correct: 5, alt: 2 },
        cloze: { typo: 1 },
        fix: { wrong: 1 },
        gap: { hint: 2 },
        choice: { correct: 1 },
        translate: { initials: 3, skip: 1 },
      },
      hints: { l1: 4, l2: 1 },
      ask: 2,
      reports: 1,
    },
    funnel: { created: 20, onboarded: 10, answered: 5, finished: 2 },
  },
  {
    day: '2026-12-12',
    active: 3,
    telemetry: { sessions: { quick: 1 }, answers: { vocab: { correct: 3 } }, hints: { l1: 2 }, ask: 1 },
  },
  {
    day: '2026-12-13',
    active: 4,
    telemetry: { sessions: { hard: 1, quick: 1 }, answers: { vocab: { wrong: 1, skip: 1 } }, hints: { l1: 1, l2: 2 }, reports: 2 },
    funnel: { created: 40, onboarded: 30, answered: 20, finished: 10 },
  },
];

const portOf = (platformDays: AdminPort['platformDays']): AdminPort => fakeAdminPort({ platformDays });

async function open(port: AdminPort): Promise<void> {
  history.replaceState(null, '', '#/admin');
  render(
    <App learner={fakeLearner({ status: 'loading' })} auth={admin} profile={fakeProfile({ status: 'present', data: presentData })} admin={port} />,
  );
  await screen.findByRole('heading', { level: 1, name: 'Admin' });
  await userEvent.click(screen.getByRole('tab', { name: 'Telemetry' }));
}

async function openWith(rows: DayRow[]): Promise<AdminPort> {
  const port = portOf(vi.fn(async () => rows));
  await open(port);
  await screen.findByText('Finished sessions, 30 days', { selector: 'dt' });
  return port;
}

const section = (heading: string): HTMLElement => screen.getByRole('heading', { level: 2, name: heading }).closest('section') as HTMLElement;

const kpiText = (label: string): string[] =>
  [...(screen.getByText(label, { selector: 'dt' }).parentElement as HTMLElement).querySelectorAll('dt, dd')].map((node) => node.textContent ?? '');

const tips = (heading: string): string[] => [...section(heading).querySelectorAll(`ul.${hidden} li`)].map((row) => row.textContent ?? '');

const axis = (heading: string): string[] =>
  [...section(heading).querySelectorAll('svg text')].map((node) => node.textContent ?? '').filter((text) => text !== '');

const listRows = (heading: string) =>
  [...section(heading).querySelectorAll('ul > li')].map((row) => ({
    label: row.children[0]?.textContent,
    value: row.children[2]?.children[0]?.textContent,
    percent: row.children[2]?.children[1]?.textContent,
    width: ((row.children[1] as HTMLElement).firstElementChild as HTMLElement).style.width,
  }));

const typeRows = (): HTMLElement[] => [...(section('Answers by card type').querySelectorAll('ul')[1] as HTMLElement).children] as HTMLElement[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-14T09:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('it asks the port for the 30 UTC days up to yesterday', async () => {
  const port = await openWith(fixture);
  expect(port.platformDays).toHaveBeenCalledWith(DAYS);
  expect(DAYS[0]).toBe('2026-11-14');
  expect(DAYS[29]).toBe('2026-12-13');
});

test('the KPIs show the 30 day totals', async () => {
  await openWith(fixture);
  expect(kpiText('Finished sessions, 30 days')).toEqual(['Finished sessions, 30 days', '6']);
  expect(kpiText('Answers, 30 days')).toEqual(['Answers, 30 days', '21']);
  expect(kpiText('Level 1 hints, 30 days')).toEqual(['Level 1 hints, 30 days', '7']);
  expect(kpiText('Level 2 hints, 30 days')).toEqual(['Level 2 hints, 30 days', '3']);
  expect(kpiText('Ask Claude calls, 30 days')).toEqual(['Ask Claude calls, 30 days', '3']);
  expect(kpiText('Reports, 30 days')).toEqual(['Reports, 30 days', '3']);
});

test('each daily chart lists 30 tips with 0 for a missing day', async () => {
  await openWith(fixture);
  const sessions = tips('Finished sessions per day');
  expect(sessions).toHaveLength(30);
  expect(sessions[0]).toBe('Sat, Nov 14, 0 sessions');
  expect(sessions.slice(27)).toEqual(['Fri, Dec 11, 3 sessions', 'Sat, Dec 12, 1 session', 'Sun, Dec 13, 2 sessions']);
  const answers = tips('Answers per day');
  expect(answers).toHaveLength(30);
  expect(answers[0]).toBe('Sat, Nov 14, 0 answers');
  expect(answers.slice(27)).toEqual(['Fri, Dec 11, 16 answers', 'Sat, Dec 12, 3 answers', 'Sun, Dec 13, 2 answers']);
  const ask = tips('Ask Claude calls per day');
  expect(ask).toHaveLength(30);
  expect(ask.slice(27)).toEqual(['Fri, Dec 11, 2 calls', 'Sat, Dec 12, 1 call', 'Sun, Dec 13, 0 calls']);
  const reports = tips('Reports per day');
  expect(reports).toHaveLength(30);
  expect(reports.slice(27)).toEqual(['Fri, Dec 11, 1 report', 'Sat, Dec 12, 0 reports', 'Sun, Dec 13, 2 reports']);
});

test('the hints tip names both levels', async () => {
  await openWith(fixture);
  const hints = tips('Hints per day');
  expect(hints).toHaveLength(30);
  expect(hints[0]).toBe('Sat, Nov 14, 0 level 1, 0 level 2');
  expect(hints.slice(27)).toEqual(['Fri, Dec 11, 4 level 1, 1 level 2', 'Sat, Dec 12, 2 level 1, 0 level 2', 'Sun, Dec 13, 1 level 1, 2 level 2']);
});

test('a daily chart labels the first, middle and last day and emphasises none', async () => {
  await openWith(fixture);
  for (const heading of ['Finished sessions per day', 'Answers per day', 'Hints per day', 'Ask Claude calls per day', 'Reports per day']) {
    expect(axis(heading).slice(-3)).toEqual(['Nov 14', 'Nov 29', 'Dec 13']);
    expect(section(heading).querySelector(`.${chartStyles.labelStrong}`)).toBeNull();
    expect(section(heading).querySelector(`.${chartStyles.partial}`)).toBeNull();
    expect(section(heading).querySelectorAll('svg text:not(:empty)')).toHaveLength(axis(heading).length);
  }
  expect(axis('Finished sessions per day')).toEqual(['5', '10', 'Nov 14', 'Nov 29', 'Dec 13']);
  expect(axis('Answers per day')).toEqual(['10', '20', 'Nov 14', 'Nov 29', 'Dec 13']);
});

test('the daily charts say that days are UTC days', async () => {
  await openWith(fixture);
  expect(screen.getByText('Days are UTC days.')).toBeDefined();
});

test('the mode list follows the session modes and keeps the zero rows', async () => {
  await openWith(fixture);
  expect(listRows('Finished sessions by mode')).toEqual([
    { label: 'Quick training', value: '4', percent: undefined, width: '100%' },
    { label: 'Review', value: '0', percent: undefined, width: '0%' },
    { label: 'Random', value: '0', percent: undefined, width: '0%' },
    { label: 'Lesson', value: '1', percent: undefined, width: '25%' },
    { label: 'Redo wrong', value: '0', percent: undefined, width: '0%' },
    { label: 'Own words', value: '0', percent: undefined, width: '0%' },
    { label: 'Weakest', value: '0', percent: undefined, width: '0%' },
    { label: 'Tricky', value: '1', percent: undefined, width: '25%' },
  ]);
});

test('a mode list with every row 0 renders 8 rows with 0% fills', async () => {
  await openWith([{ day: '2026-12-13', active: 1, telemetry: {} }]);
  const rows = listRows('Finished sessions by mode');
  expect(rows).toHaveLength(8);
  expect(rows.map((row) => [row.value, row.width])).toEqual(Array.from({ length: 8 }, () => ['0', '0%']));
});

test('the outcome key names the 7 outcomes', async () => {
  await openWith(fixture);
  const key = section('Answers by card type').querySelectorAll('ul')[0] as HTMLElement;
  expect([...key.children].map((item) => item.textContent)).toEqual([
    'Correct',
    'Also correct',
    'Typo',
    'First letters',
    'After hints',
    'Wrong',
    'Skipped',
  ]);
});

test('each card type shows a stacked bar and a count line with all 7 counts', async () => {
  await openWith(fixture);
  const rows = typeRows();
  expect(rows.map((row) => row.children[0]?.textContent)).toEqual([
    'Vocabulary',
    'Missing word',
    'Fix the sentence',
    'Fill the gap',
    'Choose the form',
    'Translate the sentence',
  ]);
  const counts = (row: HTMLElement): string[] => [...(row.children[2] as HTMLElement).children].map((item) => item.textContent ?? '');
  expect(counts(rows[0] as HTMLElement)).toEqual([
    'Correct 8',
    'Also correct 2',
    'Typo 0',
    'First letters 0',
    'After hints 0',
    'Wrong 1',
    'Skipped 1',
  ]);
  expect(counts(rows[5] as HTMLElement)).toEqual([
    'Correct 0',
    'Also correct 0',
    'Typo 0',
    'First letters 3',
    'After hints 0',
    'Wrong 0',
    'Skipped 1',
  ]);
  const grows = (row: HTMLElement): string[] =>
    [...(row.children[1] as HTMLElement).children].map((segment) => (segment as HTMLElement).style.flexGrow);
  expect(grows(rows[0] as HTMLElement)).toEqual(['8', '2', '1', '1']);
  expect(grows(rows[1] as HTMLElement)).toEqual(['1']);
  expect(grows(rows[5] as HTMLElement)).toEqual(['3', '1']);
});

test('a card type with no answers shows an empty bar and zero counts', async () => {
  await openWith([{ day: '2026-12-13', active: 1, telemetry: { answers: { vocab: { correct: 2 } } } }]);
  const empty = typeRows()[1] as HTMLElement;
  expect((empty.children[1] as HTMLElement).children).toHaveLength(0);
  expect([...(empty.children[2] as HTMLElement).children].map((item) => item.textContent)).toEqual([
    'Correct 0',
    'Also correct 0',
    'Typo 0',
    'First letters 0',
    'After hints 0',
    'Wrong 0',
    'Skipped 0',
  ]);
  expect(document.querySelector('[style*="NaN"]')).toBeNull();
});

test('the funnel comes from the newest document with percents of Created', async () => {
  await openWith(fixture);
  expect(screen.getByText('Accounts created in the 30 days up to Dec 13.')).toBeDefined();
  expect(listRows('Sign-up funnel')).toEqual([
    { label: 'Created', value: '40', percent: '100%', width: '100%' },
    { label: 'Onboarded', value: '30', percent: '75%', width: '75%' },
    { label: 'First answers', value: '20', percent: '50%', width: '50%' },
    { label: 'First finished session', value: '10', percent: '25%', width: '25%' },
  ]);
});

test('a funnel with Created 0 shows no percent and 0% fills', async () => {
  await openWith([{ day: '2026-12-13', active: 1, telemetry: {}, funnel: { created: 0, onboarded: 0, answered: 0, finished: 0 } }]);
  const rows = listRows('Sign-up funnel');
  expect(rows).toHaveLength(4);
  expect(rows.map((row) => [row.value, row.percent, row.width])).toEqual(Array.from({ length: 4 }, () => ['0', undefined, '0%']));
  expect(document.querySelector('[style*="NaN"]')).toBeNull();
});

test('a newest row without a funnel shows no funnel section', async () => {
  await openWith(fixture.slice(0, 2));
  expect(screen.queryByRole('heading', { level: 2, name: 'Sign-up funnel' })).toBeNull();
});

test('the panel shows the loading state while the days load', async () => {
  await open(portOf(vi.fn(() => new Promise<DayRow[]>(() => undefined))));
  expect(await screen.findByText('Loading…')).toBeDefined();
});

test('a failed load shows the failure line', async () => {
  await open(portOf(vi.fn().mockRejectedValue(new Error('denied'))));
  expect(await screen.findByText('The telemetry could not be loaded. Open it again when you are online.')).toBeDefined();
  expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
});

test('no day documents show the empty line', async () => {
  await open(portOf(vi.fn(async () => [])));
  expect(await screen.findByText('No day sums yet.')).toBeDefined();
  expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
});

test('a failed read fills a mounted status region', async () => {
  let reject: (error: Error) => void = () => undefined;
  const pending = new Promise<DayRow[]>((_done, fail) => (reject = fail));
  await open(portOf(vi.fn(() => pending)));
  await screen.findByText('Loading…');
  const filled = watchEmptyStatuses();
  await act(async () => reject(new Error('denied')));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('The telemetry could not be loaded. Open it again when you are online.');
});

test('an empty read fills a mounted status region', async () => {
  let resolve: (rows: DayRow[]) => void = () => undefined;
  const pending = new Promise<DayRow[]>((done) => (resolve = done));
  await open(portOf(vi.fn(() => pending)));
  await screen.findByText('Loading…');
  const filled = watchEmptyStatuses();
  await act(async () => resolve([]));
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe('No day sums yet.');
});

test('offline starts no load and shows nothing in the panel', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const port = portOf(vi.fn(async () => fixture));
  await open(port);
  expect(screen.getByText('The admin panel needs a connection.')).toBeDefined();
  expect(port.platformDays).not.toHaveBeenCalled();
  expect(screen.queryByText('Loading…')).toBeNull();
  expect(screen.getByRole('tabpanel').textContent).toBe('');
});

test('the load starts when the connection returns', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const port = portOf(vi.fn(async () => fixture));
  await open(port);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(await screen.findByText('Finished sessions, 30 days', { selector: 'dt' })).toBeDefined();
  expect(port.platformDays).toHaveBeenCalledTimes(1);
});

test('the tab loads again each time it opens', async () => {
  const port = await openWith(fixture);
  await userEvent.click(screen.getByRole('tab', { name: 'Health' }));
  await userEvent.click(screen.getByRole('tab', { name: 'Telemetry' }));
  await within(screen.getByRole('tabpanel')).findByText('Finished sessions, 30 days', { selector: 'dt' });
  expect(port.platformDays).toHaveBeenCalledTimes(2);
});
