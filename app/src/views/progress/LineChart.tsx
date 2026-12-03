import type { JSX } from 'react';
import { type AxisLabel, ChartFrame, canvas, plot, type Tip } from './ChartTip.tsx';
import * as styles from './charts.css.ts';

type LinePoint = { readonly value: number };
type Week = { readonly items: LinePoint | null; readonly grammar: LinePoint | null; readonly tip: Tip };

const LEFT = 44;
const RIGHT = 76;
const NAME_FONT = '800 0.875rem Archivo, Helvetica Neue, Arial, sans-serif';
const NAME_CHAR = 7.5;
const TOP = 8;
const DOT = 3.5;
const HIT = 10;
const TICK_GAP = 4;
const NAME_GAP = 14;
const LABEL_DROP = 18;
const NAME_OFFSET = 8;
const FLOOR_LEVELS = [50, 75, 100] as const;
const FULL_LEVELS = [0, 25, 50, 75, 100] as const;
const SERIES = [
  { name: 'items', line: styles.itemsLine, marker: styles.itemsMarker, label: styles.itemsName },
  { name: 'grammar', line: styles.grammarLine, marker: styles.grammarMarker, label: styles.grammarName },
] as const;

const apart = (first: number | null, second: number | null): readonly [number | null, number | null] => {
  if (first === null || second === null || Math.abs(first - second) >= NAME_GAP) {
    return [first, second];
  }
  return first <= second ? [first, first + NAME_GAP] : [second + NAME_GAP, second];
};

const nameWidth = (text: string): number => {
  const context = typeof CanvasRenderingContext2D === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (context === null) {
    return text.length * NAME_CHAR;
  }
  context.font = NAME_FONT;
  return context.measureText(text).width;
};

export function LineChart({
  points,
  labels,
  format,
}: {
  points: readonly Week[];
  labels: { readonly items: string; readonly grammar: string; readonly x: readonly AxisLabel[] };
  format: (percent: number) => string;
}): JSX.Element {
  const drawn = points.flatMap((week) => [week.items, week.grammar]).flatMap((point) => (point === null ? [] : [point]));
  const levels = Math.min(...drawn.map((point) => point.value)) < FLOOR_LEVELS[0] ? FULL_LEVELS : FLOOR_LEVELS;
  const yOf = (value: number): number => plot.base - ((value - levels[0]) / (100 - levels[0])) * (plot.base - TOP);
  const endOf = (name: 'items' | 'grammar'): number | null => {
    const last = points.findLast((week) => week[name] !== null)?.[name];
    return last === undefined || last === null ? null : yOf(last.value);
  };
  const [itemsEnd, grammarEnd] = apart(endOf('items'), endOf('grammar'));
  const nameY = { items: itemsEnd, grammar: grammarEnd };
  const right = Math.max(RIGHT, NAME_OFFSET + Math.ceil(Math.max(nameWidth(labels.items), nameWidth(labels.grammar))));
  return (
    <ChartFrame tips={points.map((week) => week.tip)}>
      {(mark, canvasWidth) => {
        const width = canvasWidth - LEFT - right;
        const xOf = (i: number): number => LEFT + (width * i) / Math.max(points.length - 1, 1);
        return (
          <svg aria-hidden="true" {...canvas(canvasWidth, plot.height)}>
            {levels.map((level) => (
              <g key={level}>
                <line className={styles.grid} x1={LEFT} x2={LEFT + width} y1={yOf(level)} y2={yOf(level)} />
                <text className={styles.label} x={LEFT - TICK_GAP} y={yOf(level) + TICK_GAP} textAnchor="end">
                  {format(level)}
                </text>
              </g>
            ))}
            {SERIES.map(({ name, line, marker, label }) => {
              const end = nameY[name];
              return (
                <g key={name}>
                  <path
                    className={line}
                    d={points
                      .map((week, i) => {
                        const point = week[name];
                        return point === null ? '' : `${points[i - 1]?.[name] ? 'L' : 'M'}${xOf(i)} ${yOf(point.value)}`;
                      })
                      .join('')}
                  />
                  {points.map((week, i) => {
                    const point = week[name];
                    return point === null ? null : (
                      <g key={week.tip.date} {...mark(week.tip)}>
                        <circle className={styles.hit} cx={xOf(i)} cy={yOf(point.value)} r={HIT} />
                        {name === 'items' ? (
                          <circle className={marker} cx={xOf(i)} cy={yOf(point.value)} r={DOT} />
                        ) : (
                          <rect className={marker} x={xOf(i) - DOT} y={yOf(point.value) - DOT} width={2 * DOT} height={2 * DOT} />
                        )}
                      </g>
                    );
                  })}
                  {end === null ? null : (
                    <text className={label} x={LEFT + width + NAME_OFFSET} y={end + TICK_GAP}>
                      {labels[name]}
                    </text>
                  )}
                </g>
              );
            })}
            {labels.x.map(({ index, text }) => (
              <text key={index} className={styles.label} x={xOf(index)} y={plot.base + LABEL_DROP} textAnchor="middle">
                {text}
              </text>
            ))}
          </svg>
        );
      }}
    </ChartFrame>
  );
}
