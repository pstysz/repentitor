import { parseKey } from '@repentitor/core/entry/key';
import { createContext, type JSX, type ReactNode, useContext, useId, useState } from 'react';
import { z } from 'zod';
import type { MessageKey } from '../i18n/catalogs.ts';
import { useT } from '../i18n/LanguageProvider.tsx';
import { pageOfWord } from '../learner/apply.ts';
import { useLearnerData, useTimeZone } from '../learner/LearnerData.tsx';
import type { LearnerData } from '../learner/port.ts';
import { type ModelAvailability, useModel } from '../model/ModelCalls.tsx';
import { OfflineIcon } from '../nav/icons.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { localTime } from '../profile/reminders-text.ts';
import { spinner, textButton } from '../theme/button.css.ts';
import { hidden } from '../training/session.css.ts';
import * as form from './form.css.ts';
import * as styles from './tricky.css.ts';

const explanationSchema = z.object({ memo: z.string(), compare: z.string(), examples: z.array(z.string()) });

type Explanation = z.infer<typeof explanationSchema>;

type Request = { target: { key: string; page: string | null }; entry: { prompt: string; answer: string; note: string } };

type Found = Request & { stored: unknown };

type Run = 'idle' | 'busy' | 'failed';

const ExplanationCache = createContext<Map<string, Explanation> | null>(null);

export function ExplanationsProvider({ children }: { children?: ReactNode }): JSX.Element {
  const [cache] = useState(() => new Map<string, Explanation>());
  return <ExplanationCache value={cache}>{children}</ExplanationCache>;
}

function lessonEntryOf(data: LearnerData, key: string, lessonId: string, kind: 'item' | 'exercise', id: string): Found | null {
  const lesson = data.lessons[lessonId];
  if (lesson === undefined) return null;
  const target = { key, page: null };
  if (kind === 'item') {
    const item = lesson.items.find((each) => each.id === id);
    if (item === undefined) return null;
    const answer = item.kind === 'vocab' ? item.en : item.full;
    return { target, entry: { prompt: item.native, answer, note: item.note }, stored: lesson.explanations?.items?.[id] };
  }
  const exercise = lesson.exercises.find((each) => each.id === id);
  if (exercise === undefined) return null;
  const prompt = exercise.type === 'translate' ? exercise.native : `${exercise.prompt}\n${exercise.sentence}`;
  return { target, entry: { prompt, answer: exercise.answer, note: exercise.explain }, stored: lesson.explanations?.exercises?.[id] };
}

function entryOf(data: LearnerData, key: string): Found | null {
  const parsed = parseKey(key);
  if (parsed.kind !== 'own') return lessonEntryOf(data, key, parsed.lessonId, parsed.kind, parsed.id);
  const page = pageOfWord(data, parsed.id);
  const words = page === undefined ? undefined : data.words[page];
  const word = words?.words?.[parsed.id];
  if (page === undefined || word === undefined) return null;
  return { target: { key, page }, entry: { prompt: word.native, answer: word.en, note: word.note }, stored: words?.explanations?.[parsed.id] };
}

const storedOf = (value: unknown): Explanation | null => {
  const result = explanationSchema.safeParse(value);
  return result.success ? result.data : null;
};

function viewKey(availability: ModelAvailability): MessageKey | null {
  if (availability.status === 'offline') return 'tricky.explain.offline';
  if (availability.status === 'off') return 'tricky.explain.off';
  if (availability.status === 'wait') return 'tricky.explain.wait';
  return null;
}

function lineOf(run: Run): MessageKey | null {
  if (run === 'busy') return 'tricky.explain.busy';
  if (run === 'failed') return 'tricky.explain.failed';
  return null;
}

function ExplanationText({ explanation, language }: { explanation: Explanation; language: string }): JSX.Element {
  return (
    <>
      <p className={styles.paragraph} lang={language}>
        {explanation.memo}
      </p>
      <p className={styles.paragraph} lang={language}>
        {explanation.compare}
      </p>
      <ul className={styles.examples} lang="en">
        {explanation.examples.map((example) => (
          <li key={example}>{example}</li>
        ))}
      </ul>
    </>
  );
}

export function Explain({ entryKey, title }: { entryKey: string; title: string }): JSX.Element | null {
  const t = useT();
  const learner = useLearnerData();
  const { data: profile } = useProfile();
  const { availability, call } = useModel('explain');
  const cache = useContext(ExplanationCache);
  const [run, setRun] = useState<Run>('idle');
  const lineId = useId();
  if (cache === null) throw new Error('Explain needs an ExplanationsProvider');
  const found = learner.status === 'loading' ? null : entryOf(learner.data, entryKey);
  if (found === null) return null;
  const shown = cache.get(entryKey) ?? storedOf(found.stored);
  const hide = availability.status === 'offline' || availability.status === 'off';
  if (hide && shown === null) return null;
  const busy = run === 'busy';
  const line = lineOf(run);
  const { target, entry } = found;
  const explain = async (): Promise<void> => {
    setRun('busy');
    const previous = shown === null ? null : { memo: shown.memo, compare: shown.compare, examples: shown.examples.slice(0, 3) };
    const result = await call<Explanation>({ target, entry, profile: { nativeLanguage: profile.nativeLanguage, level: profile.level }, previous });
    if (result.ok) {
      cache.set(entryKey, result.data);
      setRun('idle');
      return;
    }
    setRun(result.reason === 'failed' ? 'failed' : 'idle');
  };

  return (
    <div className={styles.explanation}>
      {shown !== null && <ExplanationText explanation={shown} language={profile.nativeLanguage} />}
      {!hide && (
        <div>
          <button
            type="button"
            className={`${textButton} ${styles.explain}`}
            disabled={busy || availability.status === 'wait'}
            aria-busy={busy ? true : undefined}
            aria-describedby={line === null ? undefined : lineId}
            onClick={explain}
          >
            {busy && <span className={spinner} aria-hidden="true" />}
            {t(shown === null ? 'tricky.explain' : 'tricky.explain.again')} <span className={hidden}>{title}</span>
          </button>
          <div role="status">
            {line !== null && (
              <p id={lineId} className={form.status}>
                {t(line)}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ExplainStatus(): JSX.Element {
  const t = useT();
  const timeZone = useTimeZone();
  const { availability } = useModel('explain');
  const key = viewKey(availability);
  return (
    <div role="status">
      {key !== null && (
        <p className={form.status}>
          {availability.status === 'offline' && (
            <span className={form.statusIcon}>
              <OfflineIcon />
            </span>
          )}
          {t(key, availability.status === 'wait' ? { time: localTime(availability.until, timeZone) } : undefined)}
        </p>
      )}
    </div>
  );
}
