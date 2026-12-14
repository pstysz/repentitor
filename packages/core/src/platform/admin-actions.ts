import { z } from 'zod';
import { SERVICE_STATES } from '../store/platform-config.ts';

export const ADMIN_ACTIONS = ['setRegistration', 'setServiceState'] as const satisfies readonly string[];

export type AdminAction = (typeof ADMIN_ACTIONS)[number];

export const setRegistrationInput = z.strictObject({ state: z.enum(['open', 'closed']) });

export const setServiceStateInput = z.strictObject({ state: z.enum(SERVICE_STATES) });
