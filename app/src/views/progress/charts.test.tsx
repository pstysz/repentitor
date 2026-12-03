import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { BarChart } from './BarChart.tsx';
import { Calendar } from './Calendar.tsx';
import type { Tip } from './ChartTip.tsx';
import * as styles from './charts.css.ts';
import { LineChart } from './LineChart.tsx';
import { StackedBars } from './StackedBars.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const tip = (date: string, value: string): Tip => ({ date, value });

const percent = (value: number): string => `${value}%`;

const minutes = (value: number): string => `${value} min`;

const marks = (container: HTMLElement): Element[] => [...container.querySelectorAll('[data-tip-date]')];

const bars = [
  { value: 22, text: '22', tip: tip('Mon, Feb 9', '22 due') },
  { value: 8, text: '8', tip: tip('Tue, Feb 10', '8 due') },
  { value: 0, text: '0', tip: tip('Wed, Feb 11', '0 due') },
];

const barLabels = [
  { index: 0, text: 'Today' },
  { index: 1, text: 'Tue' },
  { index: 2, text: 'Wed' },
];

const week = (first: string, future: readonly boolean[]) =>
  future.map((isFuture, i) => ({
    day: `${first}${i}`,
    level: (i % 4) as 0 | 1 | 2 | 3,
    future: isFuture,
    tip: tip(`Day ${first}${i}`, `${i} answers`),
  }));

const calendarLabels = { weekdays: ['Mon', 'Wed', 'Fri'] as const, months: [{ index: 0, text: 'Feb' }], less: 'Less', more: 'More' };

const linePoints = (items: readonly (number | null)[], grammar: readonly (number | null)[]) =>
  items.map((value, i) => ({
    items: value === null ? null : { value },
    grammar: grammar[i] === null || grammar[i] === undefined ? null : { value: grammar[i] as number },
    tip: tip(`Week ${i}`, `${value ?? '-'}% items, ${grammar[i] ?? '-'}% grammar`),
  }));

const lineLabels = { items: 'Items', grammar: 'Grammar', x: [{ index: 0, text: 'Dec 1' }] };

const columns = [
  { groups: [5, 3, 2] as const, tip: tip('Nov 30', '10 cards') },
  { groups: [4, 4, 4] as const, tip: tip('Today', '12 cards') },
];

