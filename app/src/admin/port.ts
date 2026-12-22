import type {
  AccountRow,
  RecordIssueInput,
  RegenerateLessonsInput,
  RegenerateLessonsResult,
  RejectReportInput,
  RetrySyncInput,
  SetLimitOverrideInput,
  SetTaskModelInput,
  UnlinkSourceInput,
} from '@repentitor/core/platform/admin-actions';
import type { StatisticsInput, StatisticsWindow } from '@repentitor/core/platform/stats';
import type { AuditEntry } from '@repentitor/core/store/audit-log';
import type { Limits, ModelFeatures, ModelSettings } from '@repentitor/core/store/platform-config';
import type { PlatformDay } from '@repentitor/core/store/platform-day';
import type { HealthHour } from '@repentitor/core/store/platform-health';
import type { RegistrationRefusal } from '@repentitor/core/store/registration';
import type { Report } from '@repentitor/core/store/report';
import type { PlatformUsage } from '@repentitor/core/store/usage';
import type { ServiceState } from '../service/ServiceState.tsx';
import type { Source } from '../sync/source.ts';

declare const cursorBrand: unique symbol;

export type Cursor = { readonly [cursorBrand]: true };

export type AuditRow = Omit<AuditEntry, 'at'> & { id: string; at: number };

export type Page<T> = { entries: T[]; next: Cursor | null };

export type AuditPage = Page<AuditRow>;

export type RegistrationStatus = { state: 'open' | 'closed'; refusal: RegistrationRefusal | undefined };

export type ServiceStateStatus = { state: ServiceState; setBy: { actor: AuditEntry['actor']; at: number } | undefined };

export type ModelControls = { features: ModelFeatures; models: string[]; taskClasses: ModelSettings['taskClasses'] };

export type DayRow = PlatformDay & { day: string };

export type AdminReport = {
  uid: string;
  id: string;
  key: string;
  reason: string;
  status: Report['status'];
  createdAt: number;
  comment: string;
  userAnswer: string | null;
  verdict: Report['verdict'];
  diagnosis?: string;
  nativeLanguage?: string;
  resolution?: { at: number; code?: NonNullable<Report['resolution']>['code']; issue?: number; note?: string };
};

export type FailedSync = {
  uid: string;
  sourceId: string;
  cause: string | undefined;
  failedRuns: number;
  paused: boolean;
  at: number | undefined;
  held: number;
};

export type HealthInput = {
  project: string;
  serviceState: ServiceState;
  modelFeatures: ModelFeatures;
  registration: RegistrationStatus['state'];
  dailySumAt: number | undefined;
  budget: { ratio: number; at: number } | undefined;
  waiting: number;
  oldestDeferredAt: number | undefined;
  hours: Record<string, HealthHour>;
  usageHours: NonNullable<PlatformUsage['current']['hours']>;
  failedSyncs: FailedSync[];
};

export type AdminPort = {
  auditLog: (after?: Cursor) => Promise<AuditPage>;
  registration: () => Promise<RegistrationStatus>;
  setRegistration: (state: RegistrationStatus['state']) => Promise<void>;
  serviceState: () => Promise<ServiceStateStatus>;
  setServiceState: (state: ServiceState) => Promise<void>;
  models: () => Promise<ModelControls>;
  setModelFeatures: (state: ModelFeatures) => Promise<void>;
  setTaskModel: (input: SetTaskModelInput) => Promise<void>;
  platformDays: (days: readonly string[]) => Promise<DayRow[]>;
  reportQueue: (after?: Cursor) => Promise<Page<AdminReport>>;
  accountReports: (uid: string) => Promise<AdminReport[]>;
  issueText: (report: AdminReport) => Promise<{ title: string; body: string }>;
  recordIssue: (input: RecordIssueInput) => Promise<void>;
  rejectReport: (input: RejectReportInput) => Promise<void>;
  statistics: (window: StatisticsWindow) => Promise<Omit<StatisticsInput, 'window'>>;
  listAccounts: () => Promise<AccountRow[]>;
  accountSources: (uid: string, ids: readonly string[]) => Promise<Source[]>;
  blockAccount: (uid: string) => Promise<void>;
  unblockAccount: (uid: string) => Promise<void>;
  unlinkSource: (input: UnlinkSourceInput) => Promise<void>;
  deleteAccount: (uid: string) => Promise<void>;
  limits: () => Promise<Limits | undefined>;
  setLimitOverride: (input: SetLimitOverrideInput) => Promise<void>;
  regenerateLessons: (input: RegenerateLessonsInput) => Promise<RegenerateLessonsResult>;
  health: (at: number) => Promise<HealthInput>;
  retrySync: (input: RetrySyncInput) => Promise<void>;
};
