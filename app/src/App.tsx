import type { JSX } from 'react';
import './theme/global.css.ts';
import { AuthGate, type AuthPort } from './auth/auth.tsx';
import { LearnerDataProvider } from './learner/LearnerData.tsx';
import type { LearnerPort } from './learner/port.ts';
import { FlashProvider } from './notices/flash.tsx';
import { ToastProvider } from './notices/toast.tsx';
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
}: {
  update?: ReloadNoticeProps | undefined;
  auth: AuthPort;
  profile: ProfilePort;
  learner: LearnerPort;
}): JSX.Element {
  return (
    <SessionProvider>
      {update && <ReloadNotice {...update} />}
      <FlashProvider>
        <ToastProvider>
          <AuthGate auth={auth}>
            <ProfileGate profile={profile}>
              <LearnerDataProvider port={learner}>
                <AppRoutes />
              </LearnerDataProvider>
            </ProfileGate>
          </AuthGate>
        </ToastProvider>
      </FlashProvider>
    </SessionProvider>
  );
}
