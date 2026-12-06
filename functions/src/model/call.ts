import { randomUUID } from 'node:crypto';
import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { platformConfigPath } from '@repentitor/core/store/paths';
import { modelSettingsOf, serviceStateOf, type TaskClass } from '@repentitor/core/store/platform-config';
import {
  type CallOutcome,
  countPromptTokens,
  createSdk,
  type MessagesApi,
  type ModelCall,
  streamCall,
  type TokenUsage,
} from '@repentitor/pipeline/client';
import { cost } from '@repentitor/pipeline/cost';
import { readJson, stopFailure } from '@repentitor/pipeline/failure';
import { guardEntry, reserveThen } from '@repentitor/pipeline/guard';
import { parsePipelineSettings } from '@repentitor/pipeline/models';
import type { ModelPrices } from '@repentitor/pipeline/prices';
import { SETTLE_MARGIN_MS } from '@repentitor/pipeline/single';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import parameters from '../../../docs/parameters.md?raw';
import { firestoreGuard } from './guard.ts';
import { type FailureClass, type LogWrite, logModelCall, logModelCallRejected, type RejectReason } from './log.ts';

type Parser<T> = { safeParse(data: unknown): { success: true; data: T } | { success: false } };

export type TaskClassDefinition<I, O> = {
  taskClass: TaskClass;
  input: Parser<I>;
  output: Parser<O>;
  format: NonNullable<ModelCall['format']>;
  promptVersion: number;
  request(input: I, uid: string, db: Firestore): Promise<Pick<ModelCall, 'system' | 'messages'>>;
  finish?: (input: I, answer: O) => O;
  store?: (context: { db: Firestore; uid: string; input: I; answer: O }) => Promise<void>;
};

export type ModelCallDeps = {
  db: Firestore;
  messages: () => MessagesApi;
  allowlist: readonly string[];
  timeoutMs: number;
  now?: () => number;
  creationTime?: (uid: string) => Promise<number>;
  write?: LogWrite;
};

type Outcome<O> = { result: 'ok'; answer: O } | { result: FailureClass };

const NO_USAGE: TokenUsage = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, thinking: null };

const readConfig = (db: Firestore): Promise<unknown> =>
  db
    .doc(platformConfigPath())
    .get()
    .then(
      (snapshot) => snapshot.data(),
      () => {
        throw new HttpsError('unavailable', 'SERVICE_UNAVAILABLE');
      },
    );

const settingsFor = (config: unknown, taskClass: TaskClass, allowlist: readonly string[]) => {
  const { prices, batchFactor, limits, taskClasses } = modelSettingsOf(config);
  const settings = taskClasses[taskClass];
  if (!allowlist.includes(settings.model)) throw new Error(`the model ${settings.model} is not in the allowlist`);
  const modelPrices = Object.hasOwn(prices, settings.model) ? prices[settings.model] : undefined;
  if (modelPrices === undefined) throw new Error(`the model ${settings.model} has no prices`);
  return { ...settings, prices: modelPrices, batchFactor, limits };
};

const priceEntry = async (api: MessagesApi, call: ModelCall & { maxTokens: number }, prices: ModelPrices, batchFactor: number) => {
  const promptTokens = await countPromptTokens(api, call);
  const entry = guardEntry({ id: randomUUID(), model: call.model, batch: false, promptTokens, maxTokens: call.maxTokens }, prices, batchFactor);
  if (!Number.isFinite(entry.maxCost)) throw new Error(`the maximum cost ${entry.maxCost} is not finite`);
  return entry;
};

const exhausted = (limit: string, retryAt: number | undefined): HttpsError =>
  new HttpsError('resource-exhausted', limit, retryAt === undefined ? { limit } : { limit, retryAt });

type Burst = { minute: number; count: number };

const MINUTE_MS = 60_000;

const admitBurst = (
  bursts: Map<string, Burst>,
  { uid, taskClass, minute, limit, admin }: { uid: string; taskClass: TaskClass; minute: number; limit: number; admin: boolean },
  write: LogWrite | undefined,
): void => {
  if (admin) return;
  const seen = bursts.get(uid);
  const count = seen?.minute === minute ? seen.count : 0;
  bursts.set(uid, { minute, count: count + 1 });
  if (count < limit) return;
  logModelCallRejected({ uid, taskClass, reason: 'burst' }, write);
  throw exhausted('burst', (minute + 1) * MINUTE_MS);
};

const timedStream = (api: MessagesApi, call: ModelCall, deadline: number, now: () => number) => async (): Promise<CallOutcome> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deadline - now());
  try {
    return await streamCall(api, call, controller.signal);
  } finally {
    clearTimeout(timer);
  }
};

