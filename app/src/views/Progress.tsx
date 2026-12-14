import { itemKey, parseKey } from '@repentitor/core/entry/key';
import { mulberry32 } from '@repentitor/core/hint/ladder';
import type { SessionCard } from '@repentitor/core/session/card';
import { withoutModelCards } from '@repentitor/core/session/mix';
import { dayKey } from '@repentitor/core/stats/flush';
import { intervalHistogram } from '@repentitor/core/stats/interval';
import {
  activityOf,
  kpisOf,
  minutesPerWeekOf,
  type ProgressEntry,
  retentionOf,
  weakestOf,
  weakSet,
  weeklyAccuracyOf,
} from '@repentitor/core/stats/progress';
import { forecastOf } from '@repentitor/core/stats/summary';
import { type JSX, type ReactNode, useState } from 'react';
import { Link } from 'wouter';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { entryKeysOf, itemKeysOf, statesOf } from '../learner/apply.ts';
import { useLearnerData, useTimeZone, useTraining } from '../learner/LearnerData.tsx';
import type { LearnerData } from '../learner/port.ts';
import { formatLessonDate } from '../lessons/lessons.ts';
import { Roundel } from '../lessons/Roundel.tsx';
import { useModel } from '../model/ModelCalls.tsx';
import { SyncNote } from '../offline/SyncNote.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { secondary } from '../theme/button.css.ts';
import { canAsk } from '../training/availability-note.ts';
import { cardsOf } from '../training/cards.ts';
import { hidden } from '../training/session.css.ts';
import { TrainingSession } from '../training/TrainingSession.tsx';
import { BarChart } from './progress/BarChart.tsx';
import { Calendar } from './progress/Calendar.tsx';
import type { AxisLabel } from './progress/ChartTip.tsx';
import { LineChart } from './progress/LineChart.tsx';
import { StackedBars } from './progress/StackedBars.tsx';
import * as styles from './progress.css.ts';

const WEEK_LABELS = [0, 4, 8, 11];
const MONDAY = '2026-11-16';

