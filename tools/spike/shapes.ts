import type { TokenUsage } from '@repentitor/pipeline/client';

export const cold = (usage: TokenUsage): TokenUsage => ({ ...usage, cacheWrite: usage.cacheWrite + usage.cacheRead, cacheRead: 0 });

export const warm = (usage: TokenUsage): TokenUsage => ({ ...usage, cacheRead: usage.cacheWrite + usage.cacheRead, cacheWrite: 0 });

export function firstImportCost(sections: readonly TokenUsage[], cost: (usage: TokenUsage) => number): number {
  const [first, ...rest] = sections;
  if (first === undefined) throw new Error('a first import needs at least one section');
  return rest.reduce((sum, section) => sum + cost(warm(section)), cost(cold(first)));
}

export const changedSectionCost = (section: TokenUsage, cost: (usage: TokenUsage) => number): number => cost(cold(section));
