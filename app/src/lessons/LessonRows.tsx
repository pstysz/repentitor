import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { JSX } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { CapsText } from './CapsText.tsx';
import { chip } from './chip.css.ts';
import { Field, type RowState, TaskRow } from './TaskRow.tsx';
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

export function CorrectionRow({ item, result, ...row }: { item: Extract<Item, { kind: 'correction' }>; result: Result } & RowState): JSX.Element {
  const t = useT();
  return (
    <TaskRow title={<CapsText text={item.full} ok />} sub={item.native} {...row}>
      {item.wrong !== undefined ? (
        <Field label={t('lesson.detail.wrong')}>
          <span className={styles.wrong}>{item.wrong}</span>
        </Field>
      ) : (
        item.context !== undefined &&
        item.context !== item.full && (
          <Field label={t('lesson.detail.example')}>
            <CapsText text={item.context} ok />
          </Field>
        )
      )}
      {item.note !== '' && <Field label={t('lesson.detail.note')}>{item.note}</Field>}
      <Chips source={item.source} result={result} />
    </TaskRow>
  );
}

export function VocabRow({ item, result, ...row }: { item: Extract<Item, { kind: 'vocab' }>; result: Result } & RowState): JSX.Element {
  const t = useT();
  return (
    <TaskRow title={item.en} sub={item.native} {...row}>
      <Field label={t('lesson.detail.example')}>
        <CapsText text={item.context} ok />
      </Field>
      {item.note !== '' && <Field label={t('lesson.detail.note')}>{item.note}</Field>}
      <Chips source={item.source} result={result} />
    </TaskRow>
  );
}

export function ExerciseRow({ exercise, result, ...row }: { exercise: LessonDoc['exercises'][number]; result: Result } & RowState): JSX.Element {
  const t = useT();
  return (
    <TaskRow
      title={exercise.type === 'translate' ? exercise.native : exercise.sentence}
      sub={result === null ? undefined : <ResultChip result={result} />}
      {...row}
    >
      <Field label={t('lesson.detail.task')}>{exercise.prompt}</Field>
      <Field label={t('lesson.detail.note')}>{exercise.explain}</Field>
    </TaskRow>
  );
}
