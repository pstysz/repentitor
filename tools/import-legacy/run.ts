import { createScheduler } from '@repentitor/core/srs/scheduler';
import { accountSchema } from '@repentitor/core/store/account';
import { accountPath, docLinkPath, learnerPath, sourcePath } from '@repentitor/core/store/paths';
import type { SectionState, SourceState } from '@repentitor/pipeline/run';
import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { docFailures, type ImportDoc, type ImportReport, mapExport, mapOf } from './map.ts';
import { addBalance, emptyBalance, type MergeBalance, mergeDoc } from './merge.ts';
import { mergeStates, refusalOf, type SeedCondition, type SeedInput, type SeedPlan, seedCondition, seedState } from './seed.ts';

const timeZoneOf = async (db: Firestore, uid: string): Promise<string> => {
  const path = accountPath(uid);
  const account = await db.doc(path).get();
  if (!account.exists) throw new Error(`${path}: no account document, the import needs its timezone`);
  const timeZone = accountSchema.shape.timezone.safeParse(account.get('timezone'));
  if (!timeZone.success) throw new Error(`${path}: the timezone is not an IANA time zone`);
  return timeZone.data;
};

type SourceReport = {
  readonly key: string;
  readonly condition: SeedCondition;
  readonly states: Readonly<Record<string, SectionState>>;
  readonly withoutHash: readonly string[];
  readonly refusal: string | null;
  readonly written: boolean;
};

type RunReport = ImportReport & { readonly merge?: MergeBalance; readonly source?: SourceReport };

const readSeedTarget = async (
  db: Firestore,
  transaction: Transaction,
  uid: string,
  key: string,
): Promise<{ stored: SourceState | undefined; refusal: string | null }> => {
  const [source, docLink, sources] = await Promise.all([
    transaction.get(db.doc(sourcePath(uid, key))),
    transaction.get(db.doc(docLinkPath(key))),
    transaction.get(db.collection(`${learnerPath(uid)}/sources`)),
  ]);
  const data = source.data();
  return {
    stored: data === undefined ? undefined : { sections: mapOf<SectionState>(data.sections) },
    refusal: refusalOf({ uid, key, stored: data, docLinkExists: docLink.exists, sourceIds: sources.docs.map(({ id }) => id) }),
  };
};

const planSeed = async (
  db: Firestore,
  uid: string,
  data: unknown,
  source: SeedInput,
): Promise<{ key: string; plan: SeedPlan; report: Omit<SourceReport, 'written'> }> => {
  const plan = await seedState(source.doc, data);
  const { refusal } = await db.runTransaction((transaction) => readSeedTarget(db, transaction, uid, source.key), { readOnly: true });
  return {
    key: source.key,
    plan,
    report: {
      key: docLinkPath(source.key),
      condition: seedCondition(data, source.modifiedTime),
      states: plan.state.sections,
      withoutHash: plan.withoutHash,
      refusal,
    },
  };
};

const writeSource = async (db: Firestore, uid: string, key: string, planned: SourceState): Promise<void> => {
  await db.runTransaction(async (transaction) => {
    const { stored, refusal } = await readSeedTarget(db, transaction, uid, key);
    if (refusal !== null) throw new Error(refusal);
    transaction.set(db.doc(sourcePath(uid, key)), mergeStates(planned, stored), { merge: true });
  });
};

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
  input: { readonly uid: string; readonly data: unknown; readonly dryRun: boolean; readonly source?: SeedInput },
): Promise<{ readonly report: RunReport; readonly written: number }> => {
  const { docs, report } = mapExport({
    uid: input.uid,
    data: input.data,
    timeZone: await timeZoneOf(db, input.uid),
    scheduler: await createScheduler(),
    serverTime: FieldValue.serverTimestamp(),
  });
  const seed = input.source === undefined ? undefined : await planSeed(db, input.uid, input.data, input.source);
  const withSource = (base: RunReport, written = false): RunReport => (seed === undefined ? base : { ...base, source: { ...seed.report, written } });
  if (Object.keys(report.failures).length > 0) return { report: withSource(report), written: 0 };
  const merged = withCheck(report, await mergeCheck(db, docs));
  const blocked = seed !== undefined && (!seed.report.condition.holds || seed.report.refusal !== null);
  if (input.dryRun || blocked || Object.keys(merged.failures).length > 0) return { report: withSource(merged), written: 0 };
  if (seed !== undefined) await writeSource(db, input.uid, seed.key, seed.plan.state);
  for (const doc of docs) await writeMerged(db, doc);
  return { report: withSource(merged, seed !== undefined), written: docs.length };
};
