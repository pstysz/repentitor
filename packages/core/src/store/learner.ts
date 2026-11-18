import { z } from 'zod';
import { LANGUAGE_CODE } from './ids.ts';

export const learnerSchema = z
  .strictObject({
    displayName: z.string(),
    nativeLanguage: z.string().regex(LANGUAGE_CODE),
    level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']),
    interests: z.array(z.string()),
    openReports: z.int().nonnegative(),
    reportSeq: z.int().nonnegative(),
    levelSuggestion: z.unknown().exactOptional(),
  })
  .refine((learner) => learner.openReports <= learner.reportSeq, { path: ['openReports'], message: 'must not exceed reportSeq' });

export type Learner = z.infer<typeof learnerSchema>;
