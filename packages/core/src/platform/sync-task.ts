import { z } from 'zod';

export const syncTaskSchema = z.strictObject({
  uid: z.string().min(1),
  sourceId: z.string().min(1),
  trigger: z.enum(['schedule', 'link', 'refresh']),
});

export type SyncTask = z.infer<typeof syncTaskSchema>;
