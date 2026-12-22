import { type DayFigures, type Statistics as Figures, statisticsOf, statisticsWindow } from '@repentitor/core/platform/stats';
import { type JSX, useEffect, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useOnline } from '../model/ModelCalls.tsx';
import { OfflineIcon } from '../nav/icons.tsx';
import * as form from '../views/form.css.ts';
import * as library from '../views/library.css.ts';
import { formatDay, Kpi, Section } from '../views/Progress.tsx';
import { BarChart } from '../views/progress/BarChart.tsx';
import * as progress from '../views/progress.css.ts';
import { useAdminPort } from './AdminData.tsx';
import * as styles from './admin.css.ts';

const LABELS = [0, 15, 29];
const COST_UNITS = 10_000;
const COST_DECIMALS = 4;
const COLUMNS = ['month', 'cost', 'costPerLearner'] as const;

type Point = { value: number; shown: string };

function Failure(): JSX.Element {
  const t = useT();
  return (
    <p className={form.status}>
      <span className={form.statusIcon}>
        <OfflineIcon />
      </span>
      {t('admin.statistics.failed')}
    </p>
  );
}

function Content({ figures }: { figures: Figures }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const none = t('admin.statistics.none');
  const number = new Intl.NumberFormat(language);
  const usd = new Intl.NumberFormat(language, { minimumFractionDigits: COST_DECIMALS, maximumFractionDigits: COST_DECIMALS });
  const dayText = (day: string): string => formatDay(day, language, { weekday: 'short', month: 'short', day: 'numeric' });
  const shortDay = (day: string): string => formatDay(day, language, { month: 'short', day: 'numeric' });
  const { days, latest, months } = figures;
  const month = months[0];

  const count = (value: number | null | undefined): Point =>
    value === null || value === undefined ? { value: 0, shown: none } : { value, shown: number.format(value) };
  const cost = (value: number | null): Point =>
    value === null ? { value: 0, shown: none } : { value: Math.round(value * COST_UNITS), shown: usd.format(value) };

  const chart = (title: string, point: (day: DayFigures) => Point): JSX.Element => (
    <Section title={title} caption={null}>
      <BarChart
        bars={days.map((day) => {
          const { value, shown } = point(day);
          return { value, text: '', tip: { date: dayText(day.day), value: shown } };
        })}
        labels={LABELS.flatMap((index) => {
          const day = days[index];
          return day === undefined ? [] : [{ index, text: shortDay(day.day) }];
        })}
        emphasis="last"
        grid={null}
      />
    </Section>
  );

  const note = latest === null ? null : t('admin.statistics.kpi.on', { date: shortDay(latest.day) });

  return (
    <div className={styles.statistics}>
      <dl className={progress.kpis}>
        <Kpi
          label={t('admin.statistics.kpi.active')}
          value={latest === null ? none : number.format(latest.active)}
          unit={latest === null ? null : note}
        />
        <Kpi
          label={t('admin.statistics.kpi.weekActive')}
          value={latest?.weekActive === undefined ? none : number.format(latest.weekActive)}
          unit={latest?.weekActive === undefined ? null : note}
        />
        <Kpi label={t('admin.statistics.kpi.monthCost')} value={usd.format(month?.cost ?? 0)} unit={null} />
        <Kpi
          label={t('admin.statistics.kpi.costPerLearner')}
          value={month?.costPerLearner == null ? none : usd.format(month.costPerLearner)}
          unit={null}
        />
      </dl>

      <div className={styles.charts}>
        {chart(t('admin.statistics.chart.active'), (day) => count(day.active))}
        {chart(t('admin.statistics.chart.signUps'), (day) => count(day.signUps))}
        {chart(t('admin.statistics.chart.requests'), (day) => count(day.requests))}
        {chart(t('admin.statistics.chart.cost'), (day) => cost(day.cost))}
      </div>

      <Section title={t('admin.statistics.months')} caption={null}>
        <div className={styles.monthHead} aria-hidden="true">
          {COLUMNS.map((column) => (
            <span key={column}>{t(`admin.statistics.col.${column}`)}</span>
          ))}
        </div>
        <ul className={styles.list}>
          {months.map((row) => (
            <li key={row.month} className={styles.monthRow}>
              <span className={library.title}>{formatDay(`${row.month}-01`, language, { month: 'long', year: 'numeric' })}</span>
              <span className={styles.figures}>
                <span>
                  <span className={styles.figureLabel}>{t('admin.statistics.col.cost')} </span>
                  <span className={styles.figureValue}>{usd.format(row.cost)}</span>
                </span>
                <span>
                  <span className={styles.figureLabel}>{t('admin.statistics.col.costPerLearner')} </span>
                  <span className={styles.figureValue}>{row.costPerLearner === null ? none : usd.format(row.costPerLearner)}</span>
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

export function Statistics(): JSX.Element {
  const port = useAdminPort();
  const online = useOnline();
  const [loaded, setLoaded] = useState<Figures | 'failed' | null>(null);

  useEffect(() => {
    if (port === undefined || !online || loaded !== null) return undefined;
    let live = true;
    const window = statisticsWindow(Date.now());
    port
      .statistics(window)
      .then((input) => statisticsOf({ ...input, window }))
      .then(
        (figures) => {
          if (live) setLoaded(figures);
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
  return (
    <>
      <div role="status">{failed && <Failure />}</div>
      {!failed && (loaded === null ? online && <Loading /> : <Content figures={loaded} />)}
    </>
  );
}
