import { floorToStep, nextReminderAt, REMINDER_STEP_MINUTES, type ReminderSchedule } from '@repentitor/core/reminders/next';
import { type FormEvent, type JSX, useId, useState } from 'react';
import { WithdrawConsent } from '../boot/WithdrawConsent.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { CheckIcon } from '../nav/icons.tsx';
import { Notice } from '../notices/Notice.tsx';
import { useToast } from '../notices/toast.tsx';
import { usePerf } from '../perf/PerfContext.tsx';
import { PerfToggle } from '../perf/PerfToggle.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import type { Reminders } from '../profile/port.ts';
import { remindersAvailable } from '../profile/reminders-available.ts';
import { localTime, weekdayName } from '../profile/reminders-text.ts';
import { usePush } from '../push/PushContext.tsx';
import { notificationPermission, requestNotificationPermission } from '../push/permission.ts';
import { primary } from '../theme/button.css.ts';
import * as form from './form.css.ts';
import { dataHeading } from './profile.css.ts';
import * as styles from './settings.css.ts';

type Schedule = Pick<Reminders, 'on' | 'days' | 'time'>;

const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const localWeekday = (at: number, timezone: string): number =>
  SHORT_DAYS.indexOf(new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: timezone }).format(at)) + 1;

type PermissionNote = 'blocked' | 'unsupported';

const noteFor = (permission: 'denied' | 'default' | 'unsupported'): PermissionNote => (permission === 'unsupported' ? 'unsupported' : 'blocked');

function BlockedNotice(): JSX.Element {
  const t = useT();
  return (
    <Notice tone="warn" title={t('settings.reminders.blocked.title')}>
      <p className={styles.noticeText}>{t('settings.reminders.blocked.text')}</p>
      <ul className={styles.steps}>
        <li>
          <strong>{t('settings.reminders.blocked.browser.lead')}</strong> {t('settings.reminders.blocked.browser.text')}
        </li>
        <li>
          <strong>{t('settings.reminders.blocked.app.lead')}</strong> {t('settings.reminders.blocked.app.text')}
        </li>
      </ul>
    </Notice>
  );
}

