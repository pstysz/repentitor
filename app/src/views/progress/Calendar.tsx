import type { JSX } from 'react';
import { type AxisLabel, ChartFrame, type Tip } from './ChartTip.tsx';
import * as styles from './charts.css.ts';

type CalendarDay = { readonly day: string; readonly level: 0 | 1 | 2 | 3; readonly future: boolean; readonly tip: Tip };

type CalendarLabels = {
  readonly weekdays: readonly [string, string, string];
  readonly months: readonly AxisLabel[];
  readonly less: string;
  readonly more: string;
};

const LEVELS = [styles.empty, styles.fill1, styles.fill2, styles.fill3] as const;
const CELL = 14;
const STEP = 17;
const LEFT = 28;
const TOP = 16;
const ROWS = 7;
const LABEL_ROWS = [0, 2, 4] as const;
const KEY_TOP = TOP + ROWS * STEP + 6;
const KEY_TEXT = 30;
const LABEL_GAP = 6;
const TEXT_RISE = 3;

export function Calendar({
  weeks,
  today,
  labels,
}: {
  weeks: readonly (readonly CalendarDay[])[];
  today: string;
  labels: CalendarLabels;
}): JSX.Element {
  const width = LEFT + weeks.length * STEP;
  const keyLeft = width - 4 * STEP - KEY_TEXT;
  const tips = weeks.flatMap((week) => week.filter((day) => !day.future).map((day) => day.tip));
  return (
    <ChartFrame tips={tips}>
      {(mark) => (
        <svg className={styles.svg} viewBox={`0 0 ${width} ${KEY_TOP + CELL + TEXT_RISE}`} aria-hidden="true">
          {LABEL_ROWS.map((row, i) => (
            <text key={row} className={styles.label} x={LEFT - LABEL_GAP} y={TOP + row * STEP + CELL - TEXT_RISE} textAnchor="end">
              {labels.weekdays[i]}
            </text>
          ))}
          {labels.months.map(({ index, text }) => (
            <text key={index} className={styles.label} x={LEFT + index * STEP} y={TOP - LABEL_GAP}>
              {text}
            </text>
          ))}
          {weeks.flatMap((week, column) =>
            week.map((day, row) =>
              day.future ? null : (
                <rect
                  key={day.day}
                  {...mark(day.tip)}
                  className={day.day === today ? `${LEVELS[day.level]} ${styles.today}` : LEVELS[day.level]}
                  x={LEFT + column * STEP}
                  y={TOP + row * STEP}
                  width={CELL}
                  height={CELL}
                  rx={2}
                />
              ),
            ),
          )}
          <text className={styles.label} x={keyLeft - LABEL_GAP} y={KEY_TOP + CELL - TEXT_RISE} textAnchor="end">
            {labels.less}
          </text>
          {LEVELS.map((level, i) => (
            <rect key={level} className={level} x={keyLeft + i * STEP} y={KEY_TOP} width={CELL} height={CELL} rx={2} />
          ))}
          <text className={styles.label} x={keyLeft + 4 * STEP - (STEP - CELL) + LABEL_GAP} y={KEY_TOP + CELL - TEXT_RISE}>
            {labels.more}
          </text>
        </svg>
      )}
    </ChartFrame>
  );
}
