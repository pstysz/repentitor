import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { JSX } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { CapsText } from './CapsText.tsx';
import { chip } from './chip.css.ts';
import { Field, type RowProps, TaskRow } from './TaskRow.tsx';
import * as styles from './task-row.css.ts';

type Item = LessonDoc['items'][number];
type Result = 'wrong' | 'done' | null;

function ResultChip({ result }: { result: Result }): JSX.Element | null {
  const t = useT();
  if (result === null) return null;
  return <span className={result === 'wrong' ? chip.bad : chip.ok}>{t(`lesson.result.${result}`)}</span>;
}

function Chips({ source, result }: { source: Item['source']; result: Result }): JSX.Element {
  const t = useT();
  return (
    <div className={styles.chips}>
      <span className={chip.plain}>{t(`lesson.source.${source}`)}</span>
      <ResultChip result={result} />
    </div>
  );
}

export function CorrectionRow({ item, result, ...row }: { item: Extract<Item, { kind: 'correction' }>; result: Result } & RowProps): JSX.Element {
  const t = useT();
  const native = useProfile().data.nativeLanguage;
  return (
    <TaskRow
      title={
        <span lang="en">
          <CapsText text={item.full} ok />
        </span>
      }
      sub={
        <span lang={native} dir="auto">
          {item.native}
        </span>
      }
      {...row}
    >
      {item.wrong !== undefined ? (
        <Field label={t('lesson.detail.wrong')}>
          <span lang="en" className={styles.wrong}>
            {item.wrong}
          </span>
        </Field>
      ) : (
        item.context !== undefined &&
        item.context !== item.full && (
          <Field label={t('lesson.detail.example')}>
            <span lang="en">
              <CapsText text={item.context} ok />
            </span>
          </Field>
        )
      )}
      {item.note !== '' && (
        <Field label={t('lesson.detail.note')}>
          <span lang={native} dir="auto">
            {item.note}
          </span>
        </Field>
      )}
      <Chips source={item.source} result={result} />
    </TaskRow>
  );
}

export function VocabRow({ item, result, ...row }: { item: Extract<Item, { kind: 'vocab' }>; result: Result } & RowProps): JSX.Element {
  const t = useT();
  const native = useProfile().data.nativeLanguage;
  return (
    <TaskRow
      title={<span lang="en">{item.en}</span>}
      sub={
        <span lang={native} dir="auto">
          {item.native}
        </span>
      }
      {...row}
    >
      {item.context !== undefined && (
        <Field label={t('lesson.detail.example')}>
          <span lang="en">
            <CapsText text={item.context} ok />
          </span>
        </Field>
      )}
      {item.note !== '' && (
        <Field label={t('lesson.detail.note')}>
          <span lang={native} dir="auto">
            {item.note}
          </span>
        </Field>
      )}
      <Chips source={item.source} result={result} />
    </TaskRow>
  );
}

export function ExerciseRow({ exercise, result, ...row }: { exercise: LessonDoc['exercises'][number]; result: Result } & RowProps): JSX.Element {
  const t = useT();
  const native = useProfile().data.nativeLanguage;
  return (
    <TaskRow
      title={
        exercise.type === 'translate' ? (
          <span lang={native} dir="auto">
            {exercise.native}
          </span>
        ) : (
          <span lang="en">{exercise.sentence}</span>
        )
      }
      sub={result === null ? undefined : <ResultChip result={result} />}
      {...row}
    >
      <Field label={t('lesson.detail.task')}>
        <span lang={native} dir="auto">
          {exercise.prompt}
        </span>
      </Field>
      <Field label={t('lesson.detail.note')}>
        <span lang={native} dir="auto">
          {exercise.explain}
        </span>
      </Field>
    </TaskRow>
  );
}
