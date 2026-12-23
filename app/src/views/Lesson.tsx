import { Tabs } from '@base-ui/react/tabs';
import { exerciseKey, itemKey } from '@repentitor/core/entry/key';
import { mulberry32 } from '@repentitor/core/hint/ladder';
import { lessonCards, type SessionCard } from '@repentitor/core/session/card';
import { withoutModelCards } from '@repentitor/core/session/mix';
import { withoutRemoved } from '@repentitor/core/session/removed';
import { isNew, type LessonPart, lessonSet } from '@repentitor/core/session/sets';
import { type JSX, type ReactNode, useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { removalsOf, removedKeysOf, statesOf } from '../learner/apply.ts';
import { useLearnerData, useTraining } from '../learner/LearnerData.tsx';
import { chip } from '../lessons/chip.css.ts';
import { GrammarCard } from '../lessons/GrammarCard.tsx';
import * as grammar from '../lessons/grammar.css.ts';
import { useLastLesson } from '../lessons/LastLesson.tsx';
import { CorrectionRow, ExerciseRow, VocabRow } from '../lessons/LessonRows.tsx';
import { formatLessonDate, lastResult } from '../lessons/lessons.ts';
import type { RowProps } from '../lessons/TaskRow.tsx';
import * as rows from '../lessons/task-row.css.ts';
import { useModel } from '../model/ModelCalls.tsx';
import { Notice } from '../notices/Notice.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { ReportForm } from '../reports/ReportForm.tsx';
import { secondary } from '../theme/button.css.ts';
import { canAsk } from '../training/availability-note.ts';
import { TrainingSession } from '../training/TrainingSession.tsx';
import * as styles from './lesson.css.ts';

type Tab = 'corrections' | 'vocabulary' | 'grammar' | 'exercises';

export function Lesson({ id }: { id: string }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const native = useProfile().data.nativeLanguage;
  const learner = useLearnerData();
  const [, setLastLesson] = useLastLesson();
  const [chosen, setChosen] = useState<Tab | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const trainer = useTraining();
  const available = canAsk(useModel('check').availability);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const [started, setStarted] = useState<SessionCard[] | null>(null);
  const [reported, setReported] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);

  useEffect(() => setLastLesson(id), [id, setLastLesson]);

  const data = learner.status === 'loading' ? undefined : learner.data;
  const lesson = data !== undefined && Object.hasOwn(data.lessons, id) ? data.lessons[id] : undefined;
  if (data === undefined || lesson === undefined) {
    const settled = learner.status === 'fresh' || learner.status === 'offline';
    return (
      <ViewFrame title={t('view.lesson.title')} back="/library">
        {settled ? (
          <Notice
            tone="info"
            title={t('lesson.unknown')}
            actions={
              <Link href="/library" className={secondary}>
                {t('lesson.toLibrary')}
              </Link>
            }
          />
        ) : (
          <Loading />
        )}
      </ViewFrame>
    );
  }

  if (started !== null) {
    return (
      <TrainingSession
        cards={started}
        mode="lesson"
        onExit={() => {
          setSeed(Math.floor(Math.random() * 2 ** 32));
          setStarted(null);
        }}
      />
    );
  }

  const cards = withoutModelCards(withoutRemoved(lessonCards(lesson), removedKeysOf(data)), available);
  const practise = (part: LessonPart, className: string): JSX.Element => {
    const set = lessonSet(cards, part, mulberry32(seed));
    return (
      <button type="button" className={className} disabled={trainer === null || set.length === 0} onClick={() => setStarted(set)}>
        {t(`lesson.practise.${part}`)}
      </button>
    );
  };
  const progress = data?.progress[id];
  const removals = removalsOf(data);
  const states = statesOf(data);
  const row = (key: string, entryKey: string): RowProps => ({
    expanded: expanded.has(key),
    onToggle: () =>
      setExpanded((current) => {
        const next = new Set(current);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    removal: {
      at: removals[entryKey] ?? null,
      ready: trainer !== null,
      onRemove: () => trainer?.remove(entryKey),
      onRestore: () => trainer?.restore(entryKey),
    },
    hard: {
      state: states[entryKey]?.hard?.state ?? null,
      reviewed: !isNew(states[entryKey] ?? null),
      onToggle: () => trainer?.setHard(entryKey, states[entryKey]?.hard?.state !== 'hard'),
    },
    onReport: () => {
      setReported(entryKey);
      setReporting(true);
    },
  });

  const corrections = lesson.items.filter((item) => item.kind === 'correction');
  const vocabulary = lesson.items.filter((item) => item.kind === 'vocab');
  const panels: { tab: Tab; count: number; content: ReactNode }[] = [
    {
      tab: 'corrections',
      count: corrections.length,
      content: (
        <>
          {practise('corrections', styles.panelAction)}
          <ul className={rows.list}>
            {corrections.map((item) => (
              <CorrectionRow
                key={item.id}
                item={item}
                result={lastResult(progress?.items?.[item.id])}
                {...row(`items:${item.id}`, itemKey(id, item.id))}
              />
            ))}
          </ul>
        </>
      ),
    },
    {
      tab: 'vocabulary',
      count: vocabulary.length,
      content: (
        <>
          {practise('vocabulary', styles.panelAction)}
          <ul className={rows.list}>
            {vocabulary.map((item) => (
              <VocabRow
                key={item.id}
                item={item}
                result={lastResult(progress?.items?.[item.id])}
                {...row(`items:${item.id}`, itemKey(id, item.id))}
              />
            ))}
          </ul>
        </>
      ),
    },
    {
      tab: 'grammar',
      count: lesson.grammar.length,
      content: (
        <div className={grammar.cards}>
          {lesson.grammar.map((rule) => (
            <GrammarCard key={rule.id} rule={rule} />
          ))}
        </div>
      ),
    },
    {
      tab: 'exercises',
      count: lesson.exercises.length,
      content: (
        <>
          {practise('exercises', styles.panelAction)}
          <ul className={rows.list}>
            {lesson.exercises.map((exercise) => (
              <ExerciseRow
                key={exercise.id}
                exercise={exercise}
                result={lastResult(progress?.exercises?.[exercise.id])}
                {...row(`exercises:${exercise.id}`, exerciseKey(id, exercise.id))}
              />
            ))}
          </ul>
        </>
      ),
    },
  ];
  const shown = panels.filter((panel) => panel.count > 0);
  const selected = shown.find((panel) => panel.tab === chosen)?.tab ?? shown[0]?.tab;
  const line = selected === 'grammar' ? 'grammar' : 'items';

  return (
    <ViewFrame title={lesson.title} back="/library" roundel={lesson} line={line}>
      <div className={styles.head}>
        <p className={styles.topic} lang={native} dir="auto">
          {lesson.topic}
        </p>
        <p className={styles.meta}>
          <span>{formatLessonDate(lesson.date, lesson.dateApprox, language)}</span>
          {lesson.kind === 'homework' && <span className={chip.plain}>{t('library.homework')}</span>}
        </p>
      </div>
      {practise('all', styles.practiseAll)}
      {selected !== undefined && (
        <Tabs.Root value={selected} onValueChange={(value: Tab) => setChosen(value)}>
          <Tabs.List className={styles.tabs}>
            {shown.map((panel) => (
              <Tabs.Tab key={panel.tab} value={panel.tab} className={styles.tab}>
                {t(`lesson.tab.${panel.tab}`)} <span className={styles.count}>{panel.count}</span>
              </Tabs.Tab>
            ))}
          </Tabs.List>
          {shown.map((panel) => (
            <Tabs.Panel key={panel.tab} value={panel.tab} className={styles.panel}>
              {panel.content}
            </Tabs.Panel>
          ))}
        </Tabs.Root>
      )}
      {reported !== null && <ReportForm open={reporting} entryKey={reported} answer={null} line={line} onClose={() => setReporting(false)} />}
    </ViewFrame>
  );
}
