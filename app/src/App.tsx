import type { JSX } from 'react';
import './theme/global.css.ts';
import { AdminDataProvider } from './admin/AdminData.tsx';
import type { AdminPort } from './admin/port.ts';
import { AuthGate, type AuthPort } from './auth/auth.tsx';
import { ConsentDialog } from './consent/ConsentDialog.tsx';
import { LearnerDataProvider } from './learner/LearnerData.tsx';
import type { LearnerPort } from './learner/port.ts';
import { ModelCallsProvider, type ModelPort } from './model/ModelCalls.tsx';
import { FlashProvider } from './notices/flash.tsx';
import { ToastProvider } from './notices/toast.tsx';
import type { PerfOptIn } from './perf/opt-in.ts';
import { PerfProvider } from './perf/PerfContext.tsx';
import { AccountDeletionProvider } from './profile/AccountDeletion.tsx';
import { ProfileGate } from './profile/ProfileGate.tsx';
import type { ProfilePort } from './profile/port.ts';
import { PushProvider, PushStart } from './push/PushContext.tsx';
import type { Push } from './push/register.ts';
import { ReloadNotice, type ReloadNoticeProps } from './pwa/ReloadNotice.tsx';
import { AppRoutes } from './routes.tsx';
import { type ServiceStatePort, ServiceStateProvider } from './service/ServiceState.tsx';
import { SessionProvider } from './session.tsx';
import { SourcesProvider } from './sync/SourcesContext.tsx';

export function App({
  update,
  auth,
  profile,
  learner,
  admin,
  perf,
  model,
  service,
  push,
  cleanup,
}: {
  update?: ReloadNoticeProps | undefined;
  auth: AuthPort;
  profile: ProfilePort;
  learner: LearnerPort;
  admin?: AdminPort | undefined;
  perf?: PerfOptIn | undefined;
  model?: ModelPort | undefined;
  service?: ServiceStatePort | undefined;
  push?: Push | undefined;
  cleanup?: (() => Promise<void>) | undefined;
}): JSX.Element {
  return (
    <SessionProvider>
      {update && <ReloadNotice {...update} />}
      <FlashProvider>
        <ToastProvider>
          <PerfProvider perf={perf}>
            <PushProvider push={push}>
              <AuthGate auth={auth} cleanup={cleanup}>
                <ServiceStateProvider port={service}>
                  <ModelCallsProvider port={model}>
                    <AccountDeletionProvider learner={learner}>
                      <ProfileGate profile={profile}>
                        <PushStart />
                        <LearnerDataProvider port={learner}>
                          <SourcesProvider>
                            <AdminDataProvider port={admin}>
                              <AppRoutes />
                              <ConsentDialog />
                            </AdminDataProvider>
                          </SourcesProvider>
                        </LearnerDataProvider>
                      </ProfileGate>
                    </AccountDeletionProvider>
                  </ModelCallsProvider>
                </ServiceStateProvider>
              </AuthGate>
            </PushProvider>
          </PerfProvider>
        </ToastProvider>
      </FlashProvider>
    </SessionProvider>
  );
}
