import type { LegalVersions } from '@repentitor/core/store/platform-config';
import { useMemo } from 'react';
import { useCallable } from '../model/ModelCalls.tsx';

export const RECORD_CONSENT_TIMEOUT_MS = 20_000;

export function useRecordConsent(): { online: boolean; record: ((versions: LegalVersions) => Promise<void>) | null } {
  const { online, call } = useCallable('recordConsent', RECORD_CONSENT_TIMEOUT_MS);
  return useMemo(
    () => ({
      online,
      record: call
        ? async (versions: LegalVersions) => {
            await call(versions);
          }
        : null,
    }),
    [online, call],
  );
}
