import { z } from 'zod';

export const FUNCTIONS_REGION = 'europe-west4';
export const CLIENT_ERROR_CALLABLE = 'clientError';

export const clientErrorSchema = z.strictObject({
  name: z.string().max(100),
  frames: z.array(z.string().max(500)).max(50),
  route: z.string().max(200),
  version: z.string().max(32),
});

export type ClientErrorPayload = z.infer<typeof clientErrorSchema>;
