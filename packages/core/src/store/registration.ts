import { z } from 'zod';
import { type Limits, platformConfigSchema } from './platform-config.ts';
import { type PlatformUsage, platformUsageSchema, utcDay, utcMonth } from './usage.ts';

export const REGISTRATION_REFUSALS = ['switch', 'serviceState', 'close', 'cap'] as const;
export type RegistrationRefusal = (typeof REGISTRATION_REFUSALS)[number];

export type RegistrationLimits = Required<Pick<Limits, 'registrationClose' | 'accountCap'>>;

const registrationLimitsSchema = z.object({
  limits: z.object({ registrationClose: z.number().positive(), accountCap: z.int().positive() }),
});

export const configRefusal = (config: unknown): RegistrationRefusal | RegistrationLimits => {
  if (config === undefined) return 'switch';
  const parsed = platformConfigSchema.safeParse(config);
  if (!parsed.success) return 'serviceState';
  const { serviceState = 'normal', switches } = parsed.data;
  if (switches?.registration !== 'open') return 'switch';
  if (serviceState !== 'normal') return 'serviceState';
  const limits = registrationLimitsSchema.safeParse(config);
  return limits.success ? limits.data.limits : 'close';
};

export const usageRefusal = (usage: PlatformUsage | undefined, limits: RegistrationLimits, now: number): RegistrationRefusal | undefined => {
  if (usage === undefined) return undefined;
  const { current } = usage;
  const spent = current.month === utcMonth(now) ? current.cost : 0;
  if (spent >= limits.registrationClose) return 'close';
  if ((current.signUps?.[utcDay(now)] ?? 0) >= limits.accountCap) return 'cap';
  return undefined;
};

export const registrationRefusal = (config: unknown, usage: unknown, now: number): RegistrationRefusal | undefined => {
  const limits = configRefusal(config);
  if (typeof limits === 'string') return limits;
  if (usage === undefined) return undefined;
  const parsed = platformUsageSchema.safeParse(usage);
  return parsed.success ? usageRefusal(parsed.data, limits, now) : 'close';
};
