import {
  type SetModelFeaturesInput,
  type SetTaskModelInput,
  setModelFeaturesInput,
  setTaskModelInput,
} from '@repentitor/core/platform/admin-actions';
import { platformConfigPath } from '@repentitor/core/store/paths';
import { modelSettingsOf } from '@repentitor/core/store/platform-config';
import { FieldPath } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { ALLOWLIST } from '../model/call.ts';
import { type AdminActionDefinition, adminAction } from './action.ts';

const pricesOf = (data: unknown): Pick<ReturnType<typeof modelSettingsOf>, 'prices'> => {
  try {
    return modelSettingsOf(data);
  } catch {
    throw new HttpsError('failed-precondition', 'NO_MODEL_SETTINGS');
  }
};

export const setModelFeaturesAction: AdminActionDefinition<SetModelFeaturesInput, void> = {
  name: 'setModelFeatures',
  input: setModelFeaturesInput,
  run: ({ db, input: { state }, audit }) =>
    db.runTransaction(async (tx) => {
      tx.set(db.doc(platformConfigPath()), { switches: { modelFeatures: state } }, { merge: true });
      audit.inTransaction(tx, { details: { state } });
    }),
};

export const setTaskModelAction: AdminActionDefinition<SetTaskModelInput, void> = {
  name: 'setTaskModel',
  input: setTaskModelInput,
  run: ({ db, input: { taskClass, model }, audit }) =>
    db.runTransaction(async (tx) => {
      const ref = db.doc(platformConfigPath());
      const { prices } = pricesOf((await tx.get(ref)).data());
      if (!ALLOWLIST.includes(model)) throw new HttpsError('invalid-argument', 'MODEL_NOT_ALLOWED');
      if (!Object.hasOwn(prices, model)) throw new HttpsError('failed-precondition', 'NO_MODEL_PRICES');
      tx.update(ref, new FieldPath('taskClasses', taskClass, 'model'), model);
      audit.inTransaction(tx, { details: { taskClass, model } });
    }),
};

export const setModelFeatures = adminAction(setModelFeaturesAction);
export const setTaskModel = adminAction(setTaskModelAction);
