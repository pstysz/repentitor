import type { AdminAction } from '@repentitor/core/platform/admin-actions';
import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { type AuditEntry, auditDetailsSchema, auditEntrySchema, auditResultSchema } from '@repentitor/core/store/audit-log';
import { FieldValue, type Firestore, getFirestore, type Transaction } from 'firebase-admin/firestore';
import { type CallableFunction, HttpsError, onCall } from 'firebase-functions/v2/https';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';

export const ADMIN_CALLABLE_OPTIONS = {
  region: FUNCTIONS_REGION,
  timeoutSeconds: 60,
  maxInstances: 2,
  serviceAccount: RUNTIME_ACCOUNT,
  enforceAppCheck: true,
} as const;

type AuditDetails = AuditEntry['details'];
type AuditNote = { subjectUid?: string; details: AuditDetails };
type SettledResult = Exclude<AuditEntry['result'], 'pending'>;

type AdminAudit = {
  inTransaction: (tx: Transaction, note: AuditNote) => void;
  pending: (note: AuditNote) => Promise<(result: SettledResult, details?: AuditDetails) => Promise<void>>;
};

type AdminInput<I> = { safeParse: (data: unknown) => { success: true; data: I } | { success: false } };

type AdminContext<I> = { db: Firestore; input: I; actorUid: string; audit: AdminAudit };

export type AdminActionDefinition<I, O> = {
  name: AdminAction;
  input: AdminInput<I>;
  run: (context: AdminContext<I>) => Promise<O>;
};

export type AdminRequest = { auth?: { uid: string; token: Record<string, unknown> } | undefined; data: unknown };

const codeOf = (error: unknown): string => (error instanceof HttpsError ? error.code : 'internal');

const auditOf = (db: Firestore, name: AdminAction, actorUid: string, open: Set<(code: string) => Promise<void>>): AdminAudit => {
  const entryOf = ({ subjectUid, details }: AuditNote, result: AuditEntry['result']): AuditEntry =>
    auditEntrySchema.parse({
      at: FieldValue.serverTimestamp(),
      action: name,
      actor: 'admin',
      actorUid,
      ...(subjectUid === undefined ? {} : { subjectUid }),
      details,
      result,
    });
  return {
    inTransaction: (tx, note) => {
      tx.create(db.collection('auditLog').doc(), entryOf(note, 'ok'));
    },
    pending: async (note) => {
      const ref = db.collection('auditLog').doc();
      await ref.create(entryOf(note, 'pending'));
      const settle = async (result: SettledResult, details: AuditDetails = {}): Promise<void> => {
        const merged = Object.entries(auditDetailsSchema.parse(details)).map(([key, value]) => [`details.${key}`, value]);
        await ref.update({ result: auditResultSchema.parse(result), ...Object.fromEntries(merged) });
        open.delete(fail);
      };
      const fail = (code: string): Promise<void> => settle({ failed: code });
      open.add(fail);
      return settle;
    },
  };
};

export const createAdminHandler =
  <I, O>({ name, input, run }: AdminActionDefinition<I, O>, { db }: { db: Firestore }): ((request: AdminRequest) => Promise<O>) =>
  async (request) => {
    if (request.auth?.token.admin !== true) throw new HttpsError('permission-denied', 'PERMISSION_DENIED');
    const parsed = input.safeParse(request.data);
    if (!parsed.success) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const open = new Set<(code: string) => Promise<void>>();
    try {
      return await run({ db, input: parsed.data, actorUid: request.auth.uid, audit: auditOf(db, name, request.auth.uid, open) });
    } catch (error) {
      await Promise.allSettled([...open].map((fail) => fail(codeOf(error))));
      throw error;
    }
  };

export const adminAction = <I, O>(definition: AdminActionDefinition<I, O>): CallableFunction<unknown, Promise<O>> => {
  let handler: ReturnType<typeof createAdminHandler<I, O>> | undefined;
  return onCall(ADMIN_CALLABLE_OPTIONS, (request) => {
    handler ??= createAdminHandler(definition, { db: getFirestore() });
    return handler(request);
  });
};
