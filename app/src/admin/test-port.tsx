import type { AccountRow } from '@repentitor/core/platform/admin-actions';
import { type Limits, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { AuthGate } from '../auth/auth.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { ModelCallsProvider } from '../model/ModelCalls.tsx';
import { ToastProvider } from '../notices/toast.tsx';
import { ProfileGate } from '../profile/ProfileGate.tsx';
import { SessionProvider } from '../session.tsx';
import { admin } from '../test-auth.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { AdminDataProvider } from './AdminData.tsx';
import type { AdminPort, AdminReport, HealthInput, ModelControls } from './port.ts';

const fakeLimits: Limits = {
  dailyRequests: 200,
  monthCost: 4,
  burstPerMinute: 10,
  weekOneCost: 1,
  weekOneDays: 7,
  learnerShare: 0.5,
  callTimeoutMs: 60_000,
};

export const fakeModelControls = (over: Partial<ModelControls> = {}): ModelControls => ({
  features: 'on',
  models: ['model-a', 'model-b'],
  taskClasses: Object.fromEntries(
    TASK_CLASSES.map((name) => [name, { model: 'model-a', effort: name === 'report' ? 'low' : 'medium', maxTokens: 1000 }]),
  ) as ModelControls['taskClasses'],
  ...over,
});

export const fakeHealthInput = (over: Partial<HealthInput> = {}): HealthInput => ({
  project: 'demo-project',
  serviceState: 'normal',
  modelFeatures: 'on',
  registration: 'open',
  dailySumAt: undefined,
  budget: undefined,
  waiting: 0,
  oldestDeferredAt: undefined,
  hours: {},
  usageHours: {},
  failedSyncs: [],
  ...over,
});

export const fakeAdminPort = (over: Partial<AdminPort> = {}): AdminPort => ({
  auditLog: vi.fn(async () => ({ entries: [], next: null })),
  registration: vi.fn(async () => ({ state: 'open' as const, refusal: undefined })),
  setRegistration: vi.fn(async () => undefined),
  serviceState: vi.fn(async () => ({ state: 'normal' as const, setBy: undefined })),
  setServiceState: vi.fn(async () => undefined),
  models: vi.fn(async () => fakeModelControls()),
  setModelFeatures: vi.fn(async () => undefined),
  setTaskModel: vi.fn(async () => undefined),
  platformDays: vi.fn(async () => []),
  reportQueue: vi.fn(async () => ({ entries: [], next: null })),
  accountReports: vi.fn(async () => []),
  issueText: vi.fn(async () => ({ title: 'Report on L03 v1: accept', body: '## Steps to reproduce\n1. Open item `v1` of lesson `L03`.\n' })),
  recordIssue: vi.fn(async () => undefined),
  rejectReport: vi.fn(async () => undefined),
  statistics: vi.fn(async () => ({ usage: undefined, closed: undefined, days: {} })),
  listAccounts: vi.fn(async () => []),
  accountSources: vi.fn(async () => []),
  blockAccount: vi.fn(async () => undefined),
  unblockAccount: vi.fn(async () => undefined),
  unlinkSource: vi.fn(async () => undefined),
  deleteAccount: vi.fn(async () => undefined),
  limits: vi.fn(async () => fakeLimits),
  setLimitOverride: vi.fn(async () => undefined),
  regenerateLessons: vi.fn(async () => ({ below: 0, marked: 0, reservation: 0 })),
  health: vi.fn(async () => fakeHealthInput()),
  retrySync: vi.fn(async () => undefined),
  ...over,
});

export const accountRow = (over: Partial<AccountRow> = {}): AccountRow => ({
  uid: 'learner-1',
  email: 'ann@example.com',
  createdAt: Date.parse('2026-11-02T09:00:00Z'),
  lastSignInAt: Date.parse('2026-12-12T18:30:00Z'),
  blocked: false,
  monthCost: 1.23456,
  dayRequests: 7,
  sourceIds: [],
  ...over,
});

export const adminReport = (over: Partial<AdminReport> = {}): AdminReport => ({
  uid: 'learner-1',
  id: '3',
  key: 'L03:v1',
  reason: 'accept',
  status: 'needs-code',
  createdAt: Date.parse('2026-12-08T10:00:00Z'),
  comment: 'The second answer is fine too.',
  userAnswer: 'get up',
  verdict: 'wrong',
  diagnosis: 'The checker ignores the second answer.',
  ...over,
});

export function watchEmptyStatuses(): () => HTMLElement[] {
  const regions = screen.queryAllByRole('status').filter((region) => region.textContent === '');
  return () => regions.filter((region) => region.isConnected && region.textContent !== '');
}

export function mountAdmin(ui: ReactNode, port: AdminPort | undefined = fakeAdminPort(), uiLanguage?: string): void {
  render(
    <LanguageProvider>
      <SessionProvider>
        <ToastProvider>
          <AuthGate auth={admin}>
            <ModelCallsProvider>
              <ProfileGate
                profile={fakeProfile({ status: 'present', data: uiLanguage === undefined ? presentData : { ...presentData, uiLanguage } })}
              >
                <AdminDataProvider port={port}>{ui}</AdminDataProvider>
              </ProfileGate>
            </ModelCallsProvider>
          </AuthGate>
        </ToastProvider>
      </SessionProvider>
    </LanguageProvider>,
  );
}
