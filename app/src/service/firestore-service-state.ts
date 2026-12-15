import { platformConfigPath } from '@repentitor/core/store/paths';
import { modelFeaturesOf, serviceStateOf } from '@repentitor/core/store/platform-config';
import { doc, type Firestore, onSnapshot } from 'firebase/firestore';
import type { ServiceStatePort } from './ServiceState.tsx';

export function firestoreServiceStatePort(db: Firestore): ServiceStatePort {
  return {
    watch: (listener) =>
      onSnapshot(
        doc(db, platformConfigPath()),
        (snapshot) => listener(serviceStateOf(snapshot.data()), modelFeaturesOf(snapshot.data())),
        () => undefined,
      ),
  };
}
