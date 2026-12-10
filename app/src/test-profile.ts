import { vi } from 'vitest';
import { DEFAULT_REMINDERS } from './profile/fields.ts';
import type { ProfileData, ProfileFields, ProfilePort, ProfileState } from './profile/port.ts';
import type { Source } from './sync/source.ts';

export const presentProfile: ProfileFields = { displayName: 'Ada', nativeLanguage: 'pl', level: 'B1', interests: ['travel'] };
export const presentData: ProfileData = {
  ...presentProfile,
  openReports: 0,
  reportSeq: 0,
  answeredReports: 0,
  timezone: 'Europe/Berlin',
  reminders: DEFAULT_REMINDERS,
};

export function fakeProfile(state: ProfileState, sources: Source[] = []): ProfilePort {
  return {
    watch: vi.fn((_uid, listener) => {
      listener(state);
      return () => undefined;
    }),
    onboard: vi.fn(async () => undefined),
    updateProfile: vi.fn(async () => undefined),
    setUiLanguage: vi.fn(async () => undefined),
    setReminders: vi.fn(async () => undefined),
    legalVersions: vi.fn(async () => undefined),
    reports: vi.fn(async () => []),
    watchSources: vi.fn((_uid, listener) => {
      listener(sources);
      return () => undefined;
    }),
  };
}

export function liveProfile(state: ProfileState): { port: ProfilePort; emit: (next: ProfileState) => void } {
  const port = fakeProfile(state);
  return {
    port,
    emit: (next) => {
      for (const [, listener] of vi.mocked(port.watch).mock.calls) listener(next);
    },
  };
}
