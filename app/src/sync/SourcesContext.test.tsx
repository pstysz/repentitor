import { act, render, screen } from '@testing-library/react';
import { Timestamp } from 'firebase/firestore';
import { expect, test, vi } from 'vitest';
import { AuthGate } from '../auth/auth.tsx';
import { LearnerDataProvider } from '../learner/LearnerData.tsx';
import { ProfileGate } from '../profile/ProfileGate.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { SourcesProvider, useSources } from './SourcesContext.tsx';
import { type Source, sourceOf } from './source.ts';

const run = (id: string, minute: number): Source =>
  sourceOf(id, { docId: `doc-${id}`, sync: { lastRunAt: Timestamp.fromMillis(Date.UTC(2026, 11, 9, 17, minute)) } });

function Probe(): string {
  const sources = useSources();
  return sources === null ? 'none' : sources.map((each) => each.id).join(',') || 'empty';
}

function setup() {
  const profile = fakeProfile({ status: 'present', data: presentData });
  const stop = vi.fn();
  let push: (sources: Source[]) => void = () => undefined;
  vi.mocked(profile.watchSources).mockImplementation((_uid, listener) => {
    push = listener;
    return stop;
  });
  const learner = fakeLearner({ status: 'loading' });
  const view = render(
    <AuthGate auth={signedIn}>
      <ProfileGate profile={profile}>
        <LearnerDataProvider port={learner}>
          <SourcesProvider>
            <Probe />
          </SourcesProvider>
        </LearnerDataProvider>
      </ProfileGate>
    </AuthGate>,
  );
  return { profile, learner, stop, view, push: (sources: Source[]) => act(() => push(sources)) };
}

test('listens to the sources of the learner and gives null before the first snapshot', () => {
  const { profile } = setup();
  expect(profile.watchSources).toHaveBeenCalledWith('learner-1', expect.any(Function));
  expect(screen.getByText('none')).toBeTruthy();
});

test('gives the list of each snapshot', () => {
  const { push } = setup();
  push([run('a', 1), run('b', 2)]);
  expect(screen.getByText('a,b')).toBeTruthy();
  push([]);
  expect(screen.getByText('empty')).toBeTruthy();
});

test('the first snapshot reads no lessons', () => {
  const { push, learner } = setup();
  push([run('a', 1)]);
  expect(learner.refreshLessons).not.toHaveBeenCalled();
});

test('a newer lastRunAt reads the lessons once', () => {
  const { push, learner } = setup();
  push([run('a', 1)]);
  push([run('a', 2)]);
  expect(learner.refreshLessons).toHaveBeenCalledTimes(1);
});

test('a new source with a lastRunAt reads the lessons once', () => {
  const { push, learner } = setup();
  push([run('a', 1)]);
  push([run('a', 1), run('b', 2)]);
  expect(learner.refreshLessons).toHaveBeenCalledTimes(1);
});

test('an unchanged lastRunAt reads no lessons', () => {
  const { push, learner } = setup();
  push([run('a', 1)]);
  push([run('a', 1)]);
  push([sourceOf('a', { docId: 'doc-a', sync: { lastRunAt: Timestamp.fromMillis(Date.UTC(2026, 11, 9, 17, 1)), failedRuns: 1 } })]);
  expect(learner.refreshLessons).not.toHaveBeenCalled();
});

test('a new source without a lastRunAt reads no lessons', () => {
  const { push, learner } = setup();
  push([run('a', 1)]);
  push([run('a', 1), sourceOf('b', { docId: 'doc-b' })]);
  expect(learner.refreshLessons).not.toHaveBeenCalled();
});

test('two sources that moved in one snapshot read the lessons once', () => {
  const { push, learner } = setup();
  push([run('a', 1), run('b', 1)]);
  push([run('a', 2), run('b', 3)]);
  expect(learner.refreshLessons).toHaveBeenCalledTimes(1);
});

test('a cache snapshot and a newer server snapshot read the lessons once', () => {
  const { push, learner } = setup();
  push([run('a', 1)]);
  push([run('a', 1)]);
  push([run('a', 2)]);
  push([run('a', 2)]);
  expect(learner.refreshLessons).toHaveBeenCalledTimes(1);
});

test('an older lastRunAt after a newer one does not read again', () => {
  const { push, learner } = setup();
  push([run('a', 1)]);
  push([run('a', 3)]);
  push([run('a', 2)]);
  push([run('a', 3)]);
  expect(learner.refreshLessons).toHaveBeenCalledTimes(1);
});

test('unmount stops the listener', () => {
  const { view, stop } = setup();
  expect(stop).not.toHaveBeenCalled();
  view.unmount();
  expect(stop).toHaveBeenCalledTimes(1);
});

test('useSources throws outside the provider', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(() => render(<Probe />)).toThrow('useSources outside SourcesProvider');
  vi.restoreAllMocks();
});
