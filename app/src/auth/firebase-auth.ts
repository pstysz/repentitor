import type { FirebaseApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth, onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import type { AuthPort, AuthUser } from './auth.tsx';

export function toAuthUser(user: User | null): AuthUser | null {
  return user && { uid: user.uid, name: user.displayName };
}

export function firebaseAuthPort(app: FirebaseApp): AuthPort {
  const auth = getAuth(app);
  return {
    onChange: (listener) => onAuthStateChanged(auth, (user) => listener(toAuthUser(user))),
    signIn: async () => {
      await signInWithPopup(auth, new GoogleAuthProvider());
    },
    signOut: () => signOut(auth),
  };
}
