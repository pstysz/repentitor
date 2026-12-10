import { z } from 'zod';
import { epochMs } from './ids.ts';

export const platformHealthSchema = z.looseObject({ dailySumAt: epochMs.exactOptional() });
