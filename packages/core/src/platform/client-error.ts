import { z } from 'zod';

export const FUNCTIONS_REGION = 'europe-west4';
export const TASK_QUEUE_REGION = 'europe-west1';
export const CLIENT_ERROR_CALLABLE = 'clientError';

export const MAX_NAME_LENGTH = 100;
export const MAX_FRAMES = 50;
export const MAX_FRAME_LENGTH = 500;
export const MAX_ROUTE_LENGTH = 200;
export const MAX_VERSION_LENGTH = 32;

export const clientErrorSchema = z.strictObject({
  name: z.string().max(MAX_NAME_LENGTH),
  frames: z.array(z.string().max(MAX_FRAME_LENGTH)).max(MAX_FRAMES),
  route: z.string().max(MAX_ROUTE_LENGTH),
  version: z.string().max(MAX_VERSION_LENGTH),
});

export type ClientErrorPayload = z.infer<typeof clientErrorSchema>;
