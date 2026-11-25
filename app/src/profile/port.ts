import type { Account } from '@repentitor/core/store/account';
import type { Learner } from '@repentitor/core/store/learner';

export type Level = Learner['level'];

export type ProfileFields = { displayName: string; nativeLanguage: string; level: Level; interests: string[] };

export type ProfileData = ProfileFields & { timezone: string; uiLanguage?: string };

export type ProfileState = { status: 'loading' } | { status: 'absent' } | { status: 'present'; data: ProfileData } | { status: 'error' };

export type ProfilePort = {
  watch(uid: string, listener: (state: ProfileState) => void): () => void;
  onboard(uid: string, account: Account, learner: Learner): Promise<void>;
  updateProfile(uid: string, fields: Partial<ProfileFields>): Promise<void>;
  setUiLanguage(uid: string, language: string | null): Promise<void>;
};
