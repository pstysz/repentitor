import type { Account } from '@repentitor/core/store/account';
import type { Learner } from '@repentitor/core/store/learner';
import type { LegalVersions } from '@repentitor/core/store/platform-config';

export type Reminders = Account['reminders'];

export type Level = Learner['level'];

export type ProfileFields = { displayName: string; nativeLanguage: string; level: Level; interests: string[] };

export type LevelSuggestion = { level: Level; reason: string; at: number };

export type ProfileData = ProfileFields & {
  openReports: number;
  reportSeq: number;
  timezone: string;
  uiLanguage?: string;
  reminders: Reminders;
  levelSuggestion?: LevelSuggestion;
  consents?: string[];
};

export type ProfileState = { status: 'loading' } | { status: 'absent' } | { status: 'present'; data: ProfileData } | { status: 'error' };

export type ProfilePort = {
  watch(uid: string, listener: (state: ProfileState) => void): () => void;
  onboard(uid: string, account: Account, learner: Learner): Promise<void>;
  updateProfile(uid: string, fields: Partial<ProfileFields>): Promise<void>;
  setUiLanguage(uid: string, language: string | null, reminderLanguage?: string): Promise<void>;
  setReminders(uid: string, reminders: Reminders): Promise<void>;
  legalVersions(): Promise<LegalVersions | undefined>;
};
