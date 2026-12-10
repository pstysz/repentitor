import { auditEntrySchema } from '@repentitor/core/store/audit-log';
import {
  collection,
  type Firestore,
  getDocsFromServer,
  limit,
  orderBy,
  type QueryDocumentSnapshot,
  query,
  startAfter,
  type Timestamp,
} from 'firebase/firestore';
import type { AdminPort, AuditRow, Cursor } from './port.ts';

export const AUDIT_PAGE_LENGTH = 50;

function rowOf(snapshot: QueryDocumentSnapshot): AuditRow {
  const { at: _at, ...entry } = auditEntrySchema.parse(snapshot.data());
  return { ...entry, id: snapshot.id, at: (snapshot.get('at') as Timestamp).toMillis() };
}

export function firestoreAdminPort(db: Firestore): AdminPort {
  return {
    auditLog: async (after) => {
      const ordered = [collection(db, 'auditLog'), orderBy('at', 'desc'), limit(AUDIT_PAGE_LENGTH)] as const;
      const snapshot = await getDocsFromServer(after ? query(...ordered, startAfter(after as unknown as QueryDocumentSnapshot)) : query(...ordered));
      const last = snapshot.docs.at(-1);
      return {
        entries: snapshot.docs.map(rowOf),
        next: snapshot.size === AUDIT_PAGE_LENGTH && last ? (last as unknown as Cursor) : null,
      };
    },
  };
}
