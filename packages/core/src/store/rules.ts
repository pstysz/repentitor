import type { z } from 'zod';
import { accountSchema, PUSH_TOKEN_CAP, PUSH_TOKEN_MAX } from './account.ts';
import { MONTH_KEY } from './ids.ts';
import { cefrLevel, INTEREST_CAP, INTEREST_MAX, learnerSchema, NATIVE_LANGUAGE_MAX } from './learner.ts';
import { progressSchema } from './progress.ts';
import { removedSchema } from './removed.ts';
import { OPEN_REPORT_CAP, REPORT_TEXT_MAX, reportSchema } from './report.ts';
import { reviewLogDaySchema } from './review-log.ts';
import { statsMonthSchema, statsSummarySchema } from './stats.ts';
import { ACCEPTED_SCHEMA_VERSIONS } from './version.ts';
import { wordPageSchema } from './words.ts';
import { learnerFields } from './writer.ts';

const documents: [string, z.ZodObject][] = [
  ['progress', progressSchema],
  ['removed', removedSchema],
  ['words', wordPageSchema],
  ['statsMonth', statsMonthSchema],
  ['statsSummary', statsSummarySchema],
  ['reviewLog', reviewLogDaySchema],
  ['account', accountSchema],
  ['learner', learnerSchema],
  ['report', reportSchema],
];

const requiredFields = (schema: z.ZodObject): string[] =>
  Object.entries(schema.shape)
    .filter(([, field]) => field._zod.optin !== 'optional')
    .map(([key]) => key);

export type RuleConstants = {
  fields: Record<string, string[]>;
  lists: Record<string, string[] | number[]>;
  scalars: Record<string, number>;
  patterns: Record<string, string>;
};

export const ruleConstants = (): RuleConstants => ({
  fields: Object.fromEntries(documents.map(([name, schema]) => [name, Object.keys(schema.shape)])),
  lists: {
    ...Object.fromEntries(
      documents.flatMap(([name, schema]) => [
        [`${name}:learner`, learnerFields(schema)],
        [`${name}:required`, requiredFields(schema)],
      ]),
    ),
    schemaVersions: ACCEPTED_SCHEMA_VERSIONS,
    cefrLevels: cefrLevel.options,
  },
  scalars: {
    pushTokenCap: PUSH_TOKEN_CAP,
    pushTokenMax: PUSH_TOKEN_MAX,
    openReportCap: OPEN_REPORT_CAP,
    nativeLanguageMax: NATIVE_LANGUAGE_MAX,
    interestCap: INTEREST_CAP,
    interestMax: INTEREST_MAX,
    ...Object.fromEntries(Object.entries(REPORT_TEXT_MAX).map(([field, max]) => [`reportMax.${field}`, max])),
  },
  patterns: { monthKey: MONTH_KEY.source },
});
