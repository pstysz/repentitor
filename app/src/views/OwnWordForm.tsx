import type { Word } from '@repentitor/core/store/words';
import { type FormEvent, type JSX, useId, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useLearnerData, useTraining } from '../learner/LearnerData.tsx';
import { Notice } from '../notices/Notice.tsx';
import { nativeLanguageName } from '../profile/languages.ts';
import { useProfile } from '../profile/ProfileGate.tsx';
import { destructive, primary, secondary } from '../theme/button.css.ts';
import * as form from './form.css.ts';
import { meta } from './removed.css.ts';
import * as styles from './words.css.ts';

type Fields = Omit<Word, 'at'>;

const WORDS = '/library/words';
const SLOTS = [0, 1, 2] as const;
const blank: Fields = { native: '', en: '', example: '', note: '', accept: [] };

function WordForm({ id, initial }: { id: string | null; initial: Fields }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const { data: profile } = useProfile();
  const trainer = useTraining();
  const [, navigate] = useLocation();
  const field = useId();
  const [native, setNative] = useState(initial.native);
  const [en, setEn] = useState(initial.en);
  const [example, setExample] = useState(initial.example);
  const [note, setNote] = useState(initial.note);
  const [variants, setVariants] = useState(() => SLOTS.map((slot) => initial.accept[slot] ?? ''));
  const [confirming, setConfirming] = useState(false);
  const name = nativeLanguageName(language, profile.nativeLanguage);
  const ready = trainer !== null && native.trim() !== '';

  function submit(event: FormEvent): void {
    event.preventDefault();
    if (!ready) return;
    trainer.saveWord(id, {
      native: native.trim(),
      en: en.trim(),
      example: example.trim(),
      note: note.trim(),
      accept: variants.map((variant) => variant.trim()).filter((variant) => variant !== ''),
    });
    navigate(WORDS);
  }

  return (
    <ViewFrame title={t(id === null ? 'words.add' : 'word.edit')} back={WORDS}>
      <form className={form.form} onSubmit={submit}>
        <div className={form.field}>
          <label className={form.label} htmlFor={`${field}-native`}>
            {name.charAt(0).toLocaleUpperCase(language) + name.slice(1)} <span className={styles.required}>{t('word.required')}</span>
          </label>
          <input
            id={`${field}-native`}
            className={form.input}
            type="text"
            required
            value={native}
            onChange={(event) => setNative(event.target.value)}
          />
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
            onChange={(event) => setEn(event.target.value)}
          />
          <p id={`${field}-en-help`} className={form.help}>
            {t('word.english.help')}
          </p>
        </div>
        <div className={form.field}>
          <label className={form.label} htmlFor={`${field}-example`}>
            {t('word.example')}
          </label>
          <input
            id={`${field}-example`}
            className={form.input}
            type="text"
            lang="en"
            value={example}
            onChange={(event) => setExample(event.target.value)}
          />
        </div>
        <div className={form.field}>
          <label className={form.label} htmlFor={`${field}-note`}>
            {t('word.note')}
          </label>
          <textarea id={`${field}-note`} className={styles.textarea} value={note} onChange={(event) => setNote(event.target.value)} />
        </div>
        <fieldset className={styles.group} aria-describedby={`${field}-accept-help`}>
          <legend id={`${field}-accept`} className={`${form.label} ${styles.legend}`}>
            {t('word.accept')}
          </legend>
          {SLOTS.map((slot) => (
            <input
              key={slot}
              className={form.input}
              type="text"
              lang="en"
              aria-labelledby={`${field}-accept`}
              placeholder={t('word.accept.placeholder')}
              value={variants[slot]}
              onChange={(event) => setVariants((current) => current.map((each, at) => (at === slot ? event.target.value : each)))}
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
          {confirming && <p className={meta}>{t('word.deleteNote')}</p>}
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
