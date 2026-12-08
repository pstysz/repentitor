import type { EntryState } from '@repentitor/core/srs/state';
import { DAY } from '@repentitor/core/srs/time';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { AuthGate } from '../auth/auth.tsx';
import { createTranslate } from '../i18n/translate.ts';
import { LearnerDataProvider } from '../learner/LearnerData.tsx';
import { ProfileGate } from '../profile/ProfileGate.tsx';
import type { ProfilePort } from '../profile/port.ts';
import { writeSeen } from '../reports/seen.ts';
import { AppRoutes } from '../routes.tsx';
import { SessionProvider, useSession } from '../session.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, liveProfile, presentData } from '../test-profile.ts';
import { tabs } from './Nav.tsx';

function openAt(hash: string): void {
  history.replaceState(null, '', hash);
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
}

const t = createTranslate('en');

function expectOnlyActive(label: string): void {
  for (const tab of tabs) {
    const name = t(tab.label);
    const current = screen.getByRole('link', { name }).getAttribute('aria-current');
    expect(current, name).toBe(name === label ? 'page' : null);
  }
}

test('the active tab carries aria-current page', () => {
  openAt('#/review');
  expectOnlyActive('Review');
});

test('a lesson marks Library active', () => {
  openAt('#/lesson/3');
  expectOnlyActive('Library');
});

test('the tabs are Training, Review, Library, Progress and Profile', () => {
  expect(tabs.map((tab) => t(tab.label))).toEqual(['Training', 'Review', 'Library', 'Progress', 'Profile']);
  expect(tabs.map((tab) => tab.path)).toEqual(['/training', '/review', '/library', '/progress', '/profile']);
});

test('Progress marks the Progress tab active', () => {
  openAt('#/progress');
  expectOnlyActive('Progress');
});

test.each(['#/library/words', '#/library/tricky'])('%s marks Library active', (hash) => {
  openAt(hash);
  expectOnlyActive('Library');
});

const vocab = (n: number): LessonDoc['items'][number] => ({
  id: `v${n}`,
  kind: 'vocab',
  native: `Native ${n}`,
  en: `word ${n}`,
  accept: [`word ${n}`],
  alt: [],
  context: `I use word ${n}.`,
  note: '',
  tags: [],
  source: 'tutor',
});

const dueState = (dueAt: number): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability: 1,
  stabilityFast: 1,
  difficulty: 5,
  scheduledDays: 1,
  learningStep: 0,
  reps: 4,
  lapses: 0,
  lastReviewAt: dueAt - DAY,
  dueAt,
  v: 1,
  recent: [],
  hard: null,
});

const lesson: LessonDoc = {
  schemaVersion: 1,
  id: 'L03',
  kind: 'lesson',
  number: 3,
  title: 'Lesson 3',
  topic: 'Future plans',
  date: '2026-01-12',
  dateApprox: false,
  order: 3,
  items: [vocab(1), vocab(2), vocab(3)],
  grammar: [],
  exercises: [],
  updatedAt: 1,
};

