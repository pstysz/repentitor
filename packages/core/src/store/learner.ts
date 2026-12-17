import { z } from 'zod';
import { LANGUAGE_CODE, serverTime } from './ids.ts';
import { maxUnits } from './report.ts';
import { fn, learner } from './writer.ts';

export const NATIVE_LANGUAGE_MAX = 35;
export const INTEREST_CAP = 20;
export const INTEREST_MAX = 50;

export const cefrLevel = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);

export type CefrLevel = z.infer<typeof cefrLevel>;

export const levelSuggestionDocSchema = z.strictObject({ level: cefrLevel, reason: z.string(), at: serverTime });

export const learnerSchema = z
  .strictObject({
    displayName: learner(z.string()),
    nativeLanguage: learner(z.string().check(maxUnits(NATIVE_LANGUAGE_MAX)).regex(LANGUAGE_CODE)),
    level: learner(cefrLevel),
    interests: learner(z.array(z.string().check(maxUnits(INTEREST_MAX))).max(INTEREST_CAP)),
    openReports: learner(z.int().nonnegative()),
    reportSeq: learner(z.int().nonnegative()),
    answeredReports: fn(z.int().nonnegative().exactOptional()),
    levelSuggestion: fn(levelSuggestionDocSchema.exactOptional()),
  })
  .refine((learner) => learner.openReports <= learner.reportSeq, { path: ['openReports'], message: 'must not exceed reportSeq' });

export type Learner = z.infer<typeof learnerSchema>;

export const profileOf = (data: Record<string, unknown> | undefined) => {
  const native = learnerSchema.shape.nativeLanguage.safeParse(data?.nativeLanguage);
  const level = learnerSchema.shape.level.safeParse(data?.level);
  return native.success && level.success ? { nativeLanguage: native.data, level: level.data } : undefined;
};
