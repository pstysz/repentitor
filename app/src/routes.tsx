import { type JSX, useEffect } from 'react';
import { Redirect, Route, Router, Switch, useParams } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import * as frame from './frame/frame.css.ts';
import { useT } from './i18n/LanguageProvider.tsx';
import { LastLessonProvider, useLastLesson } from './lessons/LastLesson.tsx';
import { Nav } from './nav/Nav.tsx';
import { ComingLater } from './views/ComingLater.tsx';
import { Library } from './views/Library.tsx';
import { Placeholder } from './views/Placeholder.tsx';
import { Profile } from './views/Profile.tsx';
import { TrainingEmpty } from './views/TrainingEmpty.tsx';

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

function LessonPlaceholder(): JSX.Element {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const [, setLastLesson] = useLastLesson();
  useEffect(() => setLastLesson(id), [id, setLastLesson]);
  return <Placeholder title={t('view.lesson.title')} back="/library" />;
}

export function AppRoutes(): JSX.Element {
  const t = useT();
  return (
    <Router hook={useHashLocation} parser={parseRoute}>
      <LastLessonProvider>
        <div className={frame.shell}>
          <Nav />
          <main className={frame.main}>
            <Switch>
              <Route path="/training">
                <TrainingEmpty />
              </Route>
              <Route path="/review">
                <Placeholder title={t('view.review.title')} />
              </Route>
              <Route path="/library">
                <Library />
              </Route>
              <Route path="/library/words">
                <ComingLater title={t('view.words.title')} back="/library" />
              </Route>
              <Route path="/library/tricky">
                <ComingLater title={t('view.tricky.title')} back="/library" />
              </Route>
              <Route path="/lesson/:id">
                <LessonPlaceholder />
              </Route>
              <Route path="/profile">
                <Profile />
              </Route>
              <Route path="/progress">
                <ComingLater title={t('view.progress.title')} />
              </Route>
              <Route path="/export">
                <ComingLater title={t('view.export.title')} back="/profile" />
              </Route>
              <Route path="/sync">
                <ComingLater title={t('view.sync.title')} back="/profile" />
              </Route>
              <Route>
                <Redirect to="/training" replace />
              </Route>
            </Switch>
          </main>
        </div>
      </LastLessonProvider>
    </Router>
  );
}