function openWithData(hash: string, dueAts: Record<string, number>): void {
  history.replaceState(null, '', hash);
  const items = Object.fromEntries(Object.entries(dueAts).map(([id, dueAt]) => [id, dueState(dueAt)]));
  const data = {
    lessons: { L03: lesson },
    progress: { L03: { schemaVersion: 1 as const, updatedAt: null, items, exercises: {} } },
    words: {},
    removed: {},
    stats: {},
  };
  render(<App learner={fakeLearner({ status: 'fresh', data })} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
}

test('shows the due count on the Review tab', () => {
  const past = Date.now() - 1000;
  openWithData('#/training', { v1: past, v2: past, v3: Date.now() + DAY });
  expect(screen.getByRole('link', { name: /^due:\s*2\s*Review$/ })).toBeDefined();
});

test('hides the badge on Review and at zero', () => {
  const past = Date.now() - 1000;
  openWithData('#/review', { v1: past, v2: past, v3: past });
  expect(screen.getByRole('link', { name: 'Review' })).toBeDefined();
  cleanup();
  openWithData('#/training', { v1: Date.now() + DAY, v2: Date.now() + DAY, v3: Date.now() + DAY });
  expect(screen.getByRole('link', { name: 'Review' })).toBeDefined();
});

test('shows no badge while learner data is loading', () => {
  openAt('#/training');
  expect(screen.getByRole('link', { name: 'Review' })).toBeDefined();
  expect(screen.queryByRole('link', { name: /due:/ })).toBeNull();
});

let session: ReturnType<typeof useSession> | undefined;

function Probe(): null {
  session = useSession();
  return null;
}

function openInSession(hash: string): void {
  history.replaceState(null, '', hash);
  render(
    <SessionProvider>
      <Probe />
      <AuthGate auth={signedIn}>
        <ProfileGate profile={fakeProfile({ status: 'present', data: presentData })}>
          <LearnerDataProvider port={fakeLearner({ status: 'loading' })}>
            <AppRoutes />
          </LearnerDataProvider>
        </ProfileGate>
      </AuthGate>
    </SessionProvider>,
  );
}

test('navigation hides during a session', () => {
  openInSession('#/training');
  expect(screen.getByRole('navigation')).toBeDefined();
  act(() => session?.setActive(true));
  expect(screen.queryByRole('navigation')).toBeNull();
});

test('a route change ends the session and shows navigation again', () => {
  openInSession('#/lesson/3');
  act(() => session?.setActive(true));
  expect(screen.queryByRole('navigation')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: 'Back' }));
  expect(screen.getByRole('heading', { name: 'Library' })).toBeDefined();
  expect(screen.getByRole('navigation', { name: 'Main' })).toBeDefined();
  expect(session?.active).toBe(false);
});

const SEEN_KEY = 'repentitor.reportsSeen.learner-1';
const seenAt = Date.parse('2026-03-02T09:00:00+01:00');
const dotLabel = 'New report answers';

function openWith(profile: ProfilePort, hash = '#/training'): void {
  history.replaceState(null, '', hash);
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={profile} />);
}

function openWithAnswers(answeredReports: number, seen: { count: number; at: number } | null, hash?: string): void {
  if (seen !== null) writeSeen(localStorage, 'learner-1', seen);
  openWith(fakeProfile({ status: 'present', data: { ...presentData, answeredReports } }), hash);
}

describe('the Profile dot', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-03-02T12:00:00+01:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  test('shows with its hidden label while answers are new', () => {
    openWithAnswers(3, { count: 1, at: seenAt });
    expect(screen.getByRole('link', { name: new RegExp(`${dotLabel}\\s*Profile$`) })).toBeDefined();
  });

  test('is absent when every answer is seen', () => {
    openWithAnswers(3, { count: 3, at: seenAt });
    expect(screen.getByRole('link', { name: 'Profile' })).toBeDefined();
    expect(screen.queryByText(dotLabel)).toBeNull();
  });

  test('is absent without a stored state, which is then seeded with the count and the time', () => {
    openWithAnswers(3, null);
    expect(screen.queryByText(dotLabel)).toBeNull();
    expect(JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null')).toEqual({ count: 3, at: Date.now() });
  });

  test('shows on the Profile tab itself', () => {
    openWithAnswers(1, { count: 0, at: seenAt }, '#/profile');
    expect(screen.getByText(dotLabel)).toBeDefined();
  });

  test('goes once the seen count reaches the answers', () => {
    openWithAnswers(3, { count: 1, at: seenAt });
    expect(screen.getByText(dotLabel)).toBeDefined();
    act(() => writeSeen(localStorage, 'learner-1', { count: 3, at: Date.now() }));
    expect(screen.queryByText(dotLabel)).toBeNull();
  });

  test('appears when a live profile raises the answers', () => {
    const { port, emit } = liveProfile({ status: 'present', data: { ...presentData, answeredReports: 2 } });
    writeSeen(localStorage, 'learner-1', { count: 2, at: seenAt });
    openWith(port);
    expect(screen.queryByText(dotLabel)).toBeNull();
    act(() => emit({ status: 'present', data: { ...presentData, answeredReports: 3 } }));
    expect(screen.getByText(dotLabel)).toBeDefined();
  });
});
