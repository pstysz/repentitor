import { type JSX, type ReactNode, useEffect, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { formatLessonDate } from '../lessons/lessons.ts';
import { useOnline } from '../model/ModelCalls.tsx';
import { OfflineIcon } from '../nav/icons.tsx';
import * as form from '../views/form.css.ts';
import * as library from '../views/library.css.ts';
import { BarChart } from '../views/progress/BarChart.tsx';
import * as chartStyles from '../views/progress/charts.css.ts';
import * as progress from '../views/progress.css.ts';
import { useAdminPort } from './AdminData.tsx';
import { BarList } from './BarList.tsx';
import type { DayRow } from './port.ts';
import * as styles from './telemetry.css.ts';
import { dailyOf, dayWindow, funnelOf, OUTCOMES, totalsOf } from './telemetry-sums.ts';

const LABEL_INDEXES = [0, 15, 29];

type Loaded = { days: string[]; rows: DayRow[] };

type Day = ReturnType<typeof dailyOf>[number];

type Chart = { key: 'sessions' | 'answers' | 'hints' | 'ask' | 'reports'; value: (day: Day) => number; tip: (day: Day) => string };

const formatDay = (day: string, language: string): string =>
  new Intl.DateTimeFormat(language, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

function Kpi({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className={progress.kpi}>
      <dt className={progress.kpiLabel}>{label}</dt>
      <dd className={progress.kpiValue}>{value}</dd>
    </div>
  );
}

function Section({ title, caption, children }: { title: string; caption?: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <section>
      <h2 className={progress.subhead}>{title}</h2>
      {children}
      {caption}
    </section>
  );
}

function Failure(): JSX.Element {
  const t = useT();
  return (
    <p className={form.status}>
      <span className={form.statusIcon}>
        <OfflineIcon />
      </span>
      {t('admin.telemetry.failed')}
    </p>
  );
}

function Content({ days, rows }: Loaded): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const number = new Intl.NumberFormat(language);
  const shortDate = (day: string): string => formatLessonDate(day, false, language);
  const daily = dailyOf(rows, days);
  const totals = totalsOf(rows);
  const newest = funnelOf(rows);
  const labels = LABEL_INDEXES.map((index) => ({ index, text: shortDate(days[index] as string) }));
  const charts: Chart[] = [
    { key: 'sessions', value: (day) => day.sessions, tip: (day) => t('admin.telemetry.tip.sessions', { count: day.sessions }) },
    { key: 'answers', value: (day) => day.answers, tip: (day) => t('admin.telemetry.tip.answers', { count: day.answers }) },
    { key: 'hints', value: (day) => day.l1 + day.l2, tip: (day) => t('admin.telemetry.tip.hints', { l1: day.l1, l2: day.l2 }) },
    { key: 'ask', value: (day) => day.ask, tip: (day) => t('admin.telemetry.tip.ask', { count: day.ask }) },
    { key: 'reports', value: (day) => day.reports, tip: (day) => t('admin.telemetry.tip.reports', { count: day.reports }) },
  ];

  return (
    <>
      <dl className={progress.kpis}>
        <Kpi label={t('admin.telemetry.kpi.sessions')} value={number.format(totals.sessions)} />
        <Kpi label={t('admin.telemetry.kpi.answers')} value={number.format(totals.answers)} />
        <Kpi label={t('admin.telemetry.kpi.hintsL1')} value={number.format(totals.l1)} />
        <Kpi label={t('admin.telemetry.kpi.hintsL2')} value={number.format(totals.l2)} />
        <Kpi label={t('admin.telemetry.kpi.ask')} value={number.format(totals.ask)} />
        <Kpi label={t('admin.telemetry.kpi.reports')} value={number.format(totals.reports)} />
      </dl>

      <div className={styles.charts}>
        {charts.map((chart) => (
          <Section key={chart.key} title={t(`admin.telemetry.daily.${chart.key}`)}>
            <BarChart
              bars={daily.map((day) => ({ value: chart.value(day), text: '', tip: { date: formatDay(day.day, language), value: chart.tip(day) } }))}
              labels={labels}
              emphasis="none"
              grid={(count) => number.format(count)}
            />
          </Section>
        ))}
      </div>
      <p className={progress.caption}>{t('admin.telemetry.daily.caption')}</p>

      <div className={styles.section}>
        <Section title={t('admin.telemetry.modes.title')}>
          <BarList
            rows={totals.modes.map(({ mode, count }) => ({ label: t(`admin.telemetry.mode.${mode}`), value: count }))}
            max={Math.max(0, ...totals.modes.map(({ count }) => count))}
            percent={false}
          />
        </Section>
      </div>

      <div className={styles.section}>
        <Section title={t('admin.telemetry.outcomes.title')}>
          <ul className={chartStyles.key} aria-hidden="true">
            {OUTCOMES.map((outcome) => (
              <li key={outcome} className={chartStyles.keyItem}>
                <span className={`${styles.swatch} ${styles.fills[outcome]}`} />
                {t(`admin.telemetry.outcome.${outcome}`)}
              </li>
            ))}
          </ul>
          <ul className={styles.list}>
            {totals.types.map(({ type, counts }) => (
              <li key={type} className={styles.type}>
                <span className={styles.label}>{t(`admin.telemetry.type.${type}`)}</span>
                <span className={styles.stack} aria-hidden="true">
                  {OUTCOMES.flatMap((outcome, index) => {
                    const count = counts[index] ?? 0;
                    return count === 0
                      ? []
                      : [<span key={outcome} className={`${styles.segment} ${styles.fills[outcome]}`} style={{ flexGrow: count }} />];
                  })}
                </span>
                <span className={styles.counts}>
                  {OUTCOMES.map((outcome, index) => (
                    <span key={outcome}>{`${t(`admin.telemetry.outcome.${outcome}`)} ${number.format(counts[index] ?? 0)}`}</span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      {newest === null ? null : (
        <div className={styles.section}>
          <Section
            title={t('admin.telemetry.funnel.title')}
            caption={<p className={progress.caption}>{t('admin.telemetry.funnel.caption', { date: shortDate(newest.day) })}</p>}
          >
            <BarList
              rows={(['created', 'onboarded', 'answered', 'finished'] as const).map((step) => ({
                label: t(`admin.telemetry.funnel.${step}`),
                value: newest.funnel[step],
              }))}
              max={newest.funnel.created}
              percent
            />
          </Section>
        </div>
      )}
    </>
  );
}

export function Telemetry(): JSX.Element {
  const t = useT();
  const port = useAdminPort();
  const online = useOnline();
  const [loaded, setLoaded] = useState<Loaded | 'failed' | null>(null);

  useEffect(() => {
    if (port === undefined || !online || loaded !== null) return undefined;
    let live = true;
    const days = dayWindow();
    port.platformDays(days).then(
      (rows) => {
        if (live) setLoaded({ days, rows });
      },
      () => {
        if (live) setLoaded('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [port, online, loaded]);

  const failed = port === undefined || loaded === 'failed';
  const read = loaded === 'failed' ? null : loaded;
  return (
    <>
      <div role="status">
        {failed && <Failure />}
        {read?.rows.length === 0 && <p className={library.empty}>{t('admin.telemetry.empty')}</p>}
      </div>
      {!failed && loaded === null && online && <Loading />}
      {read !== null && read.rows.length > 0 && <Content days={read.days} rows={read.rows} />}
    </>
  );
}
