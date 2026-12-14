import { z } from 'zod';

export const ADMIN_ACTIONS = ['setRegistration'] as const satisfies readonly string[];

export type AdminAction = (typeof ADMIN_ACTIONS)[number];

export const setRegistrationInput = z.strictObject({ state: z.enum(['open', 'closed']) });
