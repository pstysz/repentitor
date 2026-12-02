import { type JSX, type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hidden } from '../../training/session.css.ts';
import * as styles from './charts.css.ts';

export type Tip = { readonly date: string; readonly value: string };

export type AxisLabel = { readonly index: number; readonly text: string };

type MarkProps = {
  readonly 'data-tip-date': string;
  readonly 'data-tip-value': string;
  readonly onPointerEnter: (event: PointerEvent<SVGElement>) => void;
  readonly onPointerLeave: () => void;
};

type Shown = { readonly tip: Tip; readonly centre: number; readonly top: number };

export const plot = { height: 144, base: 120, top: 18 } as const;

const CORNER = 4;

export const topRounded = (x: number, y: number, width: number, height: number): string => {
  const r = Math.min(CORNER, height, width / 2);
  return `M${x} ${y + height}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}H${x + width - r}A${r} ${r} 0 0 1 ${x + width} ${y + r}V${y + height}Z`;
};

const FALLBACK_WIDTH = 320;

export const canvas = (width: number, height: number) => ({ className: styles.svg, width, height, viewBox: `0 0 ${width} ${height}` }) as const;

const shownOf = (mark: Element, area: Element): Shown => {
  const box = mark.getBoundingClientRect();
  const frame = area.getBoundingClientRect();
  return {
    tip: { date: mark.getAttribute('data-tip-date') ?? '', value: mark.getAttribute('data-tip-value') ?? '' },
    centre: box.left + box.width / 2 - frame.left,
    top: box.top - frame.top,
  };
};

export function ChartFrame({
  tips,
  children,
}: {
  tips: readonly Tip[];
  children: (mark: (tip: Tip) => MarkProps, width: number) => ReactNode;
}): JSX.Element {
  const area = useRef<HTMLDivElement>(null);
  const tipBox = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [left, setLeft] = useState(0);
  const [width, setWidth] = useState(FALLBACK_WIDTH);

  useLayoutEffect(() => {
    if (shown === null || tipBox.current === null || area.current === null) {
      return;
    }
    const half = tipBox.current.offsetWidth / 2;
    setLeft(Math.max(half, Math.min(shown.centre, area.current.getBoundingClientRect().width - half)));
  }, [shown]);

  useEffect(() => {
    const node = area.current;
    if (node === null || typeof ResizeObserver === 'undefined') {
      return;
    }
    const measure = (): void => {
      if (node.clientWidth > 0) {
        setWidth(node.clientWidth);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      const mark = event.target instanceof Element ? event.target.closest('[data-tip-date]') : null;
      setShown(mark !== null && area.current?.contains(mark) ? shownOf(mark, area.current) : null);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setShown(null);
      }
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const mark = (tip: Tip): MarkProps => ({
    'data-tip-date': tip.date,
    'data-tip-value': tip.value,
    onPointerEnter: (event) => {
      if (area.current !== null) {
        setShown(shownOf(event.currentTarget, area.current));
      }
    },
    onPointerLeave: () => setShown(null),
  });

  return (
    <div ref={area} className={styles.frame}>
      {children(mark, width)}
      <ul className={hidden}>
        {tips.map((tip) => (
          <li key={`${tip.date}|${tip.value}`}>{`${tip.date}, ${tip.value}`}</li>
        ))}
      </ul>
      {shown === null ? null : (
        <div ref={tipBox} className={styles.tip} style={{ left, top: shown.top }} aria-hidden="true">
          <span className={styles.tipDate}>{shown.tip.date}</span>
          <span className={styles.tipValue}>{shown.tip.value}</span>
        </div>
      )}
    </div>
  );
}
