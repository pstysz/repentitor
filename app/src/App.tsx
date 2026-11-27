import type { JSX } from 'react';
import './theme/global.css.ts';
import { AuthGate, type AuthPort } from './auth/auth.tsx';
import { LearnerDataProvider } from './learner/LearnerData.tsx';
import type { LearnerPort } from './learner/port.ts';
import { FlashProvider } from './notices/flash.tsx';
import { ToastProvider } from './notices/toast.tsx';
import type { PerfOptIn } from './perf/opt-in.ts';
import { PerfProvider } from './perf/PerfContext.tsx';
import { ProfileGate } from './profile/ProfileGate.tsx';
import type { ProfilePort } from './profile/port.ts';
import { ReloadNotice, type ReloadNoticeProps } from './pwa/ReloadNotice.tsx';
import { AppRoutes } from './routes.tsx';
import { SessionProvider } from './session.tsx';

export function App({
  update,
  auth,
  profile,
  learner,
  perf,
  cleanup,
}: {
  update?: ReloadNoticeProps | undefined;
  auth: AuthPort;
  profile: ProfilePort;
  learner: LearnerPort;
  perf?: PerfOptIn | undefined;
  cleanup?: (() => Promise<void>) | undefined;
}): JSX.Element {
  return (
    <SessionProvider>
      {update && <ReloadNotice {...update} />}
      <FlashProvider>
        <ToastProvider>
          <PerfProvider perf={perf}>
            <AuthGate auth={auth} cleanup={cleanup}>
              <ProfileGate profile={profile}>
                <LearnerDataProvider port={learner}>
                  <AppRoutes />
                </LearnerDataProvider>
              </ProfileGate>
            </AuthGate>
          </PerfProvider>
        </ToastProvider>
      </FlashProvider>
    </SessionProvider>
  );
}
