import { expect, test } from 'vitest';
import { cost, maxCost } from './cost.ts';
import type { ModelPrices } from './prices.ts';

const prices: ModelPrices = { input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1 };
const usage = { inputTokens: 1000, outputTokens: 2000, cacheWriteTokens: 4000, cacheReadTokens: 10000 };

test('cost matches a hand-computed case', () => {
  expect(cost(prices, usage)).toBeCloseTo(0.033, 10);
});

test('cost applies the batch factor to every count', () => {
  expect(cost(prices, usage, 0.5)).toBeCloseTo(0.0165, 10);
});

test('maxCost prices the prompt at the cache write price', () => {
  expect(maxCost(prices, 5000, 16000)).toBeCloseTo(0.1725, 10);
  expect(maxCost(prices, 5000, 16000, 0.5)).toBeCloseTo(0.08625, 10);
});

test('maxCost uses the input price when it is higher', () => {
  expect(maxCost({ ...prices, cacheWrite5m: 1 }, 5000, 16000)).toBeCloseTo((5000 * 2) / 1e6 + 0.16, 10);
});

test('cost and maxCost throw above the prompt token limit', () => {
  const limited = { ...prices, promptTokenLimit: 100000 };
  expect(() => maxCost(limited, 100001, 16000)).toThrow('100000');
  expect(() => cost(limited, { inputTokens: 1, outputTokens: 0, cacheWriteTokens: 50000, cacheReadTokens: 50000 })).toThrow('100000');
  expect(maxCost(limited, 100000, 0)).toBeCloseTo(0.25, 10);
  expect(cost(limited, { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 50000, cacheReadTokens: 50000 })).toBeCloseTo(0.13, 10);
});
