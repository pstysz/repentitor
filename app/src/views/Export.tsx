import { ankiText } from '@repentitor/core/export/anki';
import { dayKey } from '@repentitor/core/stats/flush';
import { type JSX, useId, useRef, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { removedKeysOf, trainable } from '../learner/apply.ts';
import { useLearnerData, useTimeZone } from '../learner/LearnerData.tsx';
import { sortedLessons } from '../lessons/lessons.ts';
import { useCallable } from '../model/ModelCalls.tsx';
import { OfflineIcon } from '../nav/icons.tsx';
import { primary, secondary, spinner, textButton } from '../theme/button.css.ts';
import { ignoreHeldEnter, pressProps } from '../theme/press.ts';
import { plain } from '../training/session.css.ts';
import * as styles from './export.css.ts';
import * as form from './form.css.ts';
import { dataHeading } from './profile.css.ts';

const EXPORT_TIMEOUT_MS = 70_000;

const OWN_WORDS = 'own';

const ANKI_FILE_NAME = 'repentitor-anki.txt';

const REVOKE_DELAY_MS = 60_000;

type File = { name: string; text: string };

type Action = 'download' | 'show';

function save(file: File, type: string): void {
  const url = URL.createObjectURL(new Blob([file.text], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

function ShownFile({ id, file }: { id: string; file: File }): JSX.Element {
  const t = useT();
  const textRef = useRef<HTMLTextAreaElement>(null);
  return (
    <div className={styles.file}>
      <label className={form.label} htmlFor={id}>
        {file.name}
      </label>
      <textarea ref={textRef} id={id} className={styles.text} readOnly wrap="off" value={file.text} />
      <button
        type="button"
        className={`${secondary} ${styles.copy}`}
        onClick={() => {
          navigator.clipboard.writeText(file.text).catch(() => textRef.current?.select());
        }}
      >
        {t('export.copy')}
      </button>
    </div>
  );
}

function AnkiSection(): JSX.Element {
  const t = useT();
  const state = useLearnerData();
  const id = useId();
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState(false);

  let body: JSX.Element = <Loading />;
  if (state.status !== 'loading') {
    const { data } = state;
    const lessons = sortedLessons(data.lessons);
    const words = Object.values(data.words)
      .flatMap((page) => Object.values(page.words ?? {}))
      .filter(trainable)
      .sort((a, b) => b.at - a.at);
    const rows = [...lessons.map((lesson) => lesson.id), OWN_WORDS];
    const none = rows.every((row) => unchecked.has(row));
    const file = {
      name: ANKI_FILE_NAME,
      text: ankiText(
        lessons.filter((lesson) => !unchecked.has(lesson.id)),
        unchecked.has(OWN_WORDS) ? [] : words,
        removedKeysOf(data),
      ),
    };

    function select(next: ReadonlySet<string>): void {
      setUnchecked(next);
      if (rows.every((each) => next.has(each))) setShown(false);
    }

    function flip(row: string): void {
      const next = new Set(unchecked);
      if (!next.delete(row)) next.add(row);
      select(next);
    }

    const checkbox = (row: string, label: string): JSX.Element => (
      <label key={row} className={form.check}>
        <input className={form.checkbox} type="checkbox" checked={!unchecked.has(row)} onChange={() => flip(row)} />
        {label}
      </label>
    );

    body = (
      <>
        <fieldset className={styles.group}>
          <legend className={`${form.label} ${styles.legend}`}>{t('export.anki.group')}</legend>
          <div className={styles.actions}>
            <button type="button" className={textButton} onClick={() => select(new Set())}>
              {t('export.anki.selectAll')}
            </button>
            <button type="button" className={textButton} onClick={() => select(new Set(rows))}>
              {t('export.anki.selectNone')}
            </button>
          </div>
          {lessons.map((lesson) => checkbox(lesson.id, t('export.anki.lesson', { title: lesson.title, topic: lesson.topic })))}
          {checkbox(OWN_WORDS, t('export.anki.words', { count: words.length }))}
        </fieldset>
        <div role="status" className={styles.status}>
          {none && (
            <p id={`${id}-none`} className={form.status}>
              {t('export.anki.none')}
            </p>
          )}
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={secondary}
            disabled={none}
            aria-describedby={none ? `${id}-none` : undefined}
            onClick={() => save(file, 'text/plain')}
          >
            {t('export.anki.download')}
          </button>
          <button
            type="button"
            className={`${plain} ${styles.toggle}`}
            disabled={none}
            aria-describedby={none ? `${id}-none` : undefined}
            aria-expanded={shown}
            aria-controls={shown ? `${id}-text` : undefined}
            onClick={() => setShown(!shown)}
            onKeyDown={ignoreHeldEnter}
          >
            {t('export.show')}
          </button>
        </div>
        {shown && <ShownFile id={`${id}-text`} file={file} />}
      </>
    );
  }

  return (
    <section className={styles.section} aria-labelledby={`${id}-anki`}>
      <h2 id={`${id}-anki`} className={dataHeading}>
        {t('export.anki.title')}
      </h2>
      {body}
    </section>
  );
}

export function Export(): JSX.Element {
  const t = useT();
  const timeZone = useTimeZone();
  const { online, call } = useCallable('exportData', EXPORT_TIMEOUT_MS);
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<'export.failed' | 'export.limit' | null>(null);
  const [shown, setShown] = useState(false);
  const disabled = !online || call === null || busy !== null;

  async function load(action: Action): Promise<File | null> {
    if (file !== null) return file;
    if (call === null) return null;
    setBusy(action);
    setError(null);
    try {
      const result = (await call(undefined)) as { exportedAt: string };
      const next = { name: `repentitor-export-${dayKey(Date.parse(result.exportedAt), timeZone)}.json`, text: JSON.stringify(result, null, 2) };
      setFile(next);
      return next;
    } catch (failure) {
      setError((failure as { code?: unknown }).code === 'functions/resource-exhausted' ? 'export.limit' : 'export.failed');
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function download(): Promise<void> {
    const loaded = await load('download');
    if (loaded !== null) save(loaded, 'application/json');
  }

  async function toggle(): Promise<void> {
    if (shown) return setShown(false);
    if ((await load('show')) !== null) setShown(true);
  }

  return (
    <ViewFrame title={t('view.export.title')} back="/profile">
      <section className={styles.section} aria-labelledby={`${id}-all`}>
        <h2 id={`${id}-all`} className={dataHeading}>
          {t('export.all.title')}
        </h2>
        <p className={styles.lead}>{t('export.all.lead')}</p>
        <div role="status" className={styles.status}>
          {!online && (
            <p id={`${id}-offline`} className={form.status}>
              <span className={form.statusIcon}>
                <OfflineIcon />
              </span>
              {t('export.offline')}
            </p>
          )}
        </div>
        <button
          type="button"
          className={`${primary} ${form.submit}`}
          {...pressProps(disabled, download)}
          aria-busy={busy === 'download' ? true : undefined}
          aria-describedby={online ? undefined : `${id}-offline`}
        >
          {busy === 'download' && <span className={spinner} aria-hidden="true" />}
          {t('export.all.download')}
        </button>
        <button
          type="button"
          className={`${plain} ${styles.toggle}`}
          {...pressProps(disabled, toggle)}
          aria-busy={busy === 'show' ? true : undefined}
          aria-describedby={online ? undefined : `${id}-offline`}
          aria-expanded={shown}
          aria-controls={shown ? `${id}-text` : undefined}
        >
          {busy === 'show' && <span className={spinner} aria-hidden="true" />}
          {t('export.show')}
        </button>
        <div role="status" className={styles.status}>
          {error !== null && <p className={form.status}>{t(error)}</p>}
        </div>
        {shown && file !== null && <ShownFile id={`${id}-text`} file={file} />}
      </section>
      <AnkiSection />
    </ViewFrame>
  );
}
