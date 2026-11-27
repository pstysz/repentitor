import { closeSync, openSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export async function withLock<T>(dir: string, body: () => Promise<T>): Promise<T> {
  const lock = join(dir, 'ledger.lock');
  try {
    closeSync(openSync(lock, 'wx'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(`another run holds this folder: ${lock}. Remove the file when no run is active. Removing it keeps the recorded spend.`);
    }
    throw error;
  }
  try {
    return await body();
  } finally {
    rmSync(lock, { force: true });
  }
}
