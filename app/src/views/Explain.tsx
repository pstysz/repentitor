import { parseKey } from '@repentitor/core/entry/key';
import { createContext, type JSX, type ReactNode, type RefObject, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { z } from 'zod';
import type { MessageKey } from '../i18n/catalogs.ts';
import { useT } from '../i18n/LanguageProvider.tsx';
import { pageOfWord } from '../learner/apply.ts';
import { useLearnerData, useTimeZone } from '../learner/LearnerData.tsx';
import type { LearnerData } from '../learner/port.ts';
import { type ModelAvailability, type ModelResult, useModel } from '../model/ModelCalls.tsx';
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

type Run = 'idle' | 'busy' | 'done' | 'failed';

type Fresh = { explanation: Explanation; base: Explanation | null };

type Cache = { fresh: Map<string, Fresh>; latest: RefObject<LearnerData | null> };

const ExplanationCache = createContext<Cache | null>(null);

export function ExplanationsProvider({ children }: { children?: ReactNode }): JSX.Element {
  const { uid } = useProfile();
  const learner = useLearnerData();
  const latest = useRef<LearnerData | null>(null);
  const [owner, setOwner] = useState(uid);
  const [fresh, setFresh] = useState(() => new Map<string, Fresh>());
  useLayoutEffect(() => {
    latest.current = learner.status === 'loading' ? null : learner.data;
  });
  if (owner !== uid) {
    setOwner(uid);
    setFresh(new Map());
  }
  const cache = useMemo(() => ({ fresh, latest }), [fresh]);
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

const textOf = (explanation: Explanation | null): string =>
  JSON.stringify(explanation === null ? null : [explanation.memo, explanation.compare, explanation.examples]);

const currentOf = (data: LearnerData | null, key: string): Explanation | null => (data === null ? null : storedOf(entryOf(data, key)?.stored));

const freshOf = (fresh: Fresh | undefined, stored: Explanation | null): Explanation | null =>
  fresh !== undefined && textOf(fresh.base) === textOf(stored) ? fresh.explanation : null;

function viewKey(availability: ModelAvailability): MessageKey | null {
  if (availability.status === 'offline') return 'tricky.explain.offline';
  if (availability.status === 'off') return 'tricky.explain.off';
  if (availability.status === 'wait') return 'tricky.explain.wait';
  return null;
}

function lineOf(run: Run, fresh: boolean): MessageKey | null {
  if (run === 'busy') return 'tricky.explain.busy';
  if (run === 'done' && fresh) return 'tricky.explain.done';
  if (run === 'failed') return 'tricky.explain.failed';
  return null;
}

function describedByOf(availability: ModelAvailability, statusId: string, line: MessageKey | null, lineId: string): string | undefined {
  const ids = [availability.status === 'wait' ? statusId : null, line === null ? null : lineId];
  return ids.filter((id) => id !== null).join(' ') || undefined;
}

function keepFocus(result: ModelResult<Explanation>, lead: HTMLElement | null): void {
  const hides = (!result.ok && result.reason === 'off') || !navigator.onLine;
  const active = document.activeElement;
  const lost = active === document.body || active?.classList.contains(styles.explain) === true;
  if (hides && lost) lead?.focus();
}

const keyedOf = (examples: readonly string[]): { example: string; key: string }[] => {
  const seen = new Map<string, number>();
  return examples.map((example) => {
    const count = (seen.get(example) ?? 0) + 1;
    seen.set(example, count);
    return { example, key: `${count}:${example}` };
  });
};

function ExplanationText({ explanation, language }: { explanation: Explanation; language: string }): JSX.Element {
  return (
    <>
      {explanation.memo !== '' && (
        <p className={styles.paragraph} lang={language}>
          {explanation.memo}
        </p>
      )}
      {explanation.compare !== '' && (
        <p className={styles.paragraph} lang={language}>
          {explanation.compare}
        </p>
      )}
      {explanation.examples.length > 0 && (
        <ul className={styles.examples} lang="en">
          {keyedOf(explanation.examples).map(({ example, key }) => (
            <li key={key}>{example}</li>
          ))}
        </ul>
      )}
    </>
  );
}

type ExplainProps = { entryKey: string; title: string; statusId: string; leadRef: RefObject<HTMLElement | null> };

export function Explain({ entryKey, title, statusId, leadRef }: ExplainProps): JSX.Element | null {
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
  const stored = storedOf(found.stored);
  const fresh = freshOf(cache.fresh.get(entryKey), stored);
  const shown = fresh ?? stored;
  const hide = availability.status === 'offline' || availability.status === 'off';
  if (hide && shown === null) return null;
  const busy = run === 'busy';
  const line = lineOf(run, fresh !== null);
  const describedBy = describedByOf(availability, statusId, line, lineId);
  const { target, entry } = found;
  const explain = async (): Promise<void> => {
    setRun('busy');
    const previous = shown === null ? null : { memo: shown.memo, compare: shown.compare, examples: shown.examples.slice(0, 3) };
    const result = await call<Explanation>({ target, entry, profile: { nativeLanguage: profile.nativeLanguage, level: profile.level }, previous });
    keepFocus(result, leadRef.current);
    if (result.ok) {
      cache.fresh.set(entryKey, { explanation: result.data, base: currentOf(cache.latest.current, entryKey) });
      setRun('done');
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
            aria-describedby={describedBy}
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

export function ExplainStatus({ id }: { id: string }): JSX.Element {
  const t = useT();
  const timeZone = useTimeZone();
  const { availability } = useModel('explain');
  const key = viewKey(availability);
  return (
    <div role="status">
      {key !== null && (
        <p id={id} className={form.status}>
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
