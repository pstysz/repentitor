import { type FormEvent, type JSX, useId, useState } from 'react';
import { browserLanguage } from '../i18n/browser-language.ts';
import { catalogs } from '../i18n/catalogs.ts';
import { useT } from '../i18n/LanguageProvider.tsx';
import { cleanName, firstWord, LEVELS, MIN_AGE, newAccount, newLearner, parseInterests } from '../profile/fields.ts';
import { defaultNativeLanguage, languageOptions } from '../profile/languages.ts';
import type { Level, ProfilePort } from '../profile/port.ts';
import { primary } from '../theme/button.css.ts';
import * as form from './form.css.ts';
import * as styles from './sign-in.css.ts';

function ownName(code: string): string {
  const name = new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
  return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
}

export function Onboarding({ uid, name, port }: { uid: string; name: string | null; port: ProfilePort }): JSX.Element {
  const t = useT();
  const id = useId();
  const [browser] = useState(browserLanguage);
  const [displayName, setDisplayName] = useState(() => firstWord(name));
  const [nativeLanguage, setNativeLanguage] = useState(() => defaultNativeLanguage([...navigator.languages, navigator.language]) ?? '');
  const [level, setLevel] = useState<Level | ''>('');
  const [interests, setInterests] = useState('');
  const [uiLanguage, setUiLanguage] = useState(browser);
  const [adult, setAdult] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const cleanedName = cleanName(displayName);
  const ready = adult && cleanedName !== null && nativeLanguage !== '' && level !== '' && !saving;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!ready) return;
    setSaving(true);
    setFailed(false);
    const account = newAccount(uiLanguage, browser, Intl.DateTimeFormat().resolvedOptions().timeZone);
    const learner = newLearner({ displayName: cleanedName, nativeLanguage, level, interests: parseInterests(interests) });
    try {
      await port.onboard(uid, account, learner);
    } catch {
      setFailed(true);
      setSaving(false);
    }
  }

  return (
    <main className={styles.page}>
      <div className={styles.column}>
        <h1 className={form.heading}>{t('onboarding.title')}</h1>
        <p className={styles.lead}>{t('onboarding.lead')}</p>
        <form className={form.form} onSubmit={submit}>
          <div className={form.field}>
            <label className={form.label} htmlFor={`${id}-name`}>
              {t('profile.displayName')}
            </label>
            <input
              id={`${id}-name`}
              className={form.input}
              type="text"
              maxLength={50}
              autoComplete="nickname"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
            />
          </div>
          <div className={form.field}>
            <label className={form.label} htmlFor={`${id}-native`}>
              {t('profile.nativeLanguage')}
            </label>
            <div className={form.selectBox}>
              <select id={`${id}-native`} className={form.select} value={nativeLanguage} onChange={(event) => setNativeLanguage(event.target.value)}>
                {nativeLanguage === '' && <option value="">{t('form.choose')}</option>}
                {languageOptions(browser).map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className={form.field}>
            <label className={form.label} htmlFor={`${id}-level`}>
              {t('profile.level')}
            </label>
            <div className={form.selectBox}>
              <select
                id={`${id}-level`}
                className={form.select}
                aria-describedby={`${id}-level-help`}
                value={level}
                onChange={(event) => setLevel(LEVELS.find((entry) => entry === event.target.value) ?? '')}
              >
                {level === '' && <option value="">{t('form.choose')}</option>}
                {LEVELS.map((entry) => (
                  <option key={entry} value={entry}>
                    {entry}
                  </option>
                ))}
              </select>
            </div>
            <p id={`${id}-level-help`} className={form.help}>
              {t('profile.level.help')}
            </p>
          </div>
          <div className={form.field}>
            <label className={form.label} htmlFor={`${id}-interests`}>
              {t('profile.interests')}
            </label>
            <input
              id={`${id}-interests`}
              className={form.input}
              type="text"
              aria-describedby={`${id}-interests-help`}
              value={interests}
              onChange={(event) => setInterests(event.target.value)}
            />
            <p id={`${id}-interests-help`} className={form.help}>
              {t('profile.interests.help')}
            </p>
          </div>
          <div className={form.field}>
            <label className={form.label} htmlFor={`${id}-ui`}>
              {t('profile.uiLanguage')}
            </label>
            <div className={form.selectBox}>
              <select id={`${id}-ui`} className={form.select} value={uiLanguage} onChange={(event) => setUiLanguage(event.target.value)}>
                {Object.keys(catalogs).map((code) => (
                  <option key={code} value={code} lang={code}>
                    {ownName(code)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <label className={form.check}>
            <input className={form.checkbox} type="checkbox" checked={adult} onChange={(event) => setAdult(event.target.checked)} />
            {t('onboarding.age', { age: MIN_AGE })}
          </label>
          <button type="submit" className={`${primary} ${form.submit}`} disabled={!ready} aria-busy={saving || undefined}>
            {t('onboarding.submit')}
          </button>
        </form>
        <div role="alert">{failed && <p className={styles.error}>{t('onboarding.error')}</p>}</div>
      </div>
    </main>
  );
}
