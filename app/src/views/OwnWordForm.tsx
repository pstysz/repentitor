import type { Word } from '@repentitor/core/store/words';
import { type ChangeEvent, type FormEvent, type JSX, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import type { MessageKey } from '../i18n/catalogs.ts';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useLearnerData, useTimeZone, useTraining } from '../learner/LearnerData.tsx';
import { type ModelAvailability, useModel } from '../model/ModelCalls.tsx';
import { OfflineIcon } from '../nav/icons.tsx';
import { Notice } from '../notices/Notice.tsx';
import { nativeLanguageName } from '../profile/languages.ts';
import { useProfile } from '../profile/ProfileGate.tsx';
import { localTime } from '../profile/reminders-text.ts';
import { destructive, primary, secondary, spinner } from '../theme/button.css.ts';
import { pressProps, useFocusFallback } from '../theme/press.ts';
import * as form from './form.css.ts';
import * as styles from './words.css.ts';

type Fields = Omit<Word, 'at'>;

type Run = 'idle' | 'busy' | 'failed' | 'done';

const WORDS = '/library/words';
const SLOTS = [0, 1, 2] as const;
const blank: Fields = { native: '', en: '', example: '', note: '', accept: [] };

const fill = (sent: string, current: string, suggested: string): string => (sent === '' && current.trim() === '' ? suggested : current);

function statusKey(availability: ModelAvailability, run: Run, noNative: boolean, full: boolean): MessageKey | null {
  if (availability.status === 'offline') return 'word.suggest.offline';
  if (availability.status === 'off') return availability.service ? 'model.paused' : 'word.suggest.off';
  if (run === 'busy') return 'word.suggest.busy';
  if (availability.status === 'wait') return 'word.suggest.wait';
  if (run === 'done') return 'word.suggest.done';
  if (noNative) return 'word.suggest.blank';
  if (full) return 'word.suggest.full';
  if (run === 'failed') return 'word.suggest.failed';
  return null;
}

