import { createScheduler } from '@repentitor/core/srs/scheduler';
import { accountSchema } from '@repentitor/core/store/account';
import { accountPath } from '@repentitor/core/store/paths';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { docFailures, type ImportDoc, type ImportReport, mapExport } from './map.ts';
import { addBalance, emptyBalance, type MergeBalance, mergeDoc } from './merge.ts';

const timeZoneOf = async (db: Firestore, uid: string): Promise<string> => {
  const path = accountPath(uid);
  const account = await db.doc(path).get();
  if (!account.exists) throw new Error(`${path}: no account document, the import needs its timezone`);
  const timeZone = accountSchema.shape.timezone.safeParse(account.get('timezone'));
  if (!timeZone.success) throw new Error(`${path}: the timezone is not an IANA time zone`);
  return timeZone.data;
};

type RunReport = ImportReport & { readonly merge?: MergeBalance };

const mergeCheck = async (db: Firestore, docs: readonly ImportDoc[]): Promise<{ failures: Record<string, number>; merge: MergeBalance }> => {
  const snapshots = docs.length === 0 ? [] : await db.getAll(...docs.map(({ path }) => db.doc(path)));
  const failures: Record<string, number> = {};
  const merge = emptyBalance();
  docs.forEach((doc, index) => {
    const stored = snapshots[index]?.data();
    const merged = mergeDoc(doc, stored);
    addBalance(merge, doc, stored, merged);
    for (const kind of docFailures(merged)) failures[kind] = (failures[kind] ?? 0) + 1;
  });
  return { failures, merge };
};

const withCheck = (report: ImportReport, check: { failures: Record<string, number>; merge: MergeBalance }): RunReport => {
  const all: Record<string, number> = { ...report.failures };
  for (const [kind, count] of Object.entries(check.failures)) all[kind] = (all[kind] ?? 0) + count;
  return { ...report, failures: Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1))), merge: check.merge };
};

const writeMerged = async (db: Firestore, doc: ImportDoc): Promise<void> => {
  const ref = db.doc(doc.path);
  await db.runTransaction(async (transaction) => {
    const merged = mergeDoc(doc, (await transaction.get(ref)).data());
    if (docFailures(merged).length > 0) throw new Error(`${doc.path}: the merged document fails its schema`);
    transaction.set(ref, merged.data);
  });
};

export const runImport = async (
  db: Firestore,
  input: { readonly uid: string; readonly data: unknown; readonly dryRun: boolean },
): Promise<{ readonly report: RunReport; readonly written: number }> => {
  const { docs, report } = mapExport({
    uid: input.uid,
    data: input.data,
    timeZone: await timeZoneOf(db, input.uid),
    scheduler: await createScheduler(),
    serverTime: FieldValue.serverTimestamp(),
  });
  if (Object.keys(report.failures).length > 0) return { report, written: 0 };
  const merged = withCheck(report, await mergeCheck(db, docs));
  if (input.dryRun || Object.keys(merged.failures).length > 0) return { report: merged, written: 0 };
  for (const doc of docs) await writeMerged(db, doc);
  return { report: merged, written: docs.length };
};
