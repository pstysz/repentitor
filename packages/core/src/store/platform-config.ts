import { z } from 'zod';
import { fn } from './writer.ts';

export const REGISTRATION_CLOSED = 'REGISTRATION_CLOSED';

export const SERVICE_STATES = ['normal', 'maintenance', 'hardStop'] as const;

export const MODEL_FEATURES = ['on', 'off'] as const;
export type ModelFeatures = (typeof MODEL_FEATURES)[number];

export const platformConfigSchema = z.object({
  serviceState: fn(z.enum(SERVICE_STATES).exactOptional()),
  switches: fn(
    z.object({ registration: z.enum(['open', 'closed']).exactOptional(), modelFeatures: z.enum(MODEL_FEATURES).exactOptional() }).exactOptional(),
  ),
  policyVersion: fn(z.string().exactOptional()),
  termsVersion: fn(z.string().exactOptional()),
});

export type PlatformConfig = z.infer<typeof platformConfigSchema>;

export type LegalVersions = { policyVersion: string; termsVersion: string };

export const legalVersionsOf = (data: unknown): LegalVersions | undefined => {
  const config = platformConfigSchema.safeParse(data);
  if (!config.success) return undefined;
  const { policyVersion, termsVersion } = config.data;
  return policyVersion === undefined || termsVersion === undefined ? undefined : { policyVersion, termsVersion };
};

export const consentKeyOf = ({ policyVersion, termsVersion }: LegalVersions): string => `${policyVersion}_${termsVersion}`;

export const INTERACTIVE_TASK_CLASSES = ['hint', 'check', 'explain', 'word', 'sentences', 'level'] as const;
export type InteractiveTaskClass = (typeof INTERACTIVE_TASK_CLASSES)[number];

export const CALL_TASK_CLASSES = [...INTERACTIVE_TASK_CLASSES, 'report'] as const;
export type CallTaskClass = (typeof CALL_TASK_CLASSES)[number];

export const TASK_CLASSES = [...CALL_TASK_CLASSES, 'lesson'] as const;
export type TaskClass = (typeof TASK_CLASSES)[number];

const price = z.number().nonnegative();

const modelPricesSchema = z.object({
  input: price,
  output: price,
  cacheWrite5m: price,
  cacheRead: price,
  promptTokenLimit: z.int().positive().exactOptional(),
});

const limitsSchema = z.object({
  dailyRequests: z.int().positive(),
  monthCost: z.number().positive(),
  burstPerMinute: z.int().positive(),
  weekOneCost: z.number().positive(),
  weekOneDays: z.int().positive(),
  learnerShare: z.number().positive(),
  callTimeoutMs: z.int().positive(),
  inactiveDays: z.int().positive().exactOptional(),
  registrationClose: z.number().positive().exactOptional(),
  accountCap: z.int().positive().exactOptional(),
  importPool: z.number().positive().exactOptional(),
  lessonRegeneration: z.int().positive().exactOptional(),
  budgetMaintenance: z.number().positive().exactOptional(),
  budgetHardStop: z.number().positive().exactOptional(),
  healthRetentionDays: z.int().positive().exactOptional(),
});

export const limitOverrideSchema = z.strictObject({
  dailyRequests: limitsSchema.shape.dailyRequests.exactOptional(),
  monthCost: limitsSchema.shape.monthCost.exactOptional(),
  weekOneCost: limitsSchema.shape.weekOneCost.exactOptional(),
});

const taskClassSettingsSchema = z.object({
  model: z.string().min(1),
  effort: z.enum(['low', 'medium', 'high']),
  maxTokens: z.int().positive(),
});

export const modelSettingsSchema = z.object({
  prices: fn(z.record(z.string(), modelPricesSchema)),
  batchFactor: fn(z.number().positive().max(1)),
  limits: fn(limitsSchema),
  taskClasses: fn(
    z.object(Object.fromEntries(TASK_CLASSES.map((name) => [name, taskClassSettingsSchema])) as Record<TaskClass, typeof taskClassSettingsSchema>),
  ),
});

export type ModelPricesConfig = z.infer<typeof modelPricesSchema>;
export type Limits = z.infer<typeof limitsSchema>;
export type LimitOverride = z.infer<typeof limitOverrideSchema>;
export type TaskClassSettings = z.infer<typeof taskClassSettingsSchema>;
export type ModelSettings = z.infer<typeof modelSettingsSchema>;

export const modelSettingsOf = (data: unknown): ModelSettings => {
  const settings = modelSettingsSchema.safeParse(data);
  if (!settings.success) throw new Error('platform/config has no model settings');
  return settings.data;
};

const inactiveDaysSchema = z.object({ limits: z.object({ inactiveDays: limitsSchema.shape.inactiveDays }) });

export const inactiveDaysOf = (data: unknown): number | undefined => {
  const config = inactiveDaysSchema.safeParse(data);
  return config.success ? config.data.limits.inactiveDays : undefined;
};

const healthRetentionDaysSchema = z.object({ limits: z.object({ healthRetentionDays: limitsSchema.shape.healthRetentionDays }) });

export const healthRetentionDaysOf = (data: unknown): number | undefined => {
  const config = healthRetentionDaysSchema.safeParse(data);
  return config.success ? config.data.limits.healthRetentionDays : undefined;
};

const budgetThresholdsSchema = z.object({
  limits: z.object({ budgetMaintenance: limitsSchema.shape.budgetMaintenance, budgetHardStop: limitsSchema.shape.budgetHardStop }),
});

export type BudgetThresholds = { maintenance: number; hardStop: number };

export const budgetThresholdsOf = (data: unknown): BudgetThresholds | undefined => {
  const config = budgetThresholdsSchema.safeParse(data);
  if (!config.success) return undefined;
  const { budgetMaintenance, budgetHardStop } = config.data.limits;
  return budgetMaintenance === undefined || budgetHardStop === undefined ? undefined : { maintenance: budgetMaintenance, hardStop: budgetHardStop };
};

export const serviceStateOf = (data: unknown): NonNullable<PlatformConfig['serviceState']> => {
  if (data === undefined) return 'normal';
  const config = platformConfigSchema.safeParse(data);
  return config.success ? (config.data.serviceState ?? 'normal') : 'hardStop';
};

export const modelFeaturesOf = (data: unknown): ModelFeatures => {
  if (data === undefined) return 'on';
  const config = platformConfigSchema.safeParse(data);
  return config.success ? (config.data.switches?.modelFeatures ?? 'on') : 'off';
};
