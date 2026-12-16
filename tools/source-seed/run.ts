import { docLinkKey } from '@repentitor/core/store/ids';
import { docLinkPath, learnerPath, sourcePath } from '@repentitor/core/store/paths';
import type { SectionState } from '@repentitor/pipeline/run';
import { FieldPath, type Firestore } from 'firebase-admin/firestore';
import { missingStates, refusalOf, seedStates } from './seed.ts';

export type SeedResult = {
  readonly refusal: string | null;
  readonly source: string;
  readonly docLink: string;
  readonly lessonIds: readonly string[];
  readonly planned: Readonly<Record<string, SectionState>>;
  readonly added: readonly string[];
  readonly kept: readonly string[];
  readonly written: boolean;
};

export const runSeed = async (
  db: Firestore,
  input: { readonly uid: string; readonly docId: string; readonly dryRun: boolean },
): Promise<SeedResult> => {
  const { uid, docId, dryRun } = input;
  const key = await docLinkKey(docId);
  const source = sourcePath(uid, key);
  const docLink = docLinkPath(key);
  const lessonIds = (
    await db
      .collection(`${learnerPath(uid)}/lessons`)
      .select()
      .get()
  ).docs.map(({ id }) => id);
  const planned = seedStates(lessonIds);
  const sourceRef = db.doc(source);
  return db.runTransaction(async (tx) => {
    const [stored, link] = await tx.getAll(sourceRef, db.doc(docLink));
    const sources = await tx.get(db.collection(`${learnerPath(uid)}/sources`));
    const refusal = refusalOf({
      uid,
      key,
      stored: stored?.data(),
      docLinkExists: link?.exists === true,
      sourceIds: sources.docs.map(({ id }) => id),
    });
    const base = { source, docLink, lessonIds, planned };
    if (refusal !== null) return { ...base, refusal, added: [], kept: [], written: false };
    const storedSections: Record<string, SectionState> | undefined = stored?.get('sections');
    const added = Object.keys(missingStates(planned, storedSections));
    const kept = lessonIds.filter((id) => !added.includes(id));
    const result = { ...base, refusal, added, kept };
    if (dryRun) return { ...result, written: false };
    if (stored?.exists !== true) {
      tx.create(sourceRef, { sections: planned });
      return { ...result, written: true };
    }
    const [first, ...rest] = added;
    if (first === undefined) return { ...result, written: false };
    tx.update(sourceRef, new FieldPath('sections', first), planned[first], ...rest.flatMap((id) => [new FieldPath('sections', id), planned[id]]));
    return { ...result, written: true };
  });
};
