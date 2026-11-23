import type { RatedOutcome } from '../../packages/core/src/srs/outcome.ts';
import { createScheduler } from '../../packages/core/src/srs/scheduler.ts';

export const NOW = Date.parse('2026-11-17T09:00:00Z');

export const OUTCOMES: readonly RatedOutcome[] = ['correct', 'alt', 'typo', 'hint', 'initials', 'wrong'];

export const scheduler = await createScheduler();
