import { clientErrorSchema, FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { platformConfigPath } from '@repentitor/core/store/paths';
import { serviceStateOf } from '@repentitor/core/store/platform-config';
import { getFirestore } from 'firebase-admin/firestore';
import { write } from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { type HealthCount, healthCount, logError } from './platform/log-error.ts';
import { RUNTIME_ACCOUNT } from './service-accounts.ts';

const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 3_600_000;
const CONFIG_TTL_MS = 60_000;

type ServiceState = ReturnType<typeof serviceStateOf>;

export const createClientErrorSink = ({
  readConfig,
  now,
  count,
}: {
  readConfig: () => Promise<unknown>;
  now: () => number;
  count: HealthCount;
}): ((uid: string | undefined, data: unknown) => Promise<void>) => {
  const windows = new Map<string, { start: number; count: number }>();
  let cached: { state: ServiceState; at: number } | undefined;

  const serviceState = async (): Promise<ServiceState> => {
    if (cached && now() - cached.at < CONFIG_TTL_MS) return cached.state;
    const at = now();
    const state = await readConfig().then(serviceStateOf, () => {
      throw new HttpsError('unavailable', 'SERVICE_UNAVAILABLE');
    });
    cached = { state, at };
    return state;
  };

  const admits = (uid: string): boolean => {
    const at = now();
    const current = windows.get(uid);
    if (!current || at - current.start >= RATE_WINDOW_MS) {
      windows.set(uid, { start: at, count: 1 });
      return true;
    }
    current.count += 1;
    return current.count <= RATE_LIMIT;
  };

  return async (uid, data) => {
    if (uid === undefined) throw new HttpsError('unauthenticated', 'UNAUTHENTICATED');
    const parsed = clientErrorSchema.safeParse(data);
    if (!parsed.success) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    if ((await serviceState()) === 'hardStop') throw new HttpsError('unavailable', 'SERVICE_UNAVAILABLE');
    if (!admits(uid)) return;
    const { name, frames, route, version } = parsed.data;
    await logError({ write, count }, 'clientError', {
      message: [`${name}: [message removed]`, ...frames].join('\n'),
      '@type': 'type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent',
      serviceContext: { service: 'app', version },
      context: { user: uid, httpRequest: { url: route } },
    });
  };
};

const sink = createClientErrorSink({
  readConfig: async () => (await getFirestore().doc(platformConfigPath()).get()).data(),
  now: Date.now,
  count: (counters) => healthCount({ db: getFirestore(), now: Date.now, write })(counters),
});

export const clientError = onCall(
  {
    region: FUNCTIONS_REGION,
    timeoutSeconds: 10,
    maxInstances: 2,
    serviceAccount: RUNTIME_ACCOUNT,
    enforceAppCheck: true,
  },
  (request) => sink(request.auth?.uid, request.data),
);
