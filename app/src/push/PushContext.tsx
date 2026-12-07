import { createContext, type JSX, type ReactNode, useContext, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useToast } from '../notices/toast.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { remindersAvailable } from '../profile/reminders-available.ts';
import { notificationPermission } from './permission.ts';
import type { Push } from './register.ts';

type PushValue = { push: Push | undefined; grant(): void; onGrant(listener: () => void): () => void };

const PushContext = createContext<PushValue>({ push: undefined, grant: () => undefined, onGrant: () => () => undefined });

export function PushProvider({ push, children }: { push?: Push | undefined; children?: ReactNode }): JSX.Element {
  const [listeners] = useState(() => new Set<() => void>());
  const value = useMemo<PushValue>(
    () => ({
      push,
      grant: () => {
        for (const listener of listeners) listener();
      },
      onGrant: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    }),
    [push, listeners],
  );
  return <PushContext value={value}>{children}</PushContext>;
}

export function usePush(): PushValue {
  return useContext(PushContext);
}

const ready = (push: Push | undefined): push is Push => push !== undefined && remindersAvailable() && notificationPermission() === 'granted';

export function PushStart(): null {
  const t = useT();
  const toast = useToast();
  const { push, onGrant } = usePush();
  const { uid, data } = useProfile();
  const on = data.reminders.on;
  const seenOff = useRef(false);
  const failed = useEffectEvent(() => {
    if (seenOff.current) toast(t('settings.reminders.setupFailed'));
  });
  const granted = useEffectEvent(() => {
    if (on && ready(push)) push.enable(uid).catch(() => toast(t('settings.reminders.setupFailed')));
  });

  useEffect(() => {
    if (!on) {
      seenOff.current = true;
      return;
    }
    if (ready(push)) push.enable(uid).catch(() => failed());
  }, [push, uid, on]);

  useEffect(() => onGrant(granted), [onGrant]);

  return null;
}
