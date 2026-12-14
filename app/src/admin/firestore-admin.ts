import type { AdminAction } from '@repentitor/core/platform/admin-actions';
import { auditEntrySchema } from '@repentitor/core/store/audit-log';
import { platformConfigPath, platformDayPath, platformUsagePath } from '@repentitor/core/store/paths';
import { platformDaySchema } from '@repentitor/core/store/platform-day';
import { registrationRefusal } from '@repentitor/core/store/registration';
import {
  collection,
  doc,
  type Firestore,
  getDocFromServer,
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

type AdminCall = (name: AdminAction, data: unknown) => Promise<unknown>;

export function firestoreAdminPort(db: Firestore, call: AdminCall): AdminPort {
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
    registration: async () => {
      const [config, usage] = await Promise.all([getDocFromServer(doc(db, platformConfigPath())), getDocFromServer(doc(db, platformUsagePath()))]);
      return {
        state: config.get('switches.registration') === 'open' ? 'open' : 'closed',
        refusal: registrationRefusal(config.data(), usage.data(), Date.now()),
      };
    },
    setRegistration: async (state) => {
      await call('setRegistration', { state });
    },
    platformDays: async (days) => {
      const snapshots = await Promise.all(days.map((day) => getDocFromServer(doc(db, platformDayPath(day)))));
      return snapshots.flatMap((snapshot, index) =>
        snapshot.exists() ? [{ ...platformDaySchema.parse(snapshot.data()), day: days[index] as string }] : [],
      );
    },
  };
}
