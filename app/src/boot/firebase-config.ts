import type { FirebaseOptions } from 'firebase/app';
import { z } from 'zod';

export class BootError extends Error {
  override name = 'BootError';
}

const configSchema = z.object({
  apiKey: z.string().min(1),
  authDomain: z.string().min(1),
  projectId: z.string().min(1),
  appId: z.string().min(1),
  messagingSenderId: z.string().min(1),
});

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (cause) {
    throw new BootError('VITE_FIREBASE_CONFIG is not valid JSON', { cause });
  }
}

export function parseFirebaseConfig(raw: string | undefined): FirebaseOptions {
  if (!raw) throw new BootError('VITE_FIREBASE_CONFIG is missing');
  const result = configSchema.safeParse(parseJson(raw));
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new BootError(`VITE_FIREBASE_CONFIG has invalid fields: ${fields}`, { cause: result.error });
  }
  return result.data;
}
