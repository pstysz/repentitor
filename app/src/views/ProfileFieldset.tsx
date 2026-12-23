import { INTEREST_CAP, INTEREST_MAX } from '@repentitor/core/store/learner';
import { type JSX, useId } from 'react';
import { catalogs } from '../i18n/catalogs.ts';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { cleanName, interestsProblem, LEVELS, parseInterests } from '../profile/fields.ts';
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

export function profileErrors(idPrefix: string, { displayName, interests }: ProfileValues) {
  const problem = interestsProblem(parseInterests(interests));
  return {
    nameId: displayName !== '' && cleanName(displayName) === null ? `${idPrefix}-name-error` : undefined,
    interestsId: problem === null ? undefined : `${idPrefix}-interests-error`,
    problem,
  };
}

type Props = { values: ProfileValues; onChange: (patch: Partial<ProfileValues>) => void; idPrefix?: string };

export function ProfileFieldset({ values, onChange, idPrefix }: Props): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const ownId = useId();
  const id = idPrefix ?? ownId;
  const { displayName, nativeLanguage, level, interests, uiLanguage } = values;
  const { nameId, interestsId, problem } = profileErrors(id, values);
  const interestsError =
    problem === 'count'
      ? t('profile.interests.tooMany', { cap: INTEREST_CAP })
      : problem === 'length'
        ? t('profile.interests.tooLong', { max: INTEREST_MAX })
        : null;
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
          aria-invalid={nameId === undefined ? undefined : true}
          aria-describedby={nameId}
          value={displayName}
          onChange={(event) => onChange({ displayName: event.target.value })}
        />
        {nameId !== undefined && (
          <p id={nameId} className={form.error}>
            {t('profile.displayName.blank')}
          </p>
        )}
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
          aria-invalid={interestsId === undefined ? undefined : true}
          aria-describedby={interestsId === undefined ? `${id}-interests-help` : `${id}-interests-help ${interestsId}`}
          value={interests}
          onChange={(event) => onChange({ interests: event.target.value })}
        />
        <p id={`${id}-interests-help`} className={form.help}>
          {t('profile.interests.help')}
        </p>
        {interestsError !== null && (
          <p id={interestsId} className={form.error}>
            {interestsError}
          </p>
        )}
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
