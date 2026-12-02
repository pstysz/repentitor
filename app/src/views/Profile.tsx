import { type FormEvent, type JSX, useState } from 'react';
import { Link } from 'wouter';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { browserLanguage } from '../i18n/browser-language.ts';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { removalsOf } from '../learner/apply.ts';
import { useLearnerData } from '../learner/LearnerData.tsx';
import { ChevronIcon } from '../nav/icons.tsx';
import { useToast } from '../notices/toast.tsx';
import { SignOut } from '../offline/SignOut.tsx';
import { changedFields, cleanName, parseInterests } from '../profile/fields.ts';
import { useProfile } from '../profile/ProfileGate.tsx';
import { weekdayName } from '../profile/reminders-text.ts';
import { primary } from '../theme/button.css.ts';
import * as form from './form.css.ts';
import * as library from './library.css.ts';
import { ProfileFieldset, type ProfileValues } from './ProfileFieldset.tsx';
import * as styles from './profile.css.ts';

export function Profile(): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const toast = useToast();
  const { uid, data, port } = useProfile();
  const learner = useLearnerData();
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

  const { reminders } = data;
  const remindersSub = reminders.on
    ? t('profile.data.remindersOn', {
        days: [...reminders.days]
          .sort((a, b) => a - b)
          .map((day) => weekdayName(day, language, 'short'))
          .join(', '),
        time: reminders.time,
      })
    : t('profile.data.remindersOff');

  function submit(event: FormEvent): void {
    event.preventDefault();
    if (!ready || changed === null) return;
    const writes: Promise<void>[] = [];
    if (Object.keys(changed).length > 0) writes.push(port.updateProfile(uid, changed));
    if (uiChanged) writes.push(port.setUiLanguage(uid, uiLanguage, data.reminders.on ? uiLanguage : undefined));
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
      <section className={styles.dataSection}>
        <h2 className={styles.dataHeading}>{t('profile.data.title')}</h2>
        <ul className={library.list}>
          <li>
            <Link href="/profile/removed" className={styles.dataRow}>
              <span>
                <span className={library.title}>{t('profile.data.removed')}</span>
                {learner.status !== 'loading' && (
                  <span className={library.sub}>{t('profile.data.removedCount', { count: Object.keys(removalsOf(learner.data)).length })}</span>
                )}
              </span>
              <span className={library.chevron}>
                <ChevronIcon />
              </span>
            </Link>
          </li>
          <li>
            <Link href="/settings" className={styles.dataRow}>
              <span>
                <span className={library.title}>{t('profile.data.settings')}</span>
                <span className={library.sub}>{remindersSub}</span>
              </span>
              <span className={library.chevron}>
                <ChevronIcon />
              </span>
            </Link>
          </li>
          <li>
            <Link href="/export" className={styles.dataRow}>
              <span>
                <span className={library.title}>{t('profile.data.export')}</span>
                <span className={library.sub}>{t('profile.data.exportSub')}</span>
              </span>
              <span className={library.chevron}>
                <ChevronIcon />
              </span>
            </Link>
          </li>
        </ul>
      </section>
      <SignOut />
    </ViewFrame>
  );
}
