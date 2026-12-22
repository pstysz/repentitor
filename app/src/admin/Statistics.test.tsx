import type { StatisticsInput } from '@repentitor/core/platform/stats';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { admin } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import type { AdminPort } from './port.ts';
import { fakeAdminPort } from './test-port.tsx';

type Fixture = Omit<StatisticsInput, 'window'>;

const NOW = Date.UTC(2026, 11, 14, 10);
const MARCH = Date.UTC(2027, 2, 1, 10);
const EMPTY: Fixture = { usage: undefined, closed: undefined, days: {} };

const FIGURES: Fixture = {
  usage: {
    current: {
      month: '2026-12',
      cost: 1.5,
      adminCost: 0.25,
      hours: {
        '2026-12-13T12': { cost: 0.75, adminCost: 0.1, requests: 7, failed: {} },
        '2026-12-14T08': { cost: 0.2, adminCost: 0, requests: 3, failed: {} },
      },
      signUps: { '2026-12-13': 4 },
      reservations: {},
    },
  },
  closed: {
    cost: 6.2,
    adminCost: 0.05,
    hours: { '2026-11-20T12': { cost: 0.3, adminCost: 0, requests: 5, failed: {} } },
    signUps: { '2026-11-20': 2 },
  },
  days: {
    '2026-11-29': { active: 6, weekActive: 14, modelLearners: 20 },
    '2026-12-12': { active: 9, weekActive: 20 },
    '2026-12-13': { active: 12, weekActive: 25, modelLearners: 10 },
  },
};

const portOf = (statistics: AdminPort['statistics']): AdminPort => fakeAdminPort({ statistics });

async function open(port: AdminPort | undefined): Promise<void> {
  history.replaceState(null, '', '#/admin');
  render(
    <App learner={fakeLearner({ status: 'loading' })} auth={admin} profile={fakeProfile({ status: 'present', data: presentData })} admin={port} />,
  );
  await userEvent.click(await screen.findByRole('tab', { name: 'Statistics' }));
}

const sectionOf = async (title: string): Promise<HTMLElement> => {
  const section = (await screen.findByRole('heading', { name: title })).closest('section');
  if (section === null) throw new Error(`no section for ${title}`);
  return section;
};

const tipsOf = async (title: string): Promise<string[]> =>
  within(await sectionOf(title))
    .getAllByRole('listitem')
    .map((item) => item.textContent ?? '');

const kpiOf = async (label: string): Promise<string> =>
  (await screen.findAllByText(label)).find((node) => node.tagName === 'DT')?.parentElement?.textContent ?? '';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('the KPIs show the newest day with its date and the month figures with 4 decimals', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  expect(await kpiOf('Active learners')).toBe('Active learners12on Dec 13');
  expect(await kpiOf('Active learners, 7 days')).toBe('Active learners, 7 days25on Dec 13');
  expect(await kpiOf('Month cost, USD')).toBe('Month cost, USD1.7500');
  expect(await kpiOf('Cost per learner, USD')).toBe('Cost per learner, USD0.1500');
});

test('the tab reads the 30 days that end today', async () => {
  const statistics = vi.fn(async () => FIGURES);
  await open(portOf(statistics));
  await screen.findByRole('heading', { name: 'Months' });
  expect(statistics).toHaveBeenCalledTimes(1);
  const [window] = statistics.mock.calls[0] as unknown as [{ days: string[]; month: string; previousMonth: string }];
  expect(window.days).toHaveLength(30);
  expect(window.days[0]).toBe('2026-11-15');
  expect(window.days[29]).toBe('2026-12-14');
  expect([window.month, window.previousMonth]).toEqual(['2026-12', '2026-11']);
});

test.each(['Active learners per day', 'New accounts per day', 'Model requests per day', 'Cost per day, USD'])(
  'the %s chart has 30 bars',
  async (title) => {
    await open(portOf(vi.fn(async () => FIGURES)));
    expect(await tipsOf(title)).toHaveLength(30);
  },
);

test('the active chart shows "—" for the running day and a day without a document', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  const tips = await tipsOf('Active learners per day');
  expect(tips).toContain('Sun, Dec 13, 12');
  expect(tips).toContain('Sat, Dec 12, 9');
  expect(tips).toContain('Mon, Dec 14, —');
  expect(tips).toContain('Fri, Nov 20, —');
});

