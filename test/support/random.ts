export type Random = () => number;

export { mulberry32 as seeded } from '../../packages/core/src/hint/ladder.ts';

export const intIn = (random: Random, min: number, max: number): number => min + Math.floor(random() * (max - min + 1));

export const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;

export const chance = (random: Random, p: number): boolean => random() < p;
