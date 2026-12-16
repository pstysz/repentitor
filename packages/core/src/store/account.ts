import { z } from 'zod';
import { CONSENT_KEY, epochMs, LANGUAGE_CODE, serverTime } from './ids.ts';
import { maxUnits } from './report.ts';
import { fn, learner } from './writer.ts';

export const PUSH_TOKEN_CAP = 20;
export const PUSH_TOKEN_MAX = 32;

const isTimeZone = (timeZone: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
};

export const accountSchema = z.strictObject({
  uiLanguage: learner(z.string().regex(LANGUAGE_CODE).exactOptional()),
  timezone: learner(
    z
      .string()
      .regex(/^[A-Za-z][A-Za-z0-9_+\-/]*$/)
      .refine(isTimeZone, 'must be an IANA time zone'),
  ),
  reminders: learner(
    z.strictObject({
      on: z.boolean(),
      time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
      days: z.array(z.int().min(1).max(7)).refine((days) => new Set(days).size === days.length, 'must be unique'),
      language: z.string().regex(LANGUAGE_CODE).exactOptional(),
      nextAt: epochMs.exactOptional(),
    }),
  ),
  pushTokens: learner(z.array(z.string().check(maxUnits(PUSH_TOKEN_MAX))).max(PUSH_TOKEN_CAP)),
  consents: fn(z.record(z.string().regex(CONSENT_KEY), z.strictObject({ acceptedAt: serverTime })).exactOptional()),
});

export type Account = z.infer<typeof accountSchema>;
