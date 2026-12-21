import { grantPath } from '@repentitor/core/store/paths';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { Kms } from './kms.ts';
import type { OAuth } from './oauth.ts';

export const writeGrant = async (db: Firestore, kms: Kms, uid: string, refreshToken: string): Promise<void> => {
  await db.doc(grantPath(uid)).set({ token: await kms.encrypt(refreshToken), createdAt: FieldValue.serverTimestamp() });
};

export const grantToken = async (
  { db, kms, oauth }: { db: Firestore; kms: Kms; oauth: OAuth },
  uid: string,
): Promise<string | 'none' | 'refused'> => {
  const ref = db.doc(grantPath(uid));
  const snapshot = await ref.get();
  const stored = snapshot.get('token');
  if (typeof stored !== 'string' || snapshot.updateTime === undefined) return 'none';
  const access = await oauth.refresh(await kms.decrypt(stored));
  if (access === 'refused') {
    await ref.delete({ lastUpdateTime: snapshot.updateTime }).catch((error: unknown) => {
      const code = (error as { code?: unknown } | null)?.code;
      if (code !== 5 && code !== 9) throw error;
    });
  }
  return access;
};
