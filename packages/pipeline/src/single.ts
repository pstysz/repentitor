import { APIError } from '@anthropic-ai/sdk';
import { buildParams, countPromptTokens, type MessagesApi, streamCall, type TokenUsage } from './client.ts';
import { apiFailure, checkResponse, type Outcome } from './failure.ts';
import { type CostGuard, reserveThen } from './guard.ts';
import type { RunRequest, SectionOutcome, SendPort } from './run.ts';

export const SETTLE_MARGIN_MS = 10_000;

export type SingleCallDeps = {
  messages: MessagesApi;
  guard: CostGuard;
  maxCost: (model: string, promptTokens: number, maxTokens: number) => number;
  cost: (model: string, usage: TokenUsage) => number;
};

const failureOf = (error: unknown): Outcome => {
  if (error instanceof APIError) return apiFailure({ name: error.name, type: error.type });
  return apiFailure({ name: error instanceof Error ? error.name : 'Error', type: null });
};

export const singleCalls =
  ({ messages, guard, maxCost, cost }: SingleCallDeps): SendPort =>
  async ({ learner, budget, requests }) => {
    const outcomes: SectionOutcome[] = [];
    for (const request of requests) {
      const { id, call } = request;
      let ceiling: number;
      try {
        ceiling = maxCost(call.model, await countPromptTokens(messages, call), buildParams(call).max_tokens);
      } catch (error) {
        outcomes.push({ id, outcome: failureOf(error) });
        continue;
      }
      const start = Date.now();
      const controller = new AbortController();
      const reserved = await reserveThen(
        guard,
        { learner, budget, entries: [{ id, model: call.model, batch: false, maxCost: ceiling }] },
        async () => {
          const timer = setTimeout(() => controller.abort(), start + guard.callTimeoutMs - SETTLE_MARGIN_MS - Date.now());
          try {
            return await streamCall(messages, call, controller.signal);
          } finally {
            clearTimeout(timer);
          }
        },
      );
      if (!reserved.ok) return { ok: false, remaining: reserved.remaining, outcomes };
      const section = settleOutcome(request, reserved.value, controller.signal.aborted, cost);
      outcomes.push(section.outcome);
      await guard.settle({ learner, costs: [{ id, actual: section.actual }] });
    }
    return { ok: true, outcomes };
  };

const settleOutcome = (
  { id, call, context }: RunRequest,
  result: Awaited<ReturnType<typeof streamCall>>,
  aborted: boolean,
  cost: SingleCallDeps['cost'],
): { outcome: SectionOutcome; actual: number } => {
  const actual = result.usage === null ? 0 : cost(call.model, result.usage);
  if (!result.ok) return { outcome: { id, outcome: aborted ? { kind: 'api', type: 'timeout' } : failureOf(result.error) }, actual };
  const { outcome, differed } = checkResponse({ message: result.message, usage: result.usage }, context);
  return { outcome: { id, outcome, ...(differed === undefined ? {} : { differed }) }, actual };
};
