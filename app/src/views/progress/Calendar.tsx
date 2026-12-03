import type { JSX } from 'react';
import { type AxisLabel, ChartFrame, canvas, type Tip } from './ChartTip.tsx';
import * as styles from './charts.css.ts';

type CalendarDay = { readonly day: string; readonly level: 0 | 1 | 2 | 3; readonly future: boolean; readonly tip: Tip };

type CalendarLabels = {
  readonly weekdays: readonly [string, string, string];
  readonly months: readonly AxisLabel[];
  readonly less: string;
  readonly more: string;
};

const LEVELS = [styles.empty, `${styles.fill1} ${styles.ring}`, styles.fill2, styles.fill3] as const;
const MAX_STEP = 24;
const SQUARE_GAP = 3;
const LEFT = 36;
const TOP = 20;
const ROWS = 7;
const LABEL_ROWS = [0, 2, 4] as const;
const KEY_GAP = 10;
const KEY_TEXT = 36;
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
  const tips = weeks.flatMap((week) => week.filter((day) => !day.future).map((day) => day.tip));
  return (
    <ChartFrame tips={tips}>
      {(mark, width) => {
        const step = Math.min((width - LEFT) / weeks.length, MAX_STEP);
        const cell = step - SQUARE_GAP;
        const keyTop = TOP + ROWS * step + KEY_GAP;
        const keyLeft = LEFT + weeks.length * step - 4 * step - KEY_TEXT;
        return (
          <svg aria-hidden="true" {...canvas(width, keyTop + cell + TEXT_RISE)}>
            {LABEL_ROWS.map((row, i) => (
              <text key={row} className={styles.label} x={LEFT - LABEL_GAP} y={TOP + row * step + cell - TEXT_RISE} textAnchor="end">
                {labels.weekdays[i]}
              </text>
            ))}
            {labels.months.map(({ index, text }) => (
              <text key={index} className={styles.label} x={LEFT + index * step} y={TOP - LABEL_GAP}>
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
                    x={LEFT + column * step}
                    y={TOP + row * step}
                    width={cell}
                    height={cell}
                    rx={2}
                  />
                ),
              ),
            )}
            <text className={styles.label} x={keyLeft - LABEL_GAP} y={keyTop + cell - TEXT_RISE} textAnchor="end">
              {labels.less}
            </text>
            {LEVELS.map((level, i) => (
              <rect key={level} className={level} x={keyLeft + i * step} y={keyTop} width={cell} height={cell} rx={2} />
            ))}
            <text className={styles.label} x={keyLeft + 4 * step - SQUARE_GAP + LABEL_GAP} y={keyTop + cell - TEXT_RISE}>
              {labels.more}
            </text>
          </svg>
        );
      }}
    </ChartFrame>
  );
}
