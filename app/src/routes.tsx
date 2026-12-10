import type { JSX, ReactNode } from 'react';
import { Redirect, Route, Router, Switch, useLocation } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import { Admin } from './admin/Admin.tsx';
import { Loading, useAdmin } from './auth/auth.tsx';
import { ErrorBoundary, ErrorNotice } from './errors/ErrorBoundary.tsx';
import { useReport } from './errors/ReportContext.tsx';
import * as frame from './frame/frame.css.ts';
import { ViewFrame } from './frame/ViewFrame.tsx';
import { useT } from './i18n/LanguageProvider.tsx';
import { LastLessonProvider } from './lessons/LastLesson.tsx';
import { Nav } from './nav/Nav.tsx';
import { ComingLater } from './views/ComingLater.tsx';
import { Diagnostics } from './views/Diagnostics.tsx';
import { ExplanationsProvider } from './views/Explain.tsx';
import { Export } from './views/Export.tsx';
import { HardEntries } from './views/HardEntries.tsx';
import { Lesson } from './views/Lesson.tsx';
import { Library } from './views/Library.tsx';
import { MyWords } from './views/MyWords.tsx';
import { OwnWordForm } from './views/OwnWordForm.tsx';
import { Profile } from './views/Profile.tsx';
import { Progress } from './views/Progress.tsx';
import { RemovedTasks } from './views/RemovedTasks.tsx';
import { Reports } from './views/Reports.tsx';
import { Review } from './views/Review.tsx';
import { Settings } from './views/Settings.tsx';
import { Training } from './views/Training.tsx';

// The default wouter parser matches case-insensitively. Routes here are case-sensitive.
function parseRoute(route: string): { pattern: RegExp; keys: string[] } {
  const keys: string[] = [];
  const segments = route
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      if (segment === '*') {
        keys.push('*');
        return '/(.*)';
      }
      if (segment.startsWith(':')) {
        keys.push(segment.slice(1));
        return '/([^/]+)';
      }
      return `/${segment}`;
    });
  return { keys, pattern: new RegExp(`^${segments.join('')}/?$`) };
}

function AdminOnly({ children }: { children: ReactNode }): JSX.Element {
  const admin = useAdmin();
  if (admin === undefined) return <Loading />;
  if (!admin) return <Redirect to="/training" replace />;
  return <>{children}</>;
}

function Views(): JSX.Element {
  const t = useT();
  const report = useReport();
  const [path] = useLocation();
  return (
    <ErrorBoundary
      fallback={
        <ViewFrame title={t('error.view.band')}>
          <ErrorNotice kind="view" bare />
        </ViewFrame>
      }
      onError={report}
      resetKey={path}
    >
      <Switch>
        <Route path="/training">
          <Training />
        </Route>
        <Route path="/review">
          <Review />
        </Route>
        <Route path="/library">
          <Library />
        </Route>
        <Route path="/library/words">
          <MyWords />
        </Route>
        <Route path="/library/words/new">
          <OwnWordForm id={null} />
        </Route>
        <Route path="/library/words/:id">{(params) => <OwnWordForm key={params.id} id={params.id} />}</Route>
        <Route path="/library/tricky">
          <HardEntries />
        </Route>
        <Route path="/lesson/:id">{(params) => <Lesson key={params.id} id={params.id} />}</Route>
        <Route path="/profile">
          <Profile />
        </Route>
        <Route path="/profile/removed">
          <RemovedTasks />
        </Route>
        <Route path="/profile/reports">
          <Reports />
        </Route>
        <Route path="/settings">
          <Settings />
        </Route>
        <Route path="/progress">
          <Progress />
        </Route>
        <Route path="/export">
          <Export />
        </Route>
        <Route path="/sync">
          <ComingLater title={t('view.sync.title')} back="/profile" />
        </Route>
        <Route path="/diagnostics">
          <AdminOnly>
            <Diagnostics />
          </AdminOnly>
        </Route>
        <Route path="/admin">
          <AdminOnly>
            <Admin />
          </AdminOnly>
        </Route>
        <Route>
          <Redirect to="/training" replace />
        </Route>
      </Switch>
    </ErrorBoundary>
  );
}

export function AppRoutes(): JSX.Element {
  return (
    <Router hook={useHashLocation} parser={parseRoute}>
      <LastLessonProvider>
        <div className={frame.shell}>
          <Nav />
          <main className={frame.main}>
            <ExplanationsProvider>
              <Views />
            </ExplanationsProvider>
          </main>
        </div>
      </LastLessonProvider>
    </Router>
  );
}
