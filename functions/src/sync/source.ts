import { randomUUID } from 'node:crypto';
import { TASK_QUEUE_REGION } from '@repentitor/core/platform/client-error';
import { accountPath, learnerPath, platformConfigPath, sourcePath } from '@repentitor/core/store/paths';
import { createSdk } from '@repentitor/pipeline/client';
import { parameterCell, parsePipelineSettings } from '@repentitor/pipeline/models';
import { loadPrompt } from '@repentitor/pipeline/request';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { write as logWrite } from 'firebase-functions/logger';
import { projectID } from 'firebase-functions/params';
import { onTaskDispatched } from 'firebase-functions/v2/tasks';
import parameters from '../../../docs/parameters.md?raw';
import prompt from '../../../packages/pipeline/prompts/lesson.md?raw';
import { grantToken } from '../grant/grant.ts';
import { adcAccessToken, createKms, grantKey } from '../grant/kms.ts';
import { createOAuth, OAUTH_CLIENT, parseOAuthClient } from '../grant/oauth.ts';
import { type DocsApi, docsFor, readDoc } from '../grant/read-doc.ts';
import { ALLOWLIST, MODEL_KEY } from '../model/call.ts';
import { firestoreGuard } from '../model/guard.ts';
import { healthCount } from '../platform/log-error.ts';
import { isAdmin } from '../reports/trigger.ts';
import { DOC_SYNC_ACCOUNT } from '../service-accounts.ts';
import { createLevelRun } from './level.ts';
import { createSyncRun, type SyncRunDeps } from './run.ts';
import { firestoreStore } from './write.ts';

type Sdk = ReturnType<typeof createSdk>;

type Clients = {
  doc: { grantToken: (uid: string) => Promise<string | 'none' | 'refused'>; docs: (accessToken: string) => DocsApi };
  sdk: () => Pick<Sdk, 'messages'>;
  isAdmin: (uid: string) => Promise<boolean>;
};

export const numberOf = (name: string, pattern: RegExp): number => {
  const found = pattern.exec(parameterCell(parameters, name))?.[1];
  if (found === undefined) throw new Error(`docs/parameters.md "${name}" row does not parse`);
  return Number(found.replaceAll(',', ''));
};

export const TIMEOUT_SECONDS = numberOf('`syncSource` limits', /^timeout ([\d,]+) s/);
const MARGIN_SECONDS = numberOf('Sync run deadline', /^(\d+) s before/);
const FAILURE_LIMIT = numberOf('Sync failure limit', /^(\d+) failed runs in a row/);
const PAUSED_HOLD_HOURS = numberOf('Paused source hold', /^(\d+) hours/);

export const syncDeps = (db: Firestore, clients: Clients): SyncRunDeps => ({
  store: firestoreStore(db, FAILURE_LIMIT, PAUSED_HOLD_HOURS * 3_600_000),
  learner: async (uid) => (await db.doc(learnerPath(uid)).get()).data(),
  sourceExists: async (uid, sourceId) => (await db.doc(sourcePath(uid, sourceId)).get()).exists,
  config: async () => (await db.doc(platformConfigPath()).get()).data(),
  timezone: async (uid) => {
    const timezone = (await db.doc(accountPath(uid)).get()).get('timezone');
    return typeof timezone === 'string' ? timezone : undefined;
  },
  isAdmin: clients.isAdmin,
  readDoc: (uid, docId) => readDoc(clients.doc, uid, docId),
  guard: ({ limits, admin, modelFeatures }) => firestoreGuard({ db, limits, admin, modelFeatures }),
  messages: () => clients.sdk().messages,
  batches: () => clients.sdk().messages.batches,
  settings: parsePipelineSettings(parameters),
  prompt: loadPrompt(prompt),
  timeoutMs: TIMEOUT_SECONDS * 1000,
  marginMs: MARGIN_SECONDS * 1000,
  now: Date.now,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  newRunId: randomUUID,
  level: createLevelRun({ db, messages: () => clients.sdk().messages, allowlist: ALLOWLIST }),
  count: healthCount({ db, now: Date.now, write: logWrite }),
});

let handler: ((data: unknown) => Promise<void>) | undefined;

const productionHandler = (): ((data: unknown) => Promise<void>) => {
  const db = getFirestore();
  let sdk: Sdk | undefined;
  let grant: Parameters<typeof grantToken>[0] | undefined;
  return createSyncRun(
    syncDeps(db, {
      doc: {
        grantToken: (uid) => {
          grant ??= {
            db,
            kms: createKms(fetch, adcAccessToken, grantKey(projectID.value())),
            oauth: createOAuth(fetch, parseOAuthClient(OAUTH_CLIENT.value())),
          };
          return grantToken(grant, uid);
        },
        docs: docsFor,
      },
      sdk: () => (sdk ??= createSdk(MODEL_KEY.value())),
      isAdmin,
    }),
  );
};

export const syncSource = onTaskDispatched(
  {
    region: TASK_QUEUE_REGION,
    timeoutSeconds: TIMEOUT_SECONDS,
    maxInstances: 10,
    concurrency: 1,
    retryConfig: { maxAttempts: 1 },
    rateLimits: { maxConcurrentDispatches: 10 },
    serviceAccount: DOC_SYNC_ACCOUNT,
    secrets: [MODEL_KEY, OAUTH_CLIENT],
  },
  (request) => {
    handler ??= productionHandler();
    return handler(request.data);
  },
);
