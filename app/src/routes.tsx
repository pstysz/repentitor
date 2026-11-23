import type { JSX } from 'react';
import { Redirect, Route, Router, Switch } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import * as frame from './frame/frame.css.ts';
import { Nav } from './nav/Nav.tsx';
import { ComingLater } from './views/ComingLater.tsx';
import { Placeholder } from './views/Placeholder.tsx';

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

export function AppRoutes(): JSX.Element {
  return (
    <Router hook={useHashLocation} parser={parseRoute}>
      <div className={frame.shell}>
        <Nav />
        <main className={frame.main}>
          <Switch>
            <Route path="/training">
              <Placeholder title="Training" />
            </Route>
            <Route path="/review">
              <Placeholder title="Review" />
            </Route>
            <Route path="/library">
              <Placeholder title="Library" />
            </Route>
            <Route path="/library/words">
              <ComingLater title="My words" back="/library" />
            </Route>
            <Route path="/library/tricky">
              <ComingLater title="Tricky" back="/library" />
            </Route>
            <Route path="/lesson/:id">
              <Placeholder title="Lesson" back="/library" />
            </Route>
            <Route path="/profile">
              <Placeholder title="Profile" />
            </Route>
            <Route path="/progress">
              <ComingLater title="Progress" />
            </Route>
            <Route path="/export">
              <ComingLater title="Export" back="/profile" />
            </Route>
            <Route path="/sync">
              <ComingLater title="Sync" back="/profile" />
            </Route>
            <Route>
              <Redirect to="/training" replace />
            </Route>
          </Switch>
        </main>
      </div>
    </Router>
  );
}
