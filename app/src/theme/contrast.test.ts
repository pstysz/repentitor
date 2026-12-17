import { expect, test } from 'vitest';
import { tokens } from './tokens.generated.ts';

const channel = (hex: string, offset: number): number => {
  const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex: string): number => 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);

const contrast = (a: string, b: string): number => {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
};

test('the contrast helper matches the WCAG extremes', () => {
  expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
});

test.each(['light', 'dark'] as const)('the selected segment fill and its focus ring are distinct in the %s theme', (theme) => {
  const colors = tokens.colors[theme];
  expect(contrast(colors.current, colors.bg)).toBeGreaterThanOrEqual(3);
  expect(contrast(colors.current, colors['surface-2'])).toBeGreaterThanOrEqual(3);
  expect(contrast(colors['on-current'], colors.current)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colors.focus, colors.bg)).toBeGreaterThanOrEqual(3);
  expect(contrast(colors.focus, colors['surface-2'])).toBeGreaterThanOrEqual(3);
});

test.each(['light', 'dark'] as const)('the selected day fill is distinct in the %s theme', (theme) => {
  const colors = tokens.colors[theme];
  expect(contrast(colors.ink, colors.bg)).toBeGreaterThanOrEqual(3);
  expect(contrast(colors.ink, colors['surface-2'])).toBeGreaterThanOrEqual(3);
  expect(contrast(colors.bg, colors.ink)).toBeGreaterThanOrEqual(4.5);
});
