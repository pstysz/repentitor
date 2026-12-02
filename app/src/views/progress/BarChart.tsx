import { type JSX, useId } from 'react';
import { type AxisLabel, ChartFrame, canvas, plot, type Tip } from './ChartTip.tsx';
import * as styles from './charts.css.ts';

type Bar = { readonly value: number; readonly text: string; readonly tip: Tip };

const MIN_SCALE = 10;
const STEPS = [1, 2, 4, 5, 10] as const;
const GRID_MARGIN = 40;
const BAR_SHARE = 0.7;
const CORNER = 4;
const HATCH = 6;
const LABEL_DROP = 18;
const VALUE_RISE = 4;

const niceMax = (largest: number): number => {
  const wanted = Math.max(largest, MIN_SCALE);
  const power = 10 ** Math.floor(Math.log10(wanted));
  return STEPS.map((step) => step * power).find((scale) => scale >= wanted) ?? 10 * power;
};

const topRounded = (x: number, y: number, width: number, height: number): string => {
  const r = Math.min(CORNER, height);
  return `M${x} ${y + height}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}H${x + width - r}A${r} ${r} 0 0 1 ${x + width} ${y + r}V${y + height}Z`;
};

export function BarChart({
  bars,
  labels,
  emphasis,
  grid,
}: {
  bars: readonly Bar[];
  labels: readonly AxisLabel[];
  emphasis: 'first' | 'last';
  grid: ((value: number) => string) | null;
}): JSX.Element {
  const hatchId = useId();
  const left = grid === null ? 0 : GRID_MARGIN;
  const scale = niceMax(Math.max(0, ...bars.map((bar) => bar.value)));
  const yOf = (value: number): number => plot.base - (value / scale) * (plot.base - plot.top);
  return (
    <ChartFrame tips={bars.map((bar) => bar.tip)}>
      {(mark, width) => {
        const step = (width - left) / bars.length;
        const barWidth = step * BAR_SHARE;
        return (
          <svg aria-hidden="true" {...canvas(width, plot.height)}>
            <defs>
              <pattern id={hatchId} width={HATCH} height={HATCH} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line className={styles.hatch} x1={0} y1={0} x2={0} y2={HATCH} />
              </pattern>
            </defs>
            {grid === null
              ? null
              : [scale / 2, scale].map((value) => (
                  <g key={value}>
                    <line className={styles.grid} x1={left} x2={width} y1={yOf(value)} y2={yOf(value)} />
                    <text className={styles.label} x={left - VALUE_RISE} y={yOf(value) + VALUE_RISE} textAnchor="end">
                      {grid(value)}
                    </text>
                  </g>
                ))}
            {bars.map((bar, i) => {
              const hatched = emphasis === 'last' && i === bars.length - 1;
              const column = left + i * step;
              return (
                <g key={bar.tip.date} {...mark(bar.tip)}>
                  <rect className={styles.hit} x={column} y={0} width={step} height={plot.base} />
                  {bar.value === 0 ? null : (
                    <path
                      className={hatched ? styles.partial : styles.fill3}
                      fill={hatched ? `url(#${hatchId})` : undefined}
                      d={topRounded(column + (step - barWidth) / 2, yOf(bar.value), barWidth, plot.base - yOf(bar.value))}
                    />
                  )}
                  <text className={styles.value} x={column + step / 2} y={yOf(bar.value) - VALUE_RISE} textAnchor="middle">
                    {bar.text}
                  </text>
                </g>
              );
            })}
            <line className={styles.baseline} x1={left} x2={width} y1={plot.base} y2={plot.base} />
            {labels.map(({ index, text }) => (
              <text
                key={index}
                className={emphasis === 'first' && index === 0 ? styles.labelStrong : styles.label}
                x={left + (index + 0.5) * step}
                y={plot.base + LABEL_DROP}
                textAnchor="middle"
              >
                {text}
              </text>
            ))}
          </svg>
        );
      }}
    </ChartFrame>
  );
}