function RemindersEditor({ available, onGrant }: { available: boolean; onGrant?: () => void }): JSX.Element {
  const t = useT();
  const toast = useToast();
  const language = useLanguage();
  const timezone = useTimeZone();
  const { uid, data, port } = useProfile();
  const stored = data.reminders;
  const [saved, setSaved] = useState<{ base: Reminders; values: Schedule } | null>(null);
  const [edits, setEdits] = useState<Partial<Schedule>>({});
  const base: Schedule = saved !== null && saved.base === stored ? saved.values : stored;
  const { on, days, time } = { ...base, ...edits };
  const [refused, setRefused] = useState(false);
  const [note, setNote] = useState<PermissionNote | null>(null);
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const timeId = `${id}-time`;
  const noDay = refused && days.length === 0;

  function toggle(day: number): void {
    setEdits((current) => {
      const picked = current.days ?? base.days;
      return { ...current, days: picked.includes(day) ? picked.filter((entry) => entry !== day) : [...picked, day] };
    });
  }

  function setOn(value: boolean): void {
    setNote(null);
    setEdits((current) => ({ ...current, on: value }));
  }

  function switchTo(value: boolean): void {
    if (!value) {
      setOn(false);
      return;
    }
    const permission = notificationPermission();
    if (permission === 'granted') {
      setOn(true);
      return;
    }
    if (permission !== 'default') {
      setNote(noteFor(permission));
      return;
    }
    void requestNotificationPermission().then((answer) => {
      if (answer !== 'granted') {
        setNote(noteFor(answer));
        return;
      }
      setOn(true);
      onGrant?.();
    });
  }

  function submit(event: FormEvent): void {
    event.preventDefault();
    if (on && days.length === 0) {
      setRefused(true);
      return;
    }
    setRefused(false);
    const rounded = floorToStep(time === '' ? base.time : time);
    const sorted = [...days].sort((a, b) => a - b);
    setSaved({ base: stored, values: { on, time: rounded, days: sorted } });
    setEdits({});
    const schedule: ReminderSchedule = { on, time: rounded, days: sorted };
    const nextAt = on ? nextReminderAt(schedule, timezone, Date.now()) : undefined;
    const reminders: Reminders = { on, time: rounded, days: sorted, language, ...(nextAt === undefined ? {} : { nextAt }) };
    toast(t('profile.saved'));
    port.setReminders(uid, reminders).catch(() => toast(t('profile.error.save')));
  }

  return (
    <form className={form.form} onSubmit={submit} noValidate>
      <div className={form.field}>
        <label className={styles.switchRow}>
          {t('settings.reminders.label')}
          <input
            className={styles.switchInput}
            type="checkbox"
            role="switch"
            aria-checked={on}
            aria-describedby={hintId}
            checked={on}
            disabled={!available}
            onChange={(event) => switchTo(event.target.checked)}
          />
        </label>
        <div>
          <p id={hintId} className={form.help}>
            {t(available ? 'settings.reminders.hint' : 'settings.reminders.unavailable')}
          </p>
          <div className={styles.permissionNote} aria-live="polite">
            {note === 'blocked' && <BlockedNotice />}
            {note === 'unsupported' && <p className={form.help}>{t('settings.reminders.unsupported')}</p>}
          </div>
        </div>
      </div>
      {available && on && (
        <>
          <fieldset className={styles.fieldset} aria-describedby={noDay ? errorId : undefined}>
            <legend className={`${form.label} ${styles.legend}`}>{t('settings.reminders.days')}</legend>
            <div className={styles.days}>
              {WEEK.map((day) => (
                <button
                  key={day}
                  type="button"
                  className={styles.day}
                  aria-label={`${t(`settings.reminders.day.${day}`)}, ${weekdayName(day, language, 'long')}`}
                  aria-pressed={days.includes(day)}
                  onClick={() => toggle(day)}
                >
                  {days.includes(day) && <CheckIcon />}
                  <span className={styles.dayLabel}>{t(`settings.reminders.day.${day}`)}</span>
                </button>
              ))}
            </div>
            <div role="alert">
              {noDay && (
                <p id={errorId} className={styles.error}>
                  {t('settings.reminders.noDay')}
                </p>
              )}
            </div>
          </fieldset>
          <div className={form.field}>
            <label htmlFor={timeId} className={form.label}>
              {t('settings.reminders.time')}
            </label>
            <input
              id={timeId}
              className={`${form.input} ${styles.time}`}
              type="time"
              step={REMINDER_STEP_MINUTES * 60}
              value={time}
              onChange={(event) => setEdits((current) => ({ ...current, time: event.target.value }))}
            />
          </div>
        </>
      )}
      {available && on && stored.on && stored.nextAt !== undefined && (
        <p className={form.help}>
          {t('settings.reminders.next', {
            zone: timezone,
            day: weekdayName(localWeekday(stored.nextAt, timezone), language, 'long'),
            time: localTime(stored.nextAt, timezone),
          })}
        </p>
      )}
      {available && (
        <button type="submit" className={`${primary} ${form.submit}`}>
          {t('settings.save')}
        </button>
      )}
    </form>
  );
}

export function Settings(): JSX.Element {
  const t = useT();
  const perf = usePerf();
  const { grant } = usePush();
  return (
    <ViewFrame title={t('view.settings.title')} back="/profile">
      <section className={styles.section}>
        <h2 className={dataHeading}>{t('settings.reminders.title')}</h2>
        <RemindersEditor available={remindersAvailable()} onGrant={grant} />
      </section>
      {perf && (
        <section className={styles.section}>
          <h2 className={dataHeading}>{t('settings.perf.title')}</h2>
          <PerfToggle perf={perf} />
        </section>
      )}
      <section className={styles.section}>
        <h2 className={dataHeading}>{t('storageConsent.withdraw.title')}</h2>
        <WithdrawConsent variant="settings" />
      </section>
    </ViewFrame>
  );
}
