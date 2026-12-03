import type { JSX } from 'react';
import { type AxisLabel, ChartFrame, canvas, plot, type Tip, topRounded } from './ChartTip.tsx';
import * as styles from './charts.css.ts';

type Column = { readonly groups: readonly [number, number, number]; readonly tip: Tip };

const FILLS = [styles.fill1, styles.fill2, styles.fill3] as const;
const GAP = 2;
const LABEL_DROP = 18;

const sum = (groups: readonly number[]): number => groups.reduce((total, group) => total + group, 0);

export function StackedBars({
  columns,
  labels,
  keyLabels,
}: {
  columns: readonly Column[];
  labels: readonly AxisLabel[];
  keyLabels: readonly [string, string, string];
}): JSX.Element {
  const largest = Math.max(1, ...columns.map((column) => sum(column.groups)));
  const unit = (plot.base - plot.top) / largest;
  return (
    <ChartFrame tips={columns.map((column) => column.tip)}>
      {(mark, width) => {
        const step = width / columns.length;
        return (
          <>
            <svg aria-hidden="true" {...canvas(width, plot.height)}>
              {columns.map((column, i) => {
                const top = column.groups.findLastIndex((group) => group > 0);
                return (
                  <g key={column.tip.date} {...mark(column.tip)}>
                    <rect className={styles.hit} x={i * step} y={0} width={step} height={plot.base} />
                    {column.groups.map((group, level) => {
                      const x = i * step + GAP / 2;
                      const y = plot.base - unit * sum(column.groups.slice(0, level + 1));
                      return level === top ? (
                        <path key={FILLS[level]} className={FILLS[level]} d={topRounded(x, y, step - GAP, unit * group)} />
                      ) : (
                        <rect key={FILLS[level]} className={FILLS[level]} x={x} y={y} width={step - GAP} height={unit * group} />
                      );
                    })}
                  </g>
                );
              })}
              <line className={styles.baseline} x1={0} x2={width} y1={plot.base} y2={plot.base} />
              {labels.map(({ index, text }) => (
                <text key={index} className={styles.label} x={(index + 0.5) * step} y={plot.base + LABEL_DROP} textAnchor="middle">
                  {text}
                </text>
              ))}
            </svg>
            <ul className={styles.key} aria-hidden="true">
              {keyLabels.map((text, level) => (
                <li key={text} className={styles.keyItem}>
                  <span className={styles.swatch[level]} />
                  {text}
                </li>
              ))}
            </ul>
          </>
        );
      }}
    </ChartFrame>
  );
}
