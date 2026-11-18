import { createScheduler } from '@repentitor/core/srs/scheduler';
import { accountSchema } from '@repentitor/core/store/account';
import { accountPath } from '@repentitor/core/store/paths';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { type ImportReport, mapExport } from './map.ts';

const BATCH_LIMIT = 500;

const timeZoneOf = async (db: Firestore, uid: string): Promise<string> => {
  const path = accountPath(uid);
  const account = await db.doc(path).get();
  if (!account.exists) throw new Error(`${path}: no account document, the import needs its timezone`);
  const timeZone = accountSchema.shape.timezone.safeParse(account.get('timezone'));
  if (!timeZone.success) throw new Error(`${path}: the timezone is not an IANA time zone`);
  return timeZone.data;
};

export const runImport = async (
  db: Firestore,
  input: { readonly uid: string; readonly data: unknown; readonly dryRun: boolean },
): Promise<{ readonly report: ImportReport; readonly written: number }> => {
  const { docs, report } = mapExport({
    uid: input.uid,
    data: input.data,
    timeZone: await timeZoneOf(db, input.uid),
    scheduler: await createScheduler(),
    serverTime: FieldValue.serverTimestamp(),
  });
  if (input.dryRun || Object.keys(report.failures).length > 0) return { report, written: 0 };
  for (let start = 0; start < docs.length; start += BATCH_LIMIT) {
    const batch = db.batch();
    for (const { path, data } of docs.slice(start, start + BATCH_LIMIT)) batch.set(db.doc(path), data);
    await batch.commit();
  }
  return { report, written: docs.length };
};
