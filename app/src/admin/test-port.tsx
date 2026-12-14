import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { AuthGate } from '../auth/auth.tsx';
import { ModelCallsProvider } from '../model/ModelCalls.tsx';
import { ToastProvider } from '../notices/toast.tsx';
import { ProfileGate } from '../profile/ProfileGate.tsx';
import { SessionProvider } from '../session.tsx';
import { admin } from '../test-auth.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { AdminDataProvider } from './AdminData.tsx';
import type { AdminPort, AdminReport } from './port.ts';

export const fakeAdminPort = (over: Partial<AdminPort> = {}): AdminPort => ({
  auditLog: vi.fn(async () => ({ entries: [], next: null })),
  registration: vi.fn(async () => ({ state: 'open' as const, refusal: undefined })),
  setRegistration: vi.fn(async () => undefined),
  serviceState: vi.fn(async () => ({ state: 'normal' as const, setBy: undefined })),
  setServiceState: vi.fn(async () => undefined),
  platformDays: vi.fn(async () => []),
  reportQueue: vi.fn(async () => []),
  accountReports: vi.fn(async () => []),
  issueText: vi.fn(async () => ({ title: 'Report on L03 v1: accept', body: '## Steps to reproduce\n1. Open item `v1` of lesson `L03`.\n' })),
  recordIssue: vi.fn(async () => undefined),
  rejectReport: vi.fn(async () => undefined),
  statistics: vi.fn(async () => ({ usage: undefined, closed: undefined, days: {} })),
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

export function mountAdmin(ui: ReactNode, port: AdminPort | undefined = fakeAdminPort()): void {
  render(
    <SessionProvider>
      <ToastProvider>
        <AuthGate auth={admin}>
          <ModelCallsProvider>
            <ProfileGate profile={fakeProfile({ status: 'present', data: presentData })}>
              <AdminDataProvider port={port}>{ui}</AdminDataProvider>
            </ProfileGate>
          </ModelCallsProvider>
        </AuthGate>
      </ToastProvider>
    </SessionProvider>,
  );
}
