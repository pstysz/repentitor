import { type FormEvent, type JSX, useId, useState } from 'react';
import { ConsentLabel } from '../consent/ConsentLabel.tsx';
import * as consent from '../consent/consent.css.ts';
import { useRecordConsent } from '../consent/record-consent.ts';
import { browserLanguage } from '../i18n/browser-language.ts';
import { useT } from '../i18n/LanguageProvider.tsx';
import { cleanName, firstWord, interestsProblem, MIN_AGE, newAccount, newLearner, parseInterests } from '../profile/fields.ts';
import { defaultNativeLanguage } from '../profile/languages.ts';
import type { ProfilePort } from '../profile/port.ts';
import { primary, spinner } from '../theme/button.css.ts';
import { ignoreHeldEnter } from '../theme/press.ts';
import * as form from './form.css.ts';
import { ProfileFieldset, type ProfileValues, profileErrors } from './ProfileFieldset.tsx';
import * as styles from './sign-in.css.ts';

export function Onboarding({ uid, name, port }: { uid: string; name: string | null; port: ProfilePort }): JSX.Element {
  const t = useT();
  const id = useId();
  const { record } = useRecordConsent();
  const [browser] = useState(browserLanguage);
  const [values, setValues] = useState<ProfileValues>(() => ({
    displayName: firstWord(name),
    nativeLanguage: defaultNativeLanguage([...navigator.languages, navigator.language]) ?? '',
    level: '',
    interests: '',
    uiLanguage: browser,
  }));
  const [adult, setAdult] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const { nativeLanguage, level, uiLanguage } = values;
  const cleanedName = cleanName(values.displayName);
  const interests = parseInterests(values.interests);
  const ready = adult && accepted && cleanedName !== null && nativeLanguage !== '' && level !== '' && interestsProblem(interests) === null && !saving;
  const incomplete = !adult || !accepted || values.displayName === '' || nativeLanguage === '' || level === '';
  const errors = profileErrors(id, values);
  const reasons = [errors.nameId, errors.interestsId, incomplete && `${id}-incomplete`];

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!ready) return;
    setSaving(true);
    setFailed(false);
    const account = newAccount(uiLanguage, browser, Intl.DateTimeFormat().resolvedOptions().timeZone);
    const learner = newLearner({ displayName: cleanedName, nativeLanguage, level, interests });
    try {
      await port.onboard(uid, account, learner);
    } catch {
      setFailed(true);
      setSaving(false);
      return;
    }
    await recordConsent().catch(() => undefined);
  }

  async function recordConsent(): Promise<void> {
    const versions = await port.legalVersions();
    if (versions !== undefined) await record?.(versions);
  }

  return (
    <main className={styles.page}>
      <div className={styles.column}>
        <h1 className={form.heading}>{t('onboarding.title')}</h1>
        <p className={styles.lead}>{t('onboarding.lead')}</p>
        <form className={form.form} onSubmit={submit}>
          <ProfileFieldset idPrefix={id} values={values} onChange={(patch) => setValues((current) => ({ ...current, ...patch }))} />
          <label className={consent.check}>
            <input className={form.checkbox} type="checkbox" required checked={adult} onChange={(event) => setAdult(event.target.checked)} />
            {t('onboarding.age', { age: MIN_AGE })}
          </label>
          <label className={consent.check}>
            <input
              className={form.checkbox}
              type="checkbox"
              required
              aria-label={t('consent.check')}
              checked={accepted}
              onChange={(event) => setAccepted(event.target.checked)}
            />
            <ConsentLabel />
          </label>
          <button
            type="submit"
            className={`${primary} ${form.submit}`}
            aria-disabled={!ready || undefined}
            aria-busy={saving || undefined}
            aria-describedby={reasons.filter(Boolean).join(' ') || undefined}
            onClick={ready ? undefined : (event) => event.preventDefault()}
            onKeyDown={ignoreHeldEnter}
          >
            {saving && <span className={spinner} data-testid="spinner" aria-hidden="true" />}
            {t('onboarding.submit')}
          </button>
          {incomplete && (
            <p id={`${id}-incomplete`} hidden>
              {t('onboarding.incomplete')}
            </p>
          )}
        </form>
        <div role="alert">{failed && <p className={styles.error}>{t('onboarding.error')}</p>}</div>
      </div>
    </main>
  );
}
