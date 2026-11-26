import '@fontsource/archivo/500.css';
import '@fontsource/archivo/700.css';
import '@fontsource/archivo/800.css';
import './theme/global.css.ts';
import { CLIENT_ERROR_CALLABLE, type ClientErrorPayload, FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { type JSX, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { firebaseAuthPort } from './auth/firebase-auth.ts';
import { BootError } from './boot/BootError.tsx';
import { boot } from './boot/boot.ts';
import { installErrorReporting } from './errors/install.ts';
import { createReporter, routeOf } from './errors/report.ts';
import { LanguageProvider } from './i18n/LanguageProvider.tsx';
import { firestoreLearnerPort } from './learner/firestore-learner.ts';
import { localMarkStore } from './learner/marks.ts';
import { firestoreProfilePort } from './profile/firestore-profile.ts';
import { ReloadNotice } from './pwa/ReloadNotice.tsx';
import { startUpdater } from './pwa/start.ts';
import { SessionProvider } from './session.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

const update = startUpdater();

function startApp(): JSX.Element {
  try {
    const app = boot(import.meta.env);
    const send = httpsCallable<ClientErrorPayload>(getFunctions(app, FUNCTIONS_REGION), CLIENT_ERROR_CALLABLE);
    installErrorReporting(
      window,
      createReporter({
        send,
        signedIn: () => getAuth(app).currentUser !== null,
        route: () => routeOf(location.hash),
        version: __APP_VERSION__,
      }),
    );
    const learner = firestoreLearnerPort(getFirestore(app), localMarkStore(localStorage), Date.now);
    return <App update={update} auth={firebaseAuthPort(app)} profile={firestoreProfilePort(app)} learner={learner} />;
  } catch (error) {
    console.error(error);
    installErrorReporting(
      window,
      createReporter({
        send: () => Promise.resolve(),
        signedIn: () => false,
        route: () => routeOf(location.hash),
        version: __APP_VERSION__,
      }),
    );
    return (
      <SessionProvider>
        {update && <ReloadNotice {...update} />}
        <BootError />
      </SessionProvider>
    );
  }
}

createRoot(root).render(
  <StrictMode>
    <LanguageProvider>{startApp()}</LanguageProvider>
  </StrictMode>,
);
