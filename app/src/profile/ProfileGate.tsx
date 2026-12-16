import { createContext, type JSX, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { Loading, useAuthUser } from '../auth/auth.tsx';
import { insetColumn } from '../frame/frame.css.ts';
import { useSetAccountLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { Notice } from '../notices/Notice.tsx';
import { secondary } from '../theme/button.css.ts';
import { Onboarding } from '../views/Onboarding.tsx';
import type { ProfileData, ProfilePort, ProfileState } from './port.ts';

type Profile = { uid: string; data: ProfileData; port: ProfilePort; onboarded: boolean };

const ProfileContext = createContext<Profile | null>(null);

export function useProfile(): Profile {
  const profile = useContext(ProfileContext);
  if (profile === null) throw new Error('useProfile outside ProfileGate');
  return profile;
}

export function ProfileGate({ profile, children }: { profile: ProfilePort; children?: ReactNode }): JSX.Element {
  const t = useT();
  const { uid, name } = useAuthUser();
  const setAccountLanguage = useSetAccountLanguage();
  const [state, setState] = useState<ProfileState>({ status: 'loading' });
  const [onboarded, setOnboarded] = useState(false);

  useEffect(() => {
    const stop = profile.watch(uid, (next) => {
      setState(next);
      if (next.status === 'absent') setOnboarded(true);
      if (next.status === 'present') setAccountLanguage(next.data.uiLanguage);
    });
    return () => {
      stop();
      setAccountLanguage(undefined);
    };
  }, [profile, uid, setAccountLanguage]);

  const data = state.status === 'present' ? state.data : null;
  const value = useMemo(() => (data === null ? null : { uid, data, port: profile, onboarded }), [uid, data, profile, onboarded]);

  if (state.status === 'loading') return <Loading fullScreen />;
  if (state.status === 'absent') return <Onboarding uid={uid} name={name} port={profile} />;
  if (state.status === 'error') {
    return (
      <div className={insetColumn} role="alert">
        <Notice
          tone="bad"
          title={t('profile.error.load')}
          actions={
            <button type="button" className={secondary} onClick={() => location.reload()}>
              {t('profile.reload')}
            </button>
          }
        />
      </div>
    );
  }
  return <ProfileContext value={value}>{children}</ProfileContext>;
}