function WordForm({ id, initial }: { id: string | null; initial: Fields }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const { data: profile } = useProfile();
  const trainer = useTraining();
  const { availability, call } = useModel('suggestWord');
  const [, navigate] = useLocation();
  const field = useId();
  const statusRef = useRef<HTMLDivElement>(null);
  const suggestRef = useFocusFallback(statusRef);
  const [native, setNative] = useState(initial.native);
  const liveNative = useRef(initial.native);
  const [en, setEn] = useState(initial.en);
  const [example, setExample] = useState(initial.example);
  const [note, setNote] = useState(initial.note);
  const [variants, setVariants] = useState(() => SLOTS.map((slot) => initial.accept[slot] ?? ''));
  const [confirming, setConfirming] = useState(false);
  const [run, setRun] = useState<Run>('idle');
  const name = nativeLanguageName(language, profile.nativeLanguage);
  const word: Fields = {
    native: native.trim(),
    en: en.trim(),
    example: example.trim(),
    note: note.trim(),
    accept: variants.map((variant) => variant.trim()).filter((variant) => variant !== ''),
  };
  const ready = trainer !== null && word.native !== '';
  const full = word.en !== '' && word.example !== '' && word.note !== '' && word.accept.length > 0;
  const hidden = availability.status === 'offline' || availability.status === 'off';
  const busy = run === 'busy';
  const key = statusKey(availability, run, word.native === '', full);

  function change(set: (value: string) => void): (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void {
    return (event) => {
      set(event.target.value);
      setRun((current) => (current === 'done' || current === 'failed' ? 'idle' : current));
    };
  }

  async function suggest(): Promise<void> {
    setRun('busy');
    const result = await call<Omit<Fields, 'native'>>({ word, profile: { nativeLanguage: profile.nativeLanguage, level: profile.level } });
    if (!result.ok) {
      setRun(result.reason === 'failed' ? 'failed' : 'idle');
      return;
    }
    if (liveNative.current.trim() !== word.native) {
      setRun('idle');
      return;
    }
    const { data } = result;
    setEn((current) => fill(word.en, current, data.en));
    setExample((current) => fill(word.example, current, data.example));
    setNote((current) => fill(word.note, current, data.note));
    setVariants((current) =>
      word.accept.length === 0 && current.every((variant) => variant.trim() === '') ? SLOTS.map((slot) => data.accept[slot] ?? '') : current,
    );
    setRun('done');
  }

  function submit(event: FormEvent): void {
    event.preventDefault();
    if (!ready) return;
    trainer.saveWord(id, word);
    navigate(WORDS);
  }

  return (
    <ViewFrame title={t(id === null ? 'words.add' : 'word.edit')} back={WORDS}>
      <form className={form.form} onSubmit={submit}>
        <div>
          <div className={form.field}>
            <label className={form.label} htmlFor={`${field}-native`}>
              {name.charAt(0).toLocaleUpperCase(language) + name.slice(1)} <span className={styles.required}>{t('word.required')}</span>
            </label>
            <input
              id={`${field}-native`}
              className={form.input}
              type="text"
              lang={profile.nativeLanguage}
              dir="auto"
              required
              value={native}
              onChange={change((value) => {
                liveNative.current = value;
                setNative(value);
              })}
            />
          </div>
          {!hidden && (
            <div className={styles.suggest}>
              <button
                type="button"
                className={`${secondary} ${form.submit}`}
                ref={suggestRef}
                aria-busy={busy ? true : undefined}
                aria-describedby={key === null ? undefined : `${field}-suggest`}
                {...pressProps(busy || availability.status === 'wait' || word.native === '' || full, suggest)}
              >
                {busy && <span className={spinner} aria-hidden="true" />}
                {t('word.suggest')}
              </button>
            </div>
          )}
          <div ref={statusRef} tabIndex={-1} role="status">
            {key !== null && (
              <p id={`${field}-suggest`} className={form.status}>
                {availability.status === 'offline' && (
                  <span className={form.statusIcon}>
                    <OfflineIcon />
                  </span>
                )}
                {t(key, availability.status === 'wait' ? { time: localTime(availability.until, timeZone) } : undefined)}
              </p>
            )}
          </div>
        </div>
        <div className={form.field}>
          <label className={form.label} htmlFor={`${field}-en`}>
            {t('word.english')}
          </label>
          <input
            id={`${field}-en`}
            className={form.input}
            type="text"
            lang="en"
            aria-describedby={`${field}-en-help`}
            value={en}
            onChange={change(setEn)}
          />
          <p id={`${field}-en-help`} className={form.help}>
            {t('word.english.help')}
          </p>
        </div>
        <div className={form.field}>
          <label className={form.label} htmlFor={`${field}-example`}>
            {t('word.example')}
          </label>
          <input id={`${field}-example`} className={form.input} type="text" lang="en" value={example} onChange={change(setExample)} />
        </div>
        <div className={form.field}>
          <label className={form.label} htmlFor={`${field}-note`}>
            {t('word.note')}
          </label>
          <textarea
            id={`${field}-note`}
            className={styles.textarea}
            lang={profile.nativeLanguage}
            dir="auto"
            value={note}
            onChange={change(setNote)}
          />
        </div>
        <fieldset className={styles.group} aria-describedby={`${field}-accept-help`}>
          <legend id={`${field}-accept`} className={`${form.label} ${styles.legend}`}>
            {t('word.accept')}
          </legend>
          {SLOTS.map((slot) => (
            <input
              key={slot}
              className={styles.variant}
              type="text"
              lang="en"
              aria-labelledby={`${field}-accept`}
              placeholder={t('word.accept.placeholder')}
              value={variants[slot]}
              onChange={change((value) => setVariants((current) => current.map((each, at) => (at === slot ? value : each))))}
            />
          ))}
          <p id={`${field}-accept-help`} className={form.help}>
            {t('word.accept.help')}
          </p>
        </fieldset>
        <button type="submit" className={`${primary} ${form.submit}`} disabled={!ready}>
          {t('word.save')}
        </button>
      </form>
      {id !== null && (
        <div className={styles.deletion}>
          <button
            type="button"
            className={destructive}
            disabled={trainer === null}
            onClick={() => {
              if (!confirming) return setConfirming(true);
              trainer?.deleteWord(id);
              navigate(WORDS);
            }}
          >
            {t(confirming ? 'word.confirm' : 'word.delete')}
          </button>
          {confirming && <p className={styles.note}>{t('word.deleteNote')}</p>}
        </div>
      )}
    </ViewFrame>
  );
}

export function OwnWordForm({ id }: { id: string | null }): JSX.Element {
  const t = useT();
  const learner = useLearnerData();
  if (id === null) return <WordForm id={null} initial={blank} />;
  const pages = learner.status === 'loading' ? [] : Object.values(learner.data.words);
  const word = pages.flatMap((page) => (page.words !== undefined && Object.hasOwn(page.words, id) ? [page.words[id] as Word] : []))[0];
  if (word === undefined) {
    const settled = learner.status === 'fresh' || learner.status === 'offline';
    return (
      <ViewFrame title={t('word.edit')} back={WORDS}>
        {settled ? (
          <Notice
            tone="info"
            title={t('words.unknown')}
            actions={
              <Link href={WORDS} className={secondary}>
                {t('words.toWords')}
              </Link>
            }
          />
        ) : (
          <Loading />
        )}
      </ViewFrame>
    );
  }
  return <WordForm id={id} initial={word} />;
}
