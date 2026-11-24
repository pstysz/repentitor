import type { TokenUsage } from '@repentitor/pipeline/client';
import { cost } from '@repentitor/pipeline/cost';
import type { ModelPrices } from '@repentitor/pipeline/prices';
import { describe, expect, test } from 'vitest';
import { changedSectionCost, cold, firstImportCost, warm } from './shapes.ts';

const prices: ModelPrices = { input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1 };

const costOf =
  (batchFactor = 1) =>
  (usage: TokenUsage): number =>
    cost(
      prices,
      { inputTokens: usage.input, outputTokens: usage.output, cacheWriteTokens: usage.cacheWrite, cacheReadTokens: usage.cacheRead },
      batchFactor,
    );

const sectionA: TokenUsage = { input: 1000, output: 2000, cacheWrite: 4000, cacheRead: 0, thinking: 500 };
const sectionB: TokenUsage = { input: 3000, output: 1000, cacheWrite: 0, cacheRead: 4000, thinking: null };

const promptTokens = (usage: TokenUsage): number => usage.input + usage.cacheWrite + usage.cacheRead;

describe('cold', () => {
  test('cold moves the cache read tokens to the cache write and keeps the other fields', () => {
    expect(cold(sectionB)).toStrictEqual({ input: 3000, output: 1000, cacheWrite: 4000, cacheRead: 0, thinking: null });
  });

  test('cold keeps the prompt tokens, the output and the thinking', () => {
    for (const section of [sectionA, sectionB]) {
      const shaped = cold(section);
      expect(promptTokens(shaped)).toBe(promptTokens(section));
      expect(shaped.output).toBe(section.output);
      expect(shaped.thinking).toBe(section.thinking);
    }
  });
});

describe('warm', () => {
  test('warm moves the cache write tokens to the cache read and keeps the other fields', () => {
    expect(warm(sectionA)).toStrictEqual({ input: 1000, output: 2000, cacheWrite: 0, cacheRead: 4000, thinking: 500 });
  });

  test('warm keeps the prompt tokens, the output and the thinking', () => {
    for (const section of [sectionA, sectionB]) {
      const shaped = warm(section);
      expect(promptTokens(shaped)).toBe(promptTokens(section));
      expect(shaped.output).toBe(section.output);
      expect(shaped.thinking).toBe(section.thinking);
    }
  });
});

describe('firstImportCost', () => {
  test('firstImportCost prices the first section cold and the rest warm', () => {
    expect(firstImportCost([sectionA, sectionB], costOf())).toBeCloseTo(0.0484, 10);
  });

  test('firstImportCost applies the batch factor of the passed-in cost function', () => {
    expect(firstImportCost([sectionA, sectionB], costOf(0.5))).toBeCloseTo(0.0242, 10);
  });

  test('firstImportCost ignores the measured cache split of each section', () => {
    expect(firstImportCost([sectionB, sectionA], costOf())).toBeCloseTo(0.0484, 10);
  });

  test('firstImportCost throws on an empty list', () => {
    expect(() => firstImportCost([], costOf())).toThrow();
  });
});

describe('changedSectionCost', () => {
  test('changedSectionCost prices the section cold', () => {
    expect(changedSectionCost(sectionB, costOf())).toBeCloseTo(0.026, 10);
  });
});
