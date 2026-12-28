import './boot/schema-config.ts';
import '@fontsource/archivo/500.css';
import '@fontsource/archivo/700.css';
import '@fontsource/archivo/800.css';
import './theme/global.css.ts';
import { CLIENT_ERROR_CALLABLE, type ClientErrorPayload, FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { getAuth } from 'firebase/auth';
import { clearIndexedDbPersistence, getFirestore } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { type JSX, type ReactNode, StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { firestoreAdminPort } from './admin/firestore-admin.ts';
import { firebaseAuthPort } from './auth/firebase-auth.ts';
import { BootError } from './boot/BootError.tsx';
import { boot } from './boot/boot.ts';
import { StorageConsent } from './boot/StorageConsent.tsx';
import { createStorageConsent, forgetHeartbeat, type StorageConsent as StorageConsentStore, watchWithdrawal } from './boot/storage-consent.ts';
import { ErrorBoundary, ErrorNotice } from './errors/ErrorBoundary.tsx';
import { installErrorReporting } from './errors/install.ts';
import { ReportProvider } from './errors/ReportContext.tsx';
import { createReporter, type Report, routeOf } from './errors/report.ts';
import { pinViewport } from './frame/viewport.ts';
import { LanguageProvider } from './i18n/LanguageProvider.tsx';
import { firestoreLearnerPort } from './learner/firestore-learner.ts';
import { localMarkStore } from './learner/marks.ts';
import type { ModelPort } from './model/ModelCalls.tsx';
import { reloadTab, signedOutCleanup } from './offline/sign-out.ts';
import { createPerfOptIn } from './perf/opt-in.ts';
import { firestoreProfilePort } from './profile/firestore-profile.ts';
import { createPush, firebaseMessaging, firestorePushTokens } from './push/register.ts';
import { ReloadNotice } from './pwa/ReloadNotice.tsx';
import { startUpdater } from './pwa/start.ts';
import { firestoreServiceStatePort } from './service/firestore-service-state.ts';
import { SessionProvider } from './session.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

const update = startUpdater();
pinViewport();

function withErrorReporting(report: Report, children: ReactNode): JSX.Element {
  return (
    <ReportProvider report={report}>
      <ErrorBoundary
        fallback={
          <SessionProvider>
            {update && <ReloadNotice {...update} />}
            <ErrorNotice kind="app" />
          </SessionProvider>
        }
        onError={report}
      >
        {children}
      </ErrorBoundary>
    </ReportProvider>
  );
}

function startApp(): JSX.Element {
  let report: Report | undefined;
  try {
    const app = boot(import.meta.env);
    const functions = getFunctions(app, FUNCTIONS_REGION);
    const send = httpsCallable<ClientErrorPayload>(functions, CLIENT_ERROR_CALLABLE);
    const model: ModelPort = { callable: (name, timeout) => httpsCallable(functions, name, { timeout }) };
    report = createReporter({
      send,
      signedIn: () => getAuth(app).currentUser !== null,
      route: () => routeOf(location.hash),
      version: __APP_VERSION__,
    });
    installErrorReporting(window, report);
    const learner = firestoreLearnerPort(getFirestore(app), localMarkStore(localStorage), Date.now);
    const perf = createPerfOptIn({
      storage: localStorage,
      load: () => import('firebase/performance').then((sdk) => sdk.initializePerformance(app)),
    });
    perf.start().catch(report);
    const push = createPush({
      storage: localStorage,
      load: firebaseMessaging(app, import.meta.env.VITE_FCM_VAPID_KEY ?? ''),
      tokens: firestorePushTokens(getFirestore(app)),
    });
    const cleanup = signedOutCleanup({ storage: localStorage, perf, push, clear: () => clearIndexedDbPersistence(getFirestore(app)) });
    return withErrorReporting(
      report,
      <App
        update={update}
        auth={firebaseAuthPort(app)}
        profile={firestoreProfilePort(app)}
        learner={learner}
        admin={firestoreAdminPort(getFirestore(app), (name, data) => httpsCallable(functions, name)(data))}
        perf={perf}
        model={model}
        service={firestoreServiceStatePort(getFirestore(app))}
        push={push}
        cleanup={cleanup}
      />,
    );
  } catch (error) {
    return bootFailure(error, report);
  }
}

function bootFailure(error: unknown, started: Report | undefined): JSX.Element {
  console.error(error);
  let report = started;
  if (!report) {
    report = createReporter({
      send: () => Promise.resolve(),
      signedIn: () => false,
      route: () => routeOf(location.hash),
      version: __APP_VERSION__,
    });
    installErrorReporting(window, report);
  }
  return withErrorReporting(
    report,
    <SessionProvider>
      {update && <ReloadNotice {...update} />}
      <BootError />
    </SessionProvider>,
  );
}

function start(): JSX.Element {
  watchWithdrawal(window, localStorage, reloadTab);
  return startApp();
}

function ConsentGate({ consent }: { consent: StorageConsentStore }): JSX.Element {
  const [app, setApp] = useState<JSX.Element | null>(null);
  if (app) return app;
  return (
    <SessionProvider>
      {update && <ReloadNotice {...update} />}
      <StorageConsent
        onAccept={() => {
          consent.accept();
          setApp(start());
        }}
      />
    </SessionProvider>
  );
}

function launch(): JSX.Element {
  try {
    const consent = createStorageConsent(localStorage);
    if (consent.accepted()) return start();
    forgetHeartbeat(globalThis.indexedDB);
    return <ConsentGate consent={consent} />;
  } catch (error) {
    return bootFailure(error, undefined);
  }
}

createRoot(root).render(
  <StrictMode>
    <LanguageProvider>{launch()}</LanguageProvider>
  </StrictMode>,
);
