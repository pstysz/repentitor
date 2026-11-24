import type { ModelPrices } from './prices.ts';

export type Usage = { inputTokens: number; outputTokens: number; cacheWriteTokens: number; cacheReadTokens: number };

const perMillion = 1e6;

const checkPrompt = (prices: ModelPrices, promptTokens: number): void => {
  if (prices.promptTokenLimit !== undefined && promptTokens > prices.promptTokenLimit) {
    throw new Error(`a prompt of ${promptTokens} tokens is above the priced limit of ${prices.promptTokenLimit} tokens`);
  }
};

export function cost(prices: ModelPrices, usage: Usage, batchFactor = 1): number {
  checkPrompt(prices, usage.inputTokens + usage.cacheWriteTokens + usage.cacheReadTokens);
  const total =
    usage.inputTokens * prices.input +
    usage.outputTokens * prices.output +
    usage.cacheWriteTokens * prices.cacheWrite5m +
    usage.cacheReadTokens * prices.cacheRead;
  return (total / perMillion) * batchFactor;
}

export function maxCost(prices: ModelPrices, promptTokens: number, maxTokens: number, batchFactor = 1): number {
  checkPrompt(prices, promptTokens);
  const total = promptTokens * Math.max(prices.input, prices.cacheWrite5m) + maxTokens * prices.output;
  return (total / perMillion) * batchFactor;
}