test('the other charts show the sums of the day', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  const signUps = await tipsOf('New accounts per day');
  expect(signUps).toContain('Sun, Dec 13, 4');
  expect(signUps).toContain('Fri, Nov 20, 2');
  expect(signUps).toContain('Sat, Dec 12, 0');
  const requests = await tipsOf('Model requests per day');
  expect(requests).toContain('Sun, Dec 13, 7');
  expect(requests).toContain('Mon, Dec 14, 3');
  expect(requests).toContain('Fri, Nov 20, 5');
  const cost = await tipsOf('Cost per day, USD');
  expect(cost).toContain('Sun, Dec 13, 0.8500');
  expect(cost).toContain('Mon, Dec 14, 0.2000');
  expect(cost).toContain('Fri, Nov 20, 0.3000');
  expect(cost).toContain('Sat, Dec 12, 0.0000');
});

test('each chart labels the start, the middle and the end', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  const section = await sectionOf('Active learners per day');
  const labels = [...section.querySelectorAll('svg text')].map((text) => text.textContent);
  expect(labels).toContain('Nov 15');
  expect(labels).toContain('Nov 30');
  expect(labels).toContain('Dec 14');
});

test('the months show the cost and the cost per learner of this and the previous month', async () => {
  await open(portOf(vi.fn(async () => FIGURES)));
  await sectionOf('Months');
  const current = (await screen.findByText('December 2026')).closest('li');
  const previous = (await screen.findByText('November 2026')).closest('li');
  expect(current && within(current).getByText('1.7500')).toBeDefined();
  expect(current && within(current).getByText('0.1500')).toBeDefined();
  expect(previous && within(previous).getByText('6.2500')).toBeDefined();
  expect(previous && within(previous).getByText('0.3100')).toBeDefined();
});

test('a month without a learner count shows "—" for the cost per learner', async () => {
  await open(portOf(vi.fn(async () => ({ ...FIGURES, days: { '2026-12-12': { active: 9 } } }))));
  const previous = (await screen.findByText('November 2026')).closest('li');
  expect(previous && within(previous).getByText('—')).toBeDefined();
  expect(await kpiOf('Cost per learner, USD')).toBe('Cost per learner, USD—');
});

test('days before the previous month and a missing day document show "—"', async () => {
  vi.setSystemTime(MARCH);
  await open(portOf(vi.fn(async () => EMPTY)));
  for (const title of ['New accounts per day', 'Model requests per day', 'Cost per day, USD']) {
    const tips = await tipsOf(title);
    expect(tips).toContain('Sun, Jan 31, —');
    expect(tips.at(-1)).toMatch(/^Mon, Mar 1, 0/);
  }
  expect(await kpiOf('Active learners')).toBe('Active learners—');
  expect(await kpiOf('Active learners, 7 days')).toBe('Active learners, 7 days—');
  expect(await kpiOf('Month cost, USD')).toBe('Month cost, USD0.0000');
});

test('a failed read shows the failure line', async () => {
  await open(portOf(vi.fn(async () => Promise.reject(new Error('denied')))));
  expect(await screen.findByText('The statistics could not be loaded. Open the tab again when you are online.')).toBeDefined();
  expect(screen.queryByRole('heading', { name: 'Months' })).toBeNull();
});

test('a failed read fills a status region that was mounted before it', async () => {
  let fail: (error: Error) => void = () => undefined;
  const pending = new Promise<never>((_, reject) => {
    fail = reject;
  });
  await open(portOf(vi.fn(() => pending)));
  const region = within(await screen.findByRole('tabpanel'))
    .getAllByRole('status')
    .find((node) => node.textContent === '');
  expect(region).toBeDefined();
  await act(async () => fail(new Error('denied')));
  expect(region?.textContent).toBe('The statistics could not be loaded. Open the tab again when you are online.');
});

test('without a port the tab shows the failure', async () => {
  await open(undefined);
  expect(await screen.findByText('The statistics could not be loaded. Open the tab again when you are online.')).toBeDefined();
});

test('offline starts no read', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const statistics = vi.fn(async () => FIGURES);
  await open(portOf(statistics));
  expect(statistics).not.toHaveBeenCalled();
  expect(screen.queryByText('The statistics could not be loaded. Open the tab again when you are online.')).toBeNull();
});
