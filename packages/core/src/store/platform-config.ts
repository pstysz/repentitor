import { z } from 'zod';
import { fn } from './writer.ts';

export const REGISTRATION_CLOSED = 'REGISTRATION_CLOSED';

export const platformConfigSchema = z.object({
  serviceState: fn(z.enum(['normal', 'maintenance', 'hardStop']).exactOptional()),
  switches: fn(z.object({ registration: z.enum(['open', 'closed']).exactOptional() }).exactOptional()),
});

export type PlatformConfig = z.infer<typeof platformConfigSchema>;

export const serviceStateOf = (data: unknown): NonNullable<PlatformConfig['serviceState']> => {
  if (data === undefined) return 'normal';
  const config = platformConfigSchema.safeParse(data);
  return config.success ? (config.data.serviceState ?? 'normal') : 'hardStop';
};

export const admitsSignUp = (data: unknown): boolean => {
  const config = platformConfigSchema.safeParse(data);
  if (!config.success) return false;
  const { serviceState = 'normal', switches } = config.data;
  return serviceState === 'normal' && switches?.registration === 'open';
};
