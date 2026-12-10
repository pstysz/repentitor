import { learnerPath } from '@repentitor/core/store/paths';
import { FieldPath, FieldValue, type Firestore } from 'firebase-admin/firestore';
import { emptyRestoreBalance, planDoc, planRestore, type RestoreBalance, refusalOf, type Tree } from './merge.ts';

const COLLECTIONS = ['lessons', 'progress', 'removed', 'words', 'stats', 'reviewLog', 'sources'];

export type RestoreResult = { readonly refusal: string | null; readonly balance: RestoreBalance; readonly written: number };

const refused = (refusal: string): RestoreResult => ({ refusal, balance: emptyRestoreBalance(), written: 0 });

const treeOf = (docs: readonly { ref: { path: string }; data: () => Record<string, unknown> | undefined }[]): Tree =>
  Object.fromEntries(
    docs.flatMap((doc) => {
      const data = doc.data();
      return data === undefined ? [] : [[doc.ref.path, data] as const];
    }),
  );

const readRecovered = async (db: Firestore, uid: string): Promise<Tree> => {
  const snapshots = await Promise.all(COLLECTIONS.map((name) => db.collection(`${learnerPath(uid)}/${name}`).get()));
  return treeOf(snapshots.flatMap(({ docs }) => docs));
};

const readLive = async (db: Firestore, uid: string, recovered: Tree): Promise<Tree> => {
  const paths = Object.keys(recovered);
  const [documents, sources] = await Promise.all([
    paths.length === 0 ? [] : db.getAll(...paths.map((path) => db.doc(path))),
    db.collection(`${learnerPath(uid)}/sources`).get(),
  ]);
  return { ...treeOf(documents), ...treeOf(sources.docs) };
};

const isSource = (path: string): boolean => path.split('/')[2] === 'sources';

const writeDoc = async (db: Firestore, uid: string, path: string, recovered: Tree): Promise<boolean> => {
  const ref = db.doc(path);
  return db.runTransaction(async (transaction) => {
    const stored = await transaction.get(ref);
    const sources = isSource(path) ? await transaction.get(db.collection(`${learnerPath(uid)}/sources`)) : undefined;
    const write = planDoc(path, stored.data(), recovered[path] ?? {}, {
      serverTime: FieldValue.serverTimestamp(),
      liveSources: sources === undefined ? {} : treeOf(sources.docs),
      balance: emptyRestoreBalance(),
    });
    if (write === null) return false;
    if ('create' in write) {
      transaction.set(ref, write.create);
      return true;
    }
    const [[first = [], firstValue] = [], ...rest] = write.update;
    transaction.update(ref, new FieldPath(...first), firstValue, ...rest.flatMap(([segments, value]) => [new FieldPath(...segments), value]));
    return true;
  });
};

export const runRestore = async (
  live: Firestore,
  recoveredDb: Firestore,
  input: { readonly uid: string; readonly from: string; readonly dryRun: boolean },
): Promise<RestoreResult> => {
  const { uid, from, dryRun } = input;
  const refusal = refusalOf(from);
  if (refusal !== null) return refused(refusal);
  const profile = learnerPath(uid);
  if (!(await live.doc(profile).get()).exists) return refused(`${profile}: no live document, the restore never brings back a deleted account`);
  const recovered = await readRecovered(recoveredDb, uid);
  const { writes, balance } = planRestore({ uid, serverTime: FieldValue.serverTimestamp(), live: await readLive(live, uid, recovered), recovered });
  if (dryRun) return { refusal: null, balance, written: 0 };
  let written = 0;
  for (const { path } of writes) if (await writeDoc(live, uid, path, recovered)) written++;
  return { refusal: null, balance, written };
};