const settleOf = <O>(output: Parser<O>, result: CallOutcome, prices: ModelPrices, reserved: number): { outcome: Outcome<O>; actual: number } => {
  if (!result.ok) return { outcome: { result: 'api' }, actual: result.usage === null ? 0 : reserved };
  const { input, output: outputTokens, cacheWrite, cacheRead } = result.usage;
  const actual = cost(prices, { inputTokens: input, outputTokens, cacheWriteTokens: cacheWrite, cacheReadTokens: cacheRead });
  const stop = stopFailure(result);
  if (stop !== null) return { outcome: { result: stop.kind }, actual };
  const parsed = output.safeParse(readJson(result.message.content));
  return { outcome: parsed.success ? { result: 'ok', answer: parsed.data } : { result: 'schema' }, actual };
};

const finished = <I, O>(definition: TaskClassDefinition<I, O>, input: I, answer: O): O =>
  definition.finish ? definition.finish(input, answer) : answer;

export const modelCall = <I, O>(definition: TaskClassDefinition<I, O>, deps: ModelCallDeps) => {
  const bursts = new Map<string, Burst>();
  return async (uid: string | undefined, data: unknown, admin = false): Promise<O> => {
    const { db, allowlist, timeoutMs, now = Date.now, creationTime, write } = deps;
    const { taskClass, promptVersion } = definition;
    const begin = now();
    if (uid === undefined) throw new HttpsError('unauthenticated', 'UNAUTHENTICATED');
    const config = await readConfig(db);
    const state = serviceStateOf(config);
    if (state !== 'normal') {
      logModelCallRejected({ uid, taskClass, reason: state }, write);
      throw new HttpsError('unavailable', 'SERVICE_UNAVAILABLE');
    }
    const input = definition.input.safeParse(data);
    if (!input.success) throw new HttpsError('invalid-argument', 'INVALID_INPUT');
    const { model, effort, maxTokens, prices, batchFactor, limits } = settingsFor(config, taskClass, allowlist);
    admitBurst(bursts, { uid, taskClass, minute: Math.floor(now() / MINUTE_MS), limit: limits.burstPerMinute, admin }, write);
    const api = deps.messages();
    const call = { ...(await definition.request(input.data, uid, db)), model, effort, maxTokens, format: definition.format } satisfies ModelCall;

    const log = ({ input, output, thinking, cacheWrite, cacheRead }: TokenUsage, costUsd: number, result: Outcome<O>['result']) =>
      logModelCall(
        {
          uid,
          taskClass,
          model,
          effort,
          promptVersion,
          inputTokens: input,
          outputTokens: output,
          thinkingTokens: thinking,
          cacheWriteTokens: cacheWrite,
          cacheReadTokens: cacheRead,
          durationMs: now() - begin,
          costUsd,
          result,
        },
        write,
      );

    const entry = await priceEntry(api, call, prices, batchFactor).catch(() => {
      log(NO_USAGE, 0, 'api');
      throw new HttpsError('internal', 'api');
    });

    const guard = firestoreGuard({ db, limits, now, admin, ...(creationTime === undefined ? {} : { creationTime }) });
    const deadline = begin + Math.min(timeoutMs, limits.callTimeoutMs) - SETTLE_MARGIN_MS;
    const reserved = await reserveThen(guard, { learner: uid, budget: 'interactive', entries: [entry] }, timedStream(api, call, deadline, now));
    if (!reserved.ok) {
      const limit = reserved.limit as RejectReason;
      logModelCallRejected({ uid, taskClass, reason: limit }, write);
      throw exhausted(limit, reserved.retryAt);
    }

    const { outcome, actual } = settleOf(definition.output, reserved.value, prices, entry.maxCost);
    if (!Number.isFinite(actual)) throw new Error(`the actual cost ${actual} is not finite`);
    await guard
      .settle({ learner: uid, costs: [{ id: entry.id, actual }] })
      .finally(() => log(reserved.value.usage ?? NO_USAGE, actual, outcome.result));
    if (outcome.result !== 'ok') throw new HttpsError('internal', outcome.result);
    const answer = finished(definition, input.data, outcome.answer);
    await definition.store?.({ db, uid, input: input.data, answer });
    return answer;
  };
};

const { allowlist: ALLOWLIST, callTimeoutMs: CALL_TIMEOUT_MS } = parsePipelineSettings(parameters);
const MODEL_KEY = defineSecret('ANTHROPIC_API_KEY');

let sdk: MessagesApi | undefined;
const messages = (): MessagesApi => (sdk ??= createSdk(MODEL_KEY.value()).messages);

export const modelCallable = <I, O>(definition: TaskClassDefinition<I, O>) => {
  let handler: ((uid: string | undefined, data: unknown, admin?: boolean) => Promise<O>) | undefined;
  return onCall(
    {
      region: FUNCTIONS_REGION,
      timeoutSeconds: CALL_TIMEOUT_MS / 1000,
      maxInstances: 2,
      serviceAccount: 'functions-runtime@',
      enforceAppCheck: false,
      secrets: [MODEL_KEY],
    },
    (request) => {
      handler ??= modelCall(definition, { db: getFirestore(), messages, allowlist: ALLOWLIST, timeoutMs: CALL_TIMEOUT_MS });
      return handler(request.auth?.uid, request.data, request.auth?.token.admin === true);
    },
  );
};
