import { z } from 'zod';
import { LANGUAGE_CODE } from './ids.ts';
import { fn, learner } from './writer.ts';

export const learnerSchema = z
  .strictObject({
    displayName: learner(z.string()),
    nativeLanguage: learner(z.string().regex(LANGUAGE_CODE)),
    level: learner(z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])),
    interests: learner(z.array(z.string())),
    openReports: learner(z.int().nonnegative()),
    reportSeq: learner(z.int().nonnegative()),
    levelSuggestion: fn(z.unknown().exactOptional()),
  })
  .refine((learner) => learner.openReports <= learner.reportSeq, { path: ['openReports'], message: 'must not exceed reportSeq' });

export type Learner = z.infer<typeof learnerSchema>;
