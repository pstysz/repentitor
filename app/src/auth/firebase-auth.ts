import type { FirebaseApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth, onAuthStateChanged, signInWithPopup } from 'firebase/auth';
import type { AuthPort } from './auth.tsx';

export function firebaseAuthPort(app: FirebaseApp): AuthPort {
  const auth = getAuth(app);
  return {
    onChange: (listener) => onAuthStateChanged(auth, (user) => listener(user && { uid: user.uid })),
    signIn: async () => {
      await signInWithPopup(auth, new GoogleAuthProvider());
    },
  };
}
