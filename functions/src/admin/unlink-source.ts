import { type UnlinkSourceInput, unlinkSourceInput } from '@repentitor/core/platform/admin-actions';
import {
  docLinkPath,
  grantPath,
  learnerPath,
  platformConfigPath,
  platformUsagePath,
  sourcePath,
  syncFailurePath,
} from '@repentitor/core/store/paths';
import { modelSettingsOf } from '@repentitor/core/store/platform-config';
import { releaseBatch } from '@repentitor/pipeline/batch';
import type { BatchRecord } from '@repentitor/pipeline/run';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { firestoreGuard } from '../model/guard.ts';
import { setEntry } from '../sync/mirror.ts';
import { type AdminActionDefinition, adminAction } from './action.ts';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export const unlinkSourceDefinition: AdminActionDefinition<UnlinkSourceInput, void> = {
  name: 'unlinkSource',
  input: unlinkSourceInput,
  run: async ({ db, input: { uid, sourceId }, audit }) => {
    const settle = await audit.pending({ subjectUid: uid, details: { sourceId } });
    const stored = (await db.doc(sourcePath(uid, sourceId)).get()).data();
    const batch = isRecord(stored?.batch) ? (stored.batch as BatchRecord) : undefined;
    const guard =
      batch === undefined ? undefined : firestoreGuard({ db, limits: modelSettingsOf((await db.doc(platformConfigPath()).get()).data()).limits });
    await db.runTransaction(async (tx) => {
      const linkRef = db.doc(docLinkPath(sourceId));
      const sourceRef = db.doc(sourcePath(uid, sourceId));
      const [link, source, mirror] = await tx.getAll(linkRef, sourceRef, db.doc(syncFailurePath(uid)));
      const sources = await tx.get(db.collection(`${learnerPath(uid)}/sources`));
      if (link?.exists !== true || link.get('uid') !== uid) throw new HttpsError('not-found', 'LINK_NOT_FOUND');
      const held = source?.get('batch.runId') as unknown;
      if (held !== batch?.runId) throw new HttpsError('aborted', 'SOURCE_CHANGED');
      tx.delete(linkRef);
      tx.delete(sourceRef);
      if (mirror !== undefined) setEntry(tx, mirror, sourceId, undefined);
      if (!sources.docs.some((other) => other.id !== sourceId && typeof other.get('docId') === 'string')) tx.delete(db.doc(grantPath(uid)));
      if (source?.get('sync.deferredAt') !== undefined) {
        tx.update(db.doc(platformUsagePath()), 'current.importPool.waiting', FieldValue.increment(-1));
      }
    });
    if (batch !== undefined && guard !== undefined) await releaseBatch({ sections: {}, batch }, guard, uid);
    await settle('ok');
  },
};

export const unlinkSource = adminAction(unlinkSourceDefinition);
