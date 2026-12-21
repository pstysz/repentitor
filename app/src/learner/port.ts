import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { Progress } from '@repentitor/core/store/progress';
import type { Removed } from '@repentitor/core/store/removed';
import type { StatsMonth } from '@repentitor/core/store/stats';
import type { WordPage } from '@repentitor/core/store/words';

export type LearnerData = {
  lessons: Record<string, LessonDoc>;
  progress: Record<string, Progress>;
  words: Record<string, WordPage>;
  removed: Record<string, Removed>;
  stats: Record<string, StatsMonth>;
};

export type LearnerState = { status: 'loading' } | { status: 'cached' | 'fresh' | 'offline'; data: LearnerData };

export type FieldSpec =
  | { kind: 'value'; value: unknown }
  | { kind: 'increment'; by: number }
  | { kind: 'union'; values: readonly string[] }
  | { kind: 'serverTime' }
  | { kind: 'delete' };

export type WriteOp = {
  path: string;
  mode: 'merge' | 'update' | 'set';
  fields: readonly { path: readonly string[]; value: FieldSpec }[];
};

export type LearnerPort = {
  watch(uid: string, timeZone: string, listener: (state: LearnerState) => void): () => void;
  write(ops: readonly WriteOp[]): Promise<void>;
  refreshLessons(): void;
  reread(): void;
  pendingWrites(): Promise<void>;
  close(): Promise<void>;
};
