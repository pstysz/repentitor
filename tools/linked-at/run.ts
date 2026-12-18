import { sourcePath } from '@repentitor/core/store/paths';
import { type Firestore, Timestamp } from 'firebase-admin/firestore';

export type LinkedAtResult = {
  readonly added: number;
  readonly kept: number;
  readonly skipped: number;
};

type Outcome = keyof LinkedAtResult;

export const runLinkedAt = async (db: Firestore, input: { readonly dryRun: boolean }): Promise<LinkedAtResult> => {
  const counts: Record<Outcome, number> = { added: 0, kept: 0, skipped: 0 };
  const links = await db.collection('docLinks').get();
  for (const link of links.docs) {
    const { uid, sourceId, createdAt } = link.data();
    if (typeof uid !== 'string' || typeof sourceId !== 'string' || !(createdAt instanceof Timestamp)) {
      counts.skipped += 1;
      continue;
    }
    const sourceRef = db.doc(sourcePath(uid, sourceId));
    const outcome = await db.runTransaction(async (tx): Promise<Outcome> => {
      const source = await tx.get(sourceRef);
      if (!source.exists || typeof source.get('docId') !== 'string') return 'skipped';
      if (source.get('linkedAt') !== undefined) return 'kept';
      if (!input.dryRun) tx.update(sourceRef, { linkedAt: createdAt });
      return 'added';
    });
    counts[outcome] += 1;
  }
  return counts;
};
