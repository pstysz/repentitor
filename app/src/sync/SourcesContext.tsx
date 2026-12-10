import { createContext, type JSX, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { useLearnerPort } from '../learner/LearnerData.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import type { Source } from './source.ts';

const SourcesContext = createContext<{ sources: Source[] | null } | null>(null);

export function useSources(): Source[] | null {
  const value = useContext(SourcesContext);
  if (value === null) throw new Error('useSources outside SourcesProvider');
  return value.sources;
}

function advance(seen: Map<string, number>, sources: Source[]): { latest: Map<string, number>; moved: boolean } {
  const latest = new Map(seen);
  let moved = false;
  for (const { id, lastRunAt } of sources) {
    if (lastRunAt !== undefined && lastRunAt > (latest.get(id) ?? Number.NEGATIVE_INFINITY)) {
      latest.set(id, lastRunAt);
      moved = true;
    }
  }
  return { latest, moved };
}

export function SourcesProvider({ children }: { children?: ReactNode }): JSX.Element {
  const { uid, port } = useProfile();
  const learner = useLearnerPort();
  const [sources, setSources] = useState<Source[] | null>(null);

  useEffect(() => {
    let seen: Map<string, number> | null = null;
    const stop = port.watchSources(uid, (next) => {
      const { latest, moved } = advance(seen ?? new Map(), next);
      if (seen !== null && moved) learner.refreshLessons();
      seen = latest;
      setSources(next);
    });
    return () => {
      stop();
      setSources(null);
    };
  }, [port, uid, learner]);

  const value = useMemo(() => ({ sources }), [sources]);

  return <SourcesContext value={value}>{children}</SourcesContext>;
}
