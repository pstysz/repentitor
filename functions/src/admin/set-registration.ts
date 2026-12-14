import { setRegistrationInput } from '@repentitor/core/platform/admin-actions';
import { platformConfigPath } from '@repentitor/core/store/paths';
import { type AdminActionDefinition, adminAction } from './action.ts';

type Input = { state: 'open' | 'closed' };

export const setRegistrationAction: AdminActionDefinition<Input, void> = {
  name: 'setRegistration',
  input: setRegistrationInput,
  run: ({ db, input: { state }, audit }) =>
    db.runTransaction(async (tx) => {
      tx.set(db.doc(platformConfigPath()), { switches: { registration: state } }, { merge: true });
      audit.inTransaction(tx, { details: { state } });
    }),
};

export const setRegistration = adminAction(setRegistrationAction);
