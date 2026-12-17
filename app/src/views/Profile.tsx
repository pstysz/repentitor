import { type FormEvent, type JSX, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'wouter';
import { useAdmin } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { browserLanguage } from '../i18n/browser-language.ts';
import type { MessageKey } from '../i18n/catalogs.ts';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { removalsOf } from '../learner/apply.ts';
import { useLearnerData, useTimeZone } from '../learner/LearnerData.tsx';
import { LegalLinks } from '../legal/LegalLinks.tsx';
import { formatRemovalDate } from '../lessons/lessons.ts';
import { type ModelAvailability, useCallable, useModel } from '../model/ModelCalls.tsx';
import { ChevronIcon, NewTabIcon, OfflineIcon } from '../nav/icons.tsx';
import { useToast } from '../notices/toast.tsx';
import { SignOut } from '../offline/SignOut.tsx';
import { useAccountDeletion } from '../profile/AccountDeletion.tsx';
import * as deletion from '../profile/account-deletion.css.ts';
import { changedFields, cleanName, parseInterests } from '../profile/fields.ts';
import { useProfile } from '../profile/ProfileGate.tsx';
import { type PickerConfig, pickDoc, pickerConfig, preloadPicker } from '../profile/picker.ts';
import type { Level } from '../profile/port.ts';
import { localTime, weekdayName } from '../profile/reminders-text.ts';
import { newAnswers, useSeen } from '../reports/seen.ts';
import { AlertIcon } from '../sync/icons.tsx';
import { useSources } from '../sync/SourcesContext.tsx';
import { docUrl, formatRunTime, type Source } from '../sync/source.ts';
import { primary, secondary, spinner } from '../theme/button.css.ts';
import { hidden as visuallyHidden } from '../training/session.css.ts';
import * as form from './form.css.ts';
import * as library from './library.css.ts';
import { ProfileFieldset, type ProfileValues } from './ProfileFieldset.tsx';
import * as styles from './profile.css.ts';

export const LEVEL_INPUT_LESSONS = 5;

const LINK_DOC_TIMEOUT_MS = 30_000;

const DOC_LINK_REFUSALS = new Map<string, MessageKey>([
  ['NOT_EDITOR', 'profile.docLink.notEditor'],
  ['LINKED_ELSEWHERE', 'profile.docLink.linkedElsewhere'],
  ['SOURCE_LIMIT', 'profile.docLink.sourceLimit'],
  ['NOT_A_DOC', 'profile.docLink.notADoc'],
  ['NO_ACCESS', 'profile.docLink.noAccess'],
  ['NO_GRANT', 'profile.docLink.noGrant'],
]);

function docLinkFailure(error: unknown): MessageKey {
  const { code, message } = error as { code?: unknown; message?: unknown };
  const refusal = typeof message === 'string' ? DOC_LINK_REFUSALS.get(message.replace(/ \[\d+\]$/, '')) : undefined;
  if (refusal !== undefined) return refusal;
  return code === 'functions/unavailable' ? 'profile.docLink.unavailable' : 'profile.docLink.failed';
}

type Call = (data: unknown) => Promise<unknown>;

function DocLinkRow({ config, call, storeGrant, online }: { config: PickerConfig; call: Call; storeGrant: Call; online: boolean }): JSX.Element {
  const t = useT();
  const offlineId = useId();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<MessageKey | null>(null);
  const linked = useSources()?.filter((source) => source.docId !== undefined) ?? null;

  useEffect(() => {
    preloadPicker().catch(() => undefined);
  }, []);

  async function exchange(code: string): Promise<string> {
    const { token } = (await storeGrant({ code })) as { token?: unknown };
    if (typeof token !== 'string' || token === '') throw new Error('storeGrant returned no token');
    return token;
  }

  async function link(): Promise<void> {
    setBusy(true);
    setOutcome(null);
    try {
      const picked = await pickDoc(config, exchange);
      if (picked === null) return;
      const lost = linked?.some((source) => source.docId === picked.docId && source.cause === 'readError') === true;
      const answer = (await call(picked)) as { relinked?: unknown } | null | undefined;
      if (answer?.relinked !== true) setOutcome('profile.docLink.linked');
      else setOutcome(lost ? 'profile.docLink.accessRestored' : 'profile.docLink.alreadyLinked');
    } catch (error) {
      setOutcome(docLinkFailure(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={styles.docLink}>
      {linked?.map((doc) => (
        <p key={doc.id} className={styles.docTitle}>
          {doc.title ?? t('profile.docLink.untitled')}
        </p>
      ))}
      {linked !== null && (
        <button
          type="button"
          className={`${secondary} ${styles.linkDoc}`}
          disabled={!online || busy}
          aria-busy={busy ? true : undefined}
          aria-describedby={online ? undefined : offlineId}
          onClick={link}
        >
          {busy && <span className={spinner} aria-hidden="true" />}
          {t(linked.length > 0 ? 'profile.data.linkAnotherDoc' : 'profile.data.linkDoc')}
        </button>
      )}
      <div role="status">
        {!online && (
          <p id={offlineId} className={form.status}>
            <span className={form.statusIcon}>
              <OfflineIcon />
            </span>
            {t('profile.docLink.offline')}
          </p>
        )}
        {busy && <p className={form.status}>{t('profile.docLink.busy')}</p>}
        {outcome !== null && <p className={styles.docLinkMessage}>{t(outcome)}</p>}
      </div>
    </li>
  );
}

function SyncRow({ sources }: { sources: Source[] }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const runs = sources.flatMap(({ lastRunAt }) => (lastRunAt === undefined ? [] : [lastRunAt]));
  const attention = sources.some((source) => source.result === 'failed' || source.paused);
  const queued = sources.some(({ deferredAt, paused }) => deferredAt !== undefined && !paused);
  const docs = sources.flatMap(({ id, docId, title }) => (docId === undefined ? [] : [{ id, docId, title }]));

  return (
    <li className={styles.syncItem}>
      <Link href="/sync" className={styles.syncRow}>
        <span>
          <span className={library.title}>{t('profile.data.sync')}</span>
          {(runs.length > 0 || attention) && (
            <span className={library.sub}>
              {runs.length > 0 && <span>{t('profile.data.syncLast', { time: formatRunTime(Math.max(...runs), language, timeZone) })}</span>}
              {attention && (
                <span className={styles.syncAttention}>
                  <AlertIcon />
                  {t('profile.data.syncAttention')}
                </span>
              )}
            </span>
          )}
          {queued && (
            <span className={library.sub}>
              <span>
                <strong>{t('profile.data.syncQueuedLead')}</strong> {t('profile.data.syncQueued')}
              </span>
            </span>
          )}
        </span>
        <span className={library.chevron}>
          <ChevronIcon />
        </span>
      </Link>
      {docs.length > 0 && (
        <div className={styles.syncDocs}>
          {docs.map(({ id, docId, title }) => (
            <a key={id} className={styles.syncDocLink} href={docUrl(docId)} target="_blank" rel="noopener noreferrer">
              {title ?? t('profile.docLink.untitled')}
              <span className={styles.syncDocIcon}>
                <NewTabIcon />
              </span>{' '}
              <span className={visuallyHidden}>{t('legal.newTab')}</span>
            </a>
          ))}
        </div>
      )}
    </li>
  );
}

type Run = 'idle' | 'busy' | 'failed';

function statusKey(availability: ModelAvailability, run: Run, noLessons: boolean): MessageKey | null {
  if (availability.status === 'offline') return 'profile.suggestion.offline';
  if (availability.status === 'off') return availability.service ? 'model.paused' : 'profile.suggestion.off';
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
          <p id={noteId} className={hidden ? styles.statusAlone : form.status}>
            {availability.status === 'offline' && (
              <span className={form.statusIcon}>
                <OfflineIcon />
              </span>
            )}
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
  const sources = useSources();
  const isAdmin = useAdmin() === true;
  const [docLinkConfig] = useState(() => pickerConfig(import.meta.env));
  const linkDoc = useCallable('linkDoc', LINK_DOC_TIMEOUT_MS);
  const storeGrant = useCallable('storeGrant', LINK_DOC_TIMEOUT_MS);
  const accountDeletion = useAccountDeletion();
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
  const fresh = newAnswers(data.answeredReports, useSeen(uid, data.answeredReports));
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
          {sources !== null && sources.length > 0 && <SyncRow sources={sources} />}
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
            <Link href="/profile/reports" className={styles.dataRow}>
              <span>
                <span className={library.title}>{t('profile.data.reports')}</span>
                <span className={library.sub}>{t('profile.data.reportsSub', { open: data.openReports, fresh })}</span>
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
          {isAdmin && (
            <>
              <li>
                <Link href="/diagnostics" className={styles.dataRow}>
                  <span>
                    <span className={library.title}>{t('view.diagnostics.title')}</span>
                    <span className={library.sub}>{t('profile.data.diagnosticsSub')}</span>
                  </span>
                  <span className={library.chevron}>
                    <ChevronIcon />
                  </span>
                </Link>
              </li>
              <li>
                <Link href="/admin" className={styles.dataRow}>
                  <span>
                    <span className={library.title}>{t('view.admin.title')}</span>
                    <span className={library.sub}>{t('profile.data.adminSub')}</span>
                  </span>
                  <span className={library.chevron}>
                    <ChevronIcon />
                  </span>
                </Link>
              </li>
            </>
          )}
          {docLinkConfig !== null && linkDoc.call !== null && storeGrant.call !== null && (
            <DocLinkRow config={docLinkConfig} call={linkDoc.call} storeGrant={storeGrant.call} online={linkDoc.online} />
          )}
          <li>
            <button type="button" className={deletion.row} onClick={accountDeletion.open}>
              <span>
                <span className={library.title}>{t('profile.data.deleteAccount')}</span>
                <span className={library.sub}>{t('profile.data.deleteAccountSub')}</span>
              </span>
            </button>
          </li>
        </ul>
        <div className={styles.legal}>
          <LegalLinks />
        </div>
      </section>
      <SignOut />
      <p className={styles.version}>{t('profile.version', { version: __APP_VERSION__ })}</p>
    </ViewFrame>
  );
}
