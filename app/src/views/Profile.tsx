import { type FormEvent, type JSX, useId, useRef, useState } from 'react';
import { Link } from 'wouter';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { browserLanguage } from '../i18n/browser-language.ts';
import type { MessageKey } from '../i18n/catalogs.ts';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { removalsOf } from '../learner/apply.ts';
import { useLearnerData, useTimeZone } from '../learner/LearnerData.tsx';
import { formatRemovalDate } from '../lessons/lessons.ts';
import { type ModelAvailability, useModel } from '../model/ModelCalls.tsx';
import { ChevronIcon } from '../nav/icons.tsx';
import { useToast } from '../notices/toast.tsx';
import { SignOut } from '../offline/SignOut.tsx';
import { changedFields, cleanName, parseInterests } from '../profile/fields.ts';
import { useProfile } from '../profile/ProfileGate.tsx';
import type { Level } from '../profile/port.ts';
import { localTime, weekdayName } from '../profile/reminders-text.ts';
import { primary, secondary, spinner } from '../theme/button.css.ts';
import * as form from './form.css.ts';
import * as library from './library.css.ts';
import { ProfileFieldset, type ProfileValues } from './ProfileFieldset.tsx';
import * as styles from './profile.css.ts';

export const LEVEL_INPUT_LESSONS = 5;

type Run = 'idle' | 'busy' | 'failed';

function OfflineIcon(): JSX.Element {
  return (
    <svg
      className={styles.statusIcon}
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 19h9.5a4 4 0 0 0 1.3-7.8" />
      <path d="M15.6 7.6A6 6 0 0 0 6.1 10 4.5 4.5 0 0 0 5 18.7" />
      <path d="M3 3l18 18" />
    </svg>
  );
}

function statusKey(availability: ModelAvailability, run: Run, noLessons: boolean): MessageKey | null {
  if (availability.status === 'offline') return 'profile.suggestion.offline';
  if (availability.status === 'off') return 'profile.suggestion.off';
  if (run === 'busy') return 'profile.suggestion.busy';
  if (availability.status === 'wait') return 'profile.suggestion.wait';
  if (noLessons) return 'profile.suggestion.noLessons';
  if (run === 'failed') return 'profile.suggestion.failed';
  return null;
}

function LevelSuggestionSection({ onUse }: { onUse: (level: Level) => void }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const { data } = useProfile();
  const learner = useLearnerData();
  const { availability, call } = useModel('suggestLevel');
  const [run, setRun] = useState<Run>('idle');
  const noteId = useId();
  const leadRef = useRef<HTMLParagraphElement>(null);
  const suggestion = data.levelSuggestion;
  const noLessons = learner.status !== 'loading' && Object.keys(learner.data.lessons).length === 0;
  const hidden = availability.status === 'offline' || availability.status === 'off';
  const key = statusKey(availability, run, noLessons);
  const busy = run === 'busy';

  async function suggest(): Promise<void> {
    setRun('busy');
    const result = await call({});
    setRun(!result.ok && result.reason === 'failed' ? 'failed' : 'idle');
  }

  return (
    <section className={styles.suggestion}>
      <h2 className={styles.dataHeading}>{t('profile.suggestion.title')}</h2>
      <p ref={leadRef} tabIndex={-1} className={styles.suggestionLead}>
        {t('profile.suggestion.lead', { count: LEVEL_INPUT_LESSONS })}
      </p>
      <div aria-live="polite" className={styles.cardArea}>
        {suggestion !== undefined && (
          <div className={styles.card}>
            <p className={styles.cardLevel}>{suggestion.level}</p>
            <p className={styles.cardReason} lang={data.nativeLanguage}>
              {suggestion.reason}
            </p>
            <p className={styles.cardMeta}>{t('profile.suggestion.at', { date: formatRemovalDate(suggestion.at, timeZone, language) })}</p>
            {suggestion.level === data.level ? (
              <p className={styles.cardMeta}>{t('profile.suggestion.current')}</p>
            ) : (
              <button
                type="button"
                className={`${secondary} ${styles.useLevel}`}
                onClick={() => {
                  onUse(suggestion.level);
                  leadRef.current?.focus();
                }}
              >
                {t('profile.suggestion.use')}
              </button>
            )}
          </div>
        )}
      </div>
      {!hidden && (
        <button
          type="button"
          className={`${secondary} ${styles.suggest}`}
          disabled={busy || availability.status === 'wait' || noLessons}
          aria-busy={busy ? true : undefined}
          aria-describedby={key === null ? undefined : noteId}
          onClick={suggest}
        >
          {busy && <span className={spinner} aria-hidden="true" />}
          {t(suggestion === undefined ? 'profile.suggestion.suggest' : 'profile.suggestion.again')}
        </button>
      )}
      <div role="status">
        {key !== null && (
          <p id={noteId} className={hidden ? styles.statusAlone : styles.status}>
            {availability.status === 'offline' && <OfflineIcon />}
            {t(key, availability.status === 'wait' ? { time: localTime(availability.until, timeZone) } : undefined)}
          </p>
        )}
      </div>
    </section>
  );
}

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

  function applySuggestion(suggested: Level): void {
    setEdits(({ level: _dropped, ...kept }) => kept);
    port.updateProfile(uid, { level: suggested }).catch(() => toast(t('profile.error.save')));
  }

  return (
    <ViewFrame title={t('view.profile.title')}>
      <form className={form.form} onSubmit={submit}>
        <ProfileFieldset values={values} onChange={(patch) => setEdits((current) => ({ ...current, ...patch }))} />
        <button type="submit" className={`${primary} ${form.submit}`} disabled={!ready}>
          {t('profile.save')}
        </button>
      </form>
      <LevelSuggestionSection onUse={applySuggestion} />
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
