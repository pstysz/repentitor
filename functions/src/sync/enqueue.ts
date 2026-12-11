import { TASK_QUEUE_REGION } from '@repentitor/core/platform/client-error';
import type { SyncTask } from '@repentitor/core/platform/sync-task';
import { getFunctions } from 'firebase-admin/functions';
import { TIMEOUT_SECONDS } from './source.ts';

export type Enqueue = (task: SyncTask) => Promise<void>;

type Queue = { enqueue: (data: SyncTask, options: { dispatchDeadlineSeconds: number }) => Promise<void> };

export const createEnqueue =
  (queue: Queue): Enqueue =>
  (task) =>
    queue.enqueue(task, { dispatchDeadlineSeconds: TIMEOUT_SECONDS });

export const syncQueue = (): Enqueue => createEnqueue(getFunctions().taskQueue<SyncTask>(`locations/${TASK_QUEUE_REGION}/functions/syncSource`));
