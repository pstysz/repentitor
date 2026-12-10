import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { syncTaskSchema } from '@repentitor/core/platform/sync-task';
import { platformConfigPath } from '@repentitor/core/store/paths';
import { serviceStateOf } from '@repentitor/core/store/platform-config';
import { parameterCell } from '@repentitor/pipeline/models';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import parameters from '../../../docs/parameters.md?raw';
import type { LogWrite } from '../model/log.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { type Enqueue, syncQueue } from './enqueue.ts';
import { logSyncScheduled } from './log.ts';

const scheduleOf = (markdown: string): string => {
  const found = /^every (\d+) hours$/.exec(parameterCell(markdown, 'Sync check schedule'));
  if (found?.[1] === undefined) throw new Error('docs/parameters.md "Sync check schedule" row does not parse');
  return `0 */${Number(found[1])} * * *`;
};

const SCHEDULE = scheduleOf(parameters);

type Counts = { enqueued: number; failed: number };

export const createSyncSchedule =
  ({ db, enqueue, write }: { db: Firestore; enqueue: Enqueue; write?: LogWrite }): (() => Promise<Counts>) =>
  async () => {
    const counts: Counts = { enqueued: 0, failed: 0 };
    if (serviceStateOf((await db.doc(platformConfigPath()).get()).data()) === 'normal') {
      const links = await db.collection('docLinks').get();
      const outcomes = await Promise.allSettled(
        links.docs.map(async (link) => enqueue(syncTaskSchema.parse({ uid: link.get('uid'), sourceId: link.get('sourceId'), trigger: 'schedule' }))),
      );
      for (const outcome of outcomes) counts[outcome.status === 'fulfilled' ? 'enqueued' : 'failed'] += 1;
    }
    logSyncScheduled(counts, write);
    return counts;
  };

let handler: ReturnType<typeof createSyncSchedule> | undefined;

export const syncSchedule = onSchedule(
  {
    schedule: SCHEDULE,
    timeZone: 'UTC',
    region: FUNCTIONS_REGION,
    timeoutSeconds: 60,
    maxInstances: 1,
    serviceAccount: RUNTIME_ACCOUNT,
    retryCount: 0,
  },
  async () => {
    handler ??= createSyncSchedule({ db: getFirestore(), enqueue: syncQueue() });
    await handler();
  },
);