describe('Charts as own SVG with the legacy palette', () => {
  test('each chart renders an svg hidden from assistive technology', () => {
    const { container: calendar } = render(
      <Calendar weeks={[week('a', [false, false, false, false, false, false, false])]} today="a1" labels={calendarLabels} />,
    );
    const { container: line } = render(<LineChart points={linePoints([60, 70], [65, 75])} labels={lineLabels} format={percent} />);
    const { container: bar } = render(<BarChart bars={bars} labels={barLabels} emphasis="first" grid={null} />);
    const { container: stacked } = render(
      <StackedBars columns={columns} labels={barLabels} keyLabels={['Under 7 days', '7 to 35 days', '35 days or more']} />,
    );
    for (const container of [calendar, line, bar, stacked]) {
      expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    }
  });

  test('bars fill from chart-3 and stacked segments from chart-1 to chart-3', () => {
    const { container: bar } = render(<BarChart bars={bars} labels={barLabels} emphasis="first" grid={null} />);
    expect(bar.querySelectorAll(`path.${styles.fill3}`)).toHaveLength(2);
    const { container: stacked } = render(<StackedBars columns={columns} labels={barLabels} keyLabels={['a', 'b', 'c']} />);
    expect(stacked.querySelectorAll(`rect.${styles.fill1}`)).toHaveLength(2);
    expect(stacked.querySelectorAll(`rect.${styles.fill2}`)).toHaveLength(2);
    expect(stacked.querySelectorAll(`rect.${styles.fill3}`)).toHaveLength(0);
  });

  test('the top segment of each stacked column is a path with rounded corners', () => {
    const { container } = render(
      <StackedBars
        columns={[...columns, { groups: [1, 0, 0] as const, tip: tip('Dec 1', '1 card') }]}
        labels={barLabels}
        keyLabels={['a', 'b', 'c']}
      />,
    );
    const tops = marks(container).map((column) => [...column.querySelectorAll('path')]);
    expect(tops.map((paths) => paths.map((path) => path.getAttribute('class')))).toEqual([[styles.fill3], [styles.fill3], [styles.fill1]]);
    expect(tops.flat().every((path) => (path.getAttribute('d') ?? '').includes('A'))).toBe(true);
  });

  test('stacked bars show the key with a swatch per group', () => {
    render(<StackedBars columns={columns} labels={barLabels} keyLabels={['Under 7 days', '7 to 35 days', '35 days or more']} />);
    expect(screen.getByText('Under 7 days')).toBeTruthy();
    expect(screen.getByText('7 to 35 days')).toBeTruthy();
    expect(screen.getByText('35 days or more')).toBeTruthy();
  });

  test('a calendar day with no answers is an empty square with the rule ring and today is outlined', () => {
    const { container } = render(
      <Calendar weeks={[week('a', [false, false, false, false, false, false, false])]} today="a1" labels={calendarLabels} />,
    );
    const squares = [...container.querySelectorAll('rect[data-tip-date]')];
    expect(squares[0]?.classList.contains(styles.empty)).toBe(true);
    expect(squares[1]?.classList.contains(styles.fill1)).toBe(true);
    expect(squares[1]?.classList.contains(styles.today)).toBe(true);
    expect(squares[2]?.classList.contains(styles.fill2)).toBe(true);
    expect(squares[3]?.classList.contains(styles.fill3)).toBe(true);
    expect(squares.filter((square) => square.classList.contains(styles.today))).toHaveLength(1);
  });

  test('a lowest step calendar square carries the ring and a middle step square does not', () => {
    const { container } = render(
      <Calendar weeks={[week('a', [false, false, false, false, false, false, false])]} today="a1" labels={calendarLabels} />,
    );
    const squares = [...container.querySelectorAll('rect[data-tip-date]')];
    expect(squares[1]?.classList.contains(styles.fill1)).toBe(true);
    expect(squares[1]?.classList.contains(styles.ring)).toBe(true);
    expect(squares[2]?.classList.contains(styles.ring)).toBe(false);
  });

  test('a future calendar day draws nothing', () => {
    const { container } = render(<Calendar weeks={[week('a', [false, false, true, true, true, true, true])]} today="a1" labels={calendarLabels} />);
    expect(marks(container)).toHaveLength(2);
  });

  test('the calendar labels Mon, Wed and Fri, the month and the key', () => {
    render(<Calendar weeks={[week('a', [false, false, false, false, false, false, false])]} today="a1" labels={calendarLabels} />);
    for (const text of ['Mon', 'Wed', 'Fri', 'Feb', 'Less', 'More']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
  });

  test('a line chart draws no point for a null value', () => {
    const { container } = render(<LineChart points={linePoints([60, null, 70], [65, 75, null])} labels={lineLabels} format={percent} />);
    expect(container.querySelectorAll(`circle.${styles.itemsMarker}`)).toHaveLength(2);
    expect(container.querySelectorAll(`rect.${styles.grammarMarker}`)).toHaveLength(2);
  });

  test('the grammar line is dashed with square markers and each line ends in its name', () => {
    const { container } = render(<LineChart points={linePoints([60, 70], [65, 75])} labels={lineLabels} format={percent} />);
    expect(container.querySelector(`path.${styles.grammarLine}`)).toBeTruthy();
    expect(container.querySelector(`path.${styles.itemsLine}`)).toBeTruthy();
    expect(container.querySelectorAll(`circle.${styles.grammarMarker}`)).toHaveLength(0);
    expect(screen.getByText('Items').classList.contains(styles.itemsName)).toBe(true);
    expect(screen.getByText('Grammar').classList.contains(styles.grammarName)).toBe(true);
  });

  test('a long line name widens the right margin and stays inside the svg', () => {
    const long = 'Słówka i poprawki';
    const { container: short } = render(<LineChart points={linePoints([60, 70], [65, 75])} labels={lineLabels} format={percent} />);
    const { container: wide } = render(
      <LineChart points={linePoints([60, 70], [65, 75])} labels={{ ...lineLabels, items: long }} format={percent} />,
    );
    const endOf = (container: HTMLElement): number => Math.max(...[...container.querySelectorAll('circle')].map((c) => Number(c.getAttribute('cx'))));
    expect(endOf(wide)).toBeLessThan(endOf(short));
    const svgWidth = Number(wide.querySelector('svg')?.getAttribute('width'));
    const name = [...wide.querySelectorAll('text')].find((text) => text.textContent === long);
    expect(Number(name?.getAttribute('x')) + long.length * 7).toBeLessThanOrEqual(svgWidth);
  });

  test('a line chart omits the name of a line with no point', () => {
    render(<LineChart points={linePoints([60, 70], [null, null])} labels={lineLabels} format={percent} />);
    expect(screen.queryByText('Grammar')).toBeNull();
  });

  test('the y axis runs 50 to 100 when every point is 60 or above', () => {
    render(<LineChart points={linePoints([60, 70, 100], [65, 75, 80])} labels={lineLabels} format={percent} />);
    expect(['50%', '75%', '100%'].map((text) => screen.queryByText(text) !== null)).toEqual([true, true, true]);
    expect(screen.queryByText('0%')).toBeNull();
    expect(screen.queryByText('25%')).toBeNull();
  });

  test('the y axis runs 0 to 100 when a point is 40', () => {
    render(<LineChart points={linePoints([60, 40, 70], [65, 75, 80])} labels={lineLabels} format={percent} />);
    for (const text of ['0%', '25%', '50%', '75%', '100%']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
  });

  test('a bar chart draws the last bar hatched when the emphasis is last', () => {
    const { container } = render(<BarChart bars={bars.slice(0, 2)} labels={barLabels} emphasis="last" grid={null} />);
    const drawn = [...container.querySelectorAll('path')];
    expect(drawn.at(-1)?.classList.contains(styles.partial)).toBe(true);
    expect(drawn.at(-1)?.getAttribute('fill')).toMatch(/^url\(#/);
    expect(drawn[0]?.classList.contains(styles.partial)).toBe(false);
  });

  test('a bar chart sets the first label bold when the emphasis is first', () => {
    render(<BarChart bars={bars} labels={barLabels} emphasis="first" grid={null} />);
    expect(screen.getByText('Today').classList.contains(styles.labelStrong)).toBe(true);
    expect(screen.getByText('Tue').classList.contains(styles.labelStrong)).toBe(false);
  });

  test('a bar chart draws grid lines at half and full scale', () => {
    render(<BarChart bars={[{ value: 90, text: '90', tip: tip('Week', '90 minutes') }]} labels={[]} emphasis="last" grid={minutes} />);
    expect(screen.getByText('50 min')).toBeTruthy();
    expect(screen.getByText('100 min')).toBeTruthy();
  });

  test('a click on a bar shows the tooltip and Escape hides it', async () => {
    const user = userEvent.setup({ skipHover: true });
    const { container } = render(<BarChart bars={bars} labels={barLabels} emphasis="first" grid={null} />);
    expect(screen.queryByText('Mon, Feb 9')).toBeNull();
    await user.click(marks(container)[0] as Element);
    expect(screen.getByText('Mon, Feb 9')).toBeTruthy();
    expect(screen.getByText('22 due')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Mon, Feb 9')).toBeNull();
  });

  test('pointerenter shows the tooltip and pointerleave hides it', async () => {
    const user = userEvent.setup();
    const { container } = render(<BarChart bars={bars} labels={barLabels} emphasis="first" grid={null} />);
    await user.hover(marks(container)[1] as Element);
    expect(screen.getByText('Tue, Feb 10')).toBeTruthy();
    await user.unhover(marks(container)[1] as Element);
    expect(screen.queryByText('Tue, Feb 10')).toBeNull();
  });

  test('a click outside the chart hides the tooltip', async () => {
    const user = userEvent.setup({ skipHover: true });
    const { container } = render(<BarChart bars={bars} labels={barLabels} emphasis="first" grid={null} />);
    await user.click(marks(container)[0] as Element);
    expect(screen.getByText('Mon, Feb 9')).toBeTruthy();
    await user.click(document.body);
    expect(screen.queryByText('Mon, Feb 9')).toBeNull();
  });

  test('a click on another mark moves the tooltip to it', async () => {
    const user = userEvent.setup({ skipHover: true });
    const { container } = render(<BarChart bars={bars} labels={barLabels} emphasis="first" grid={null} />);
    await user.click(marks(container)[0] as Element);
    await user.click(marks(container)[1] as Element);
    expect(screen.queryByText('Mon, Feb 9')).toBeNull();
    expect(screen.getByText('Tue, Feb 10')).toBeTruthy();
  });

  test('the tooltip stays inside the chart frame by half its measured width', async () => {
    let markX = 332;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const box = this.hasAttribute('data-tip-date') ? { left: markX, width: 0 } : { left: 0, width: 343 };
      return { ...box, top: 0, height: 0, right: box.left + box.width, bottom: 0, x: box.left, y: 0, toJSON: () => box } as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200);
    const user = userEvent.setup({ skipHover: true });
    const { container } = render(<BarChart bars={bars} labels={barLabels} emphasis="first" grid={null} />);
    await user.click(marks(container)[0] as Element);
    expect((container.querySelector(`.${styles.tip}`) as HTMLElement).style.left).toBe('243px');
    markX = 5;
    await user.click(marks(container)[1] as Element);
    expect((container.querySelector(`.${styles.tip}`) as HTMLElement).style.left).toBe('100px');
  });

  test('a chart keeps its fallback width without a ResizeObserver', () => {
    const { container } = render(<BarChart bars={bars} labels={barLabels} emphasis="first" grid={null} />);
    expect(container.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 320 144');
  });

  test('a chart draws in pixels at the measured width and follows a resize', () => {
    let resized: () => void = () => {};
    let measured = 600;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => measured);
    const { container } = render(<BarChart bars={bars} labels={barLabels} emphasis="first" grid={null} />);
    const svg = container.querySelector('svg');
    expect([svg?.getAttribute('width'), svg?.getAttribute('height'), svg?.getAttribute('viewBox')]).toEqual(['600', '144', '0 0 600 144']);
    measured = 400;
    act(() => resized());
    expect(svg?.getAttribute('viewBox')).toBe('0 0 400 144');
  });

  test('each chart lists the tooltip text of its marks as hidden text', () => {
    render(<BarChart bars={bars} labels={barLabels} emphasis="first" grid={null} />);
    expect(screen.getByText('Mon, Feb 9, 22 due').closest('ul')?.querySelectorAll('li')).toHaveLength(3);
  });

  test('a line chart lists one hidden text per week, also for a week without a point', () => {
    const { container } = render(<LineChart points={linePoints([60, null], [65, null])} labels={lineLabels} format={percent} />);
    const rows = [...(screen.getByText('Week 0, 60% items, 65% grammar').closest('ul')?.querySelectorAll('li') ?? [])];
    expect(rows.map((row) => row.textContent)).toEqual(['Week 0, 60% items, 65% grammar', 'Week 1, -% items, -% grammar']);
    expect(marks(container).map((mark) => mark.getAttribute('data-tip-value'))).toEqual(['60% items, 65% grammar', '60% items, 65% grammar']);
  });
});
