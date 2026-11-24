import { type JSX, useId } from 'react';
import { catalogs } from '../i18n/catalogs.ts';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { LEVELS } from '../profile/fields.ts';
import { languageOptions } from '../profile/languages.ts';
import type { Level } from '../profile/port.ts';
import * as form from './form.css.ts';

export type ProfileValues = {
  displayName: string;
  nativeLanguage: string;
  level: Level | '';
  interests: string;
  uiLanguage: string;
};

function ownName(code: string): string {
  const name = new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
  return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
}

export function ProfileFieldset({ values, onChange }: { values: ProfileValues; onChange: (patch: Partial<ProfileValues>) => void }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const id = useId();
  const { displayName, nativeLanguage, level, interests, uiLanguage } = values;
  return (
    <>
      <div className={form.field}>
        <label className={form.label} htmlFor={`${id}-name`}>
          {t('profile.displayName')}
        </label>
        <input
          id={`${id}-name`}
          className={form.input}
          type="text"
          required
          maxLength={50}
          autoComplete="nickname"
          value={displayName}
          onChange={(event) => onChange({ displayName: event.target.value })}
        />
      </div>
      <div className={form.field}>
        <label className={form.label} htmlFor={`${id}-native`}>
          {t('profile.nativeLanguage')}
        </label>
        <div className={form.selectBox}>
          <select
            id={`${id}-native`}
            className={form.select}
            required
            value={nativeLanguage}
            onChange={(event) => onChange({ nativeLanguage: event.target.value })}
          >
            {nativeLanguage === '' && <option value="">{t('form.choose')}</option>}
            {languageOptions(language, nativeLanguage || undefined).map((option) => (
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
            required
            aria-describedby={`${id}-level-help`}
            value={level}
            onChange={(event) => onChange({ level: LEVELS.find((entry) => entry === event.target.value) ?? '' })}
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
          onChange={(event) => onChange({ interests: event.target.value })}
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
          <select id={`${id}-ui`} className={form.select} value={uiLanguage} onChange={(event) => onChange({ uiLanguage: event.target.value })}>
            {Object.keys(catalogs).map((code) => (
              <option key={code} value={code} lang={code}>
                {ownName(code)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </>
  );
}
