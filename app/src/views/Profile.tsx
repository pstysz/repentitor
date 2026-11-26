import { type FormEvent, type JSX, useState } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { browserLanguage } from '../i18n/browser-language.ts';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useToast } from '../notices/toast.tsx';
import { SignOut } from '../offline/SignOut.tsx';
import { usePerf } from '../perf/PerfContext.tsx';
import { PerfToggle } from '../perf/PerfToggle.tsx';
import { changedFields, cleanName, parseInterests } from '../profile/fields.ts';
import { useProfile } from '../profile/ProfileGate.tsx';
import { primary } from '../theme/button.css.ts';
import * as form from './form.css.ts';
import { ProfileFieldset, type ProfileValues } from './ProfileFieldset.tsx';

export function Profile(): JSX.Element {
  const t = useT();
  const toast = useToast();
  const { uid, data, port } = useProfile();
  const perf = usePerf();
  const [browser] = useState(browserLanguage);
  const storedUi = data.uiLanguage ?? browser;
  const [edits, setEdits] = useState<Partial<ProfileValues>>({});
  const values: ProfileValues = {
    displayName: data.displayName,
    nativeLanguage: data.nativeLanguage,
    level: data.level,
    interests: data.interests.join(', '),
    uiLanguage: storedUi,
    ...edits,
  };

  const { nativeLanguage, level, uiLanguage } = values;
  const displayName = cleanName(values.displayName);
  const changed =
    displayName !== null && nativeLanguage !== '' && level !== ''
      ? changedFields(data, { displayName, nativeLanguage, level, interests: parseInterests(values.interests) })
      : null;
  const uiChanged = uiLanguage !== data.uiLanguage;
  const ready = changed !== null && (Object.keys(changed).length > 0 || uiChanged);

  function submit(event: FormEvent): void {
    event.preventDefault();
    if (!ready || changed === null) return;
    const writes: Promise<void>[] = [];
    if (Object.keys(changed).length > 0) writes.push(port.updateProfile(uid, changed));
    if (uiChanged) writes.push(port.setUiLanguage(uid, uiLanguage));
    toast(t('profile.saved'));
    const submitted = edits;
    Promise.all(writes).then(
      () =>
        setEdits((current) => {
          const kept: Partial<ProfileValues> = {};
          for (const key of Object.keys(current) as (keyof ProfileValues)[]) {
            if (current[key] !== submitted[key]) Object.assign(kept, { [key]: current[key] });
          }
          return kept;
        }),
      () => toast(t('profile.error.save')),
    );
  }

  return (
    <ViewFrame title={t('view.profile.title')}>
      <form className={form.form} onSubmit={submit}>
        <ProfileFieldset values={values} onChange={(patch) => setEdits((current) => ({ ...current, ...patch }))} />
        <button type="submit" className={`${primary} ${form.submit}`} disabled={!ready}>
          {t('profile.save')}
        </button>
      </form>
      {perf && <PerfToggle perf={perf} />}
      <SignOut />
    </ViewFrame>
  );
}
