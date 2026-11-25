import { createContext, type JSX, type ReactNode, useContext, useState } from 'react';

type LastLesson = [string | null, (id: string) => void];

const LastLessonContext = createContext<LastLesson>([null, () => undefined]);

export function LastLessonProvider({ children }: { children?: ReactNode }): JSX.Element {
  const state = useState<string | null>(null);
  return <LastLessonContext value={state}>{children}</LastLessonContext>;
}

export function useLastLesson(): LastLesson {
  return useContext(LastLessonContext);
}