const addDays = (day: string, days: number): string => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const formatDay = (day: string, language: string, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(language, { ...options, timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

export function Kpi({ label, value, unit }: { label: string; value: string; unit: ReactNode }): JSX.Element {
  return (
    <div className={styles.kpi}>
      <dt className={styles.kpiLabel}>{label}</dt>
      <dd className={styles.kpiValue}>{value}</dd>
      <dd className={styles.kpiUnit}>{unit}</dd>
    </div>
  );
}

export function Section({ title, caption, children }: { title: string; caption: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <section>
      <h2 className={styles.subhead}>{title}</h2>
      {children}
      {caption}
    </section>
  );
}

const entriesOf = (data: LearnerData): ProgressEntry[] => {
  const tags = new Map(
    Object.values(data.lessons).flatMap((lesson) => lesson.items.map((item) => [itemKey(lesson.id, item.id), item.tags] as const)),
  );
  return cardsOf(data).flatMap((card) => {
    const entry = parseKey(card.key);
    return entry.kind === 'own' ? [] : [{ key: card.key, lessonId: entry.lessonId, tags: tags.get(card.linkedKey ?? card.key) ?? [] }];
  });
};

function Content({ data, onStart }: { data: LearnerData; onStart: (cards: SessionCard[]) => void }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const native = useProfile().data.nativeLanguage;
  const trainer = useTraining();
  const timeZone = useTimeZone();
  const available = canAsk(useModel('check').availability);
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const now = Date.now();
  const today = dayKey(now, timeZone);
  const months = data.stats;
  const states = statesOf(data);
  const itemKeys = itemKeysOf(data);
  const entryKeys = entryKeysOf(data);
  const entries = entriesOf(data);
  const cards = new Map(withoutModelCards(cardsOf(data), available).map((card) => [card.key, card]));

  const number = new Intl.NumberFormat(language);
  const percent = (value: number): string => new Intl.NumberFormat(language, { style: 'percent' }).format(value / 100);
  const dayText = (day: string): string => formatDay(day, language, { weekday: 'short', month: 'short', day: 'numeric' });
  const shortDate = (day: string): string => formatLessonDate(day, false, language);
  const weekday = (day: string): string => formatDay(day, language, { weekday: 'short' });
  const weekText = (week: string): string => t('progress.tip.week', { date: shortDate(week) });

  const kpis = kpisOf({ months, states, itemKeys, entryKeys, now, timeZone });
  const activity = activityOf(months, today);
  const weekly = weeklyAccuracyOf(months, today);
  const forecast = forecastOf({ states, keys: entryKeys, now, timeZone });
  const minutes = minutesPerWeekOf(months, today);
  const retention = retentionOf(months, today, intervalHistogram(itemKeys.map((key) => states[key] ?? null)));
  const weakest = weakestOf({ entries, states });
  const weekLabels = (weeks: readonly { week: string }[]): AxisLabel[] =>
    WEEK_LABELS.map((index) => ({ index, text: shortDate((weeks[index] as { week: string }).week) }));

  const last = retention.length - 1;
  const retentionLabels: AxisLabel[] = [
    ...[...new Set([0, Math.round(last / 3), Math.round((2 * last) / 3)])]
      .filter((index) => index < last)
      .map((index) => ({ index, text: shortDate((retention[index] as { day: string }).day) })),
    { index: last, text: t('progress.today') },
  ];

  const practise = (kind: 'lesson' | 'tag', name: string): void =>
    onStart(
      weakSet({ entries: entries.filter(({ key }) => cards.has(key)), states, kind, name, now: Date.now() }, mulberry32(seed)).flatMap((key) => {
        const card = cards.get(key);
        return card === undefined ? [] : [card];
      }),
    );

  const weakRow = (kind: 'lesson' | 'tag', name: string, share: number): JSX.Element => {
    const lesson = kind === 'lesson' ? data.lessons[name] : undefined;
    const title = lesson === undefined ? name : lesson.topic;
    const titleLang = lesson === undefined ? undefined : native;
    return (
      <li key={name} className={lesson === undefined ? styles.tagRow : styles.row}>
        {lesson === undefined ? null : <Roundel lesson={lesson} />}
        <span>
          <span className={styles.rowTitle} lang={titleLang}>
            {title}
          </span>
          <span className={styles.meta}>
            <strong>{percent(Math.round(100 * share))}</strong> {t('progress.correct')}
          </span>
        </span>
        <button type="button" className={secondary} disabled={trainer === null} onClick={() => practise(kind, name)}>
          {t('progress.weak.practise')}{' '}
          <span className={hidden} lang={titleLang}>
            {title}
          </span>
        </button>
      </li>
    );
  };

  return (
    <>
      <dl className={styles.kpis}>
        <Kpi label={t('progress.today')} value={number.format(kpis.today)} unit={t('progress.kpi.answers', { count: kpis.today })} />
        <Kpi
          label={t('progress.kpi.accuracy')}
          value={kpis.accuracy === null ? t('progress.kpi.empty') : percent(kpis.accuracy)}
          unit={t('progress.correct')}
        />
        <Kpi label={t('progress.kpi.week')} value={number.format(kpis.minutes)} unit={t('progress.kpi.minutes')} />
        <Kpi label={t('progress.kpi.mastered')} value={number.format(kpis.mastered)} unit={t('progress.kpi.cards', { count: kpis.total })} />
        <Kpi
          label={t('view.tricky.title')}
          value={number.format(kpis.tricky)}
          unit={
            <Link href="/library/tricky" className={styles.link}>
              {t('progress.kpi.view')}
            </Link>
          }
        />
        <Kpi label={t('progress.kpi.streak')} value={number.format(kpis.streak)} unit={t('progress.kpi.days', { count: kpis.streak })} />
      </dl>

      <Section
        title={t('progress.activity.title')}
        caption={
          <>
            <p className={styles.caption}>{t('progress.activity.caption')}</p>
            {activity.approxBefore === null ? null : (
              <p className={styles.caption}>{t('progress.activity.approx', { date: shortDate(activity.approxBefore) })}</p>
            )}
          </>
        }
      >
        <Calendar
          weeks={activity.weeks.map((week) =>
            week.map((day) => {
              const value =
                day.percent === null ? t('progress.tip.none') : t('progress.tip.answers', { count: day.n, percent: percent(day.percent) });
              return { ...day, tip: { date: dayText(day.day), value: day.approx ? t('progress.tip.approx', { value }) : value } };
            }),
          )}
          today={today}
          labels={{
            weekdays: [weekday(MONDAY), weekday(addDays(MONDAY, 2)), weekday(addDays(MONDAY, 4))],
            months: activity.weeks.flatMap((week, index) => {
              const monday = (week[0] as { day: string }).day;
              const previous = activity.weeks[index - 1]?.[0]?.day;
              return previous === undefined || previous.slice(0, 7) === monday.slice(0, 7)
                ? []
                : [{ index, text: formatDay(monday, language, { month: 'short' }) }];
            }),
            less: t('progress.activity.less'),
            more: t('progress.activity.more'),
          }}
        />
      </Section>

      <Section title={t('progress.accuracy.title')} caption={<p className={styles.caption}>{t('progress.accuracy.caption')}</p>}>
        <LineChart
          points={weekly.map((week) => ({
            items: week.items === null ? null : { value: week.items },
            grammar: week.grammar === null ? null : { value: week.grammar },
            tip: {
              date: weekText(week.week),
              value: [
                week.items === null ? t('progress.tip.itemsFew') : t('progress.tip.items', { percent: percent(week.items) }),
                week.grammar === null ? t('progress.tip.grammarFew') : t('progress.tip.grammar', { percent: percent(week.grammar) }),
              ].join(', '),
            },
          }))}
          labels={{ items: t('progress.accuracy.items'), grammar: t('progress.accuracy.grammar'), x: weekLabels(weekly) }}
          format={percent}
        />
      </Section>

      <Section
        title={t('progress.forecast.title')}
        caption={
          <p className={styles.caption}>
            {forecast.fresh === 0
              ? t('progress.forecast.caption')
              : `${t('progress.forecast.caption')} ${t('progress.forecast.fresh', { count: forecast.fresh })}`}
          </p>
        }
      >
        <BarChart
          bars={forecast.due.map((count, index) => ({
            value: count,
            text: number.format(count),
            tip: { date: dayText(addDays(today, index)), value: t('progress.tip.due', { count }) },
          }))}
          labels={forecast.due.map((_, index) => ({
            index,
            text: index === 0 ? t('progress.today') : weekday(addDays(today, index)),
          }))}
          emphasis="first"
          grid={null}
        />
      </Section>

      <Section title={t('progress.minutes.title')} caption={<p className={styles.caption}>{t('progress.minutes.caption')}</p>}>
        <BarChart
          bars={minutes.map((week) => ({
            value: week.minutes,
            text: number.format(week.minutes),
            tip: { date: weekText(week.week), value: t('progress.tip.minutes', { count: week.minutes }) },
          }))}
          labels={weekLabels(minutes)}
          emphasis="last"
          grid={(count) => t('progress.tip.minutes', { count })}
        />
      </Section>

      <Section title={t('progress.retention.title')} caption={<p className={styles.caption}>{t('progress.retention.caption')}</p>}>
        <StackedBars
          columns={retention.map((column) => ({
            groups: column.groups,
            tip: {
              date: dayText(column.day),
              value: t('progress.tip.retention', { short: column.groups[0], middle: column.groups[1], long: column.groups[2] }),
            },
          }))}
          labels={retentionLabels}
          keyLabels={[t('progress.retention.short'), t('progress.retention.middle'), t('progress.retention.long')]}
        />
      </Section>

      <Section title={t('progress.weak.title')} caption={null}>
        <p className={styles.meta}>{t('progress.weak.meta')}</p>
        {weakest.lessons.length === 0 ? null : (
          <ul className={styles.list}>{weakest.lessons.map((area) => weakRow('lesson', area.name, area.share))}</ul>
        )}
        {weakest.tags.length === 0 ? null : (
          <>
            <h3 className={styles.tags}>{t('progress.weak.tags')}</h3>
            <ul className={styles.list}>{weakest.tags.map((area) => weakRow('tag', area.name, area.share))}</ul>
          </>
        )}
      </Section>
    </>
  );
}

export function Progress(): JSX.Element {
  const t = useT();
  const learner = useLearnerData();
  const [started, setStarted] = useState<SessionCard[] | null>(null);
  const data = learner.status === 'loading' ? undefined : learner.data;
  if (started !== null) return <TrainingSession cards={started} mode="weak" onExit={() => setStarted(null)} />;
  return (
    <ViewFrame title={t('view.progress.title')}>
      {data === undefined || (learner.status === 'cached' && Object.keys(data.lessons).length === 0) ? (
        <Loading />
      ) : (
        <Content data={data} onStart={setStarted} />
      )}
      <SyncNote />
    </ViewFrame>
  );
}
