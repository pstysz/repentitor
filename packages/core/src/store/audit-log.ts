import { z } from 'zod';
import { serverTime } from './ids.ts';

export const AUDIT_ACTORS = ['admin', 'budget', 'self', 'trigger'] as const;
export const MAX_ID_LENGTH = 128;
export const ACTION_NAME = /^[a-z][A-Za-z0-9]{1,63}$/;
const DETAILS_KEY = /^[a-z][A-Za-z0-9]{0,63}$/;
const ERROR_CODE = /^[a-z]+(?:-[a-z]+)*$/;

const uid = z.string().min(1).max(MAX_ID_LENGTH);

export const auditDetailsSchema = z.record(z.string().regex(DETAILS_KEY), z.union([uid, z.number()]));

export const auditResultSchema = z.union([z.literal('ok'), z.literal('pending'), z.strictObject({ failed: z.string().regex(ERROR_CODE) })]);

export const auditEntrySchema = z
  .strictObject({
    at: serverTime,
    action: z.string().regex(ACTION_NAME),
    actor: z.enum(AUDIT_ACTORS),
    actorUid: uid.exactOptional(),
    subjectUid: uid.exactOptional(),
    details: auditDetailsSchema,
    result: auditResultSchema,
  })
  .refine((entry) => (entry.actor === 'admin') === (entry.actorUid !== undefined), {
    message: 'actorUid is present only for the admin actor',
    path: ['actorUid'],
  });

export type AuditEntry = z.infer<typeof auditEntrySchema>;
export type AuditResult = z.infer<typeof auditResultSchema>;
