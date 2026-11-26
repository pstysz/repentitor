import { keyframes, style } from '@vanilla-extract/css';
import {
  controlBorder,
  disabledOpacity,
  focusOffset,
  focusRing,
  hoverTint,
  pressShift,
  spinnerPeriod,
  spinnerSize,
  spinnerStroke,
} from './constants.ts';
import { vars } from './theme.css.ts';

export const secondary = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: vars.layout.tap,
  margin: 0,
  paddingInline: vars.space['space-4'],
  background: 'transparent',
  border: `${controlBorder} solid ${vars.color.ink}`,
  borderRadius: vars.radius.sm,
  color: vars.color.ink,
  cursor: 'pointer',
  fontFamily: vars.type.button.fontFamily,
  fontSize: vars.type.button.fontSize,
  fontWeight: vars.type.button.fontWeight,
  lineHeight: vars.type.button.lineHeight,
  letterSpacing: vars.type.button.letterSpacing,
  fontVariantNumeric: 'tabular-nums',
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
  ':disabled': { opacity: disabledOpacity, cursor: 'default' },
  selectors: {
    '&:hover:not(:disabled)': { background: `color-mix(in srgb, ${vars.color.ink} ${hoverTint}, transparent)` },
    '&:active:not(:disabled)': { transform: `translateY(${pressShift})` },
  },
});

export const plain = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: vars.layout.tap,
  margin: 0,
  paddingInline: vars.space['space-4'],
  background: 'transparent',
  border: 'none',
  borderRadius: vars.radius.sm,
  color: vars.color['ink-2'],
  cursor: 'pointer',
  fontFamily: vars.type.button.fontFamily,
  fontSize: vars.type.button.fontSize,
  fontWeight: vars.type.button.fontWeight,
  lineHeight: vars.type.button.lineHeight,
  letterSpacing: vars.type.button.letterSpacing,
  fontVariantNumeric: 'tabular-nums',
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
  ':disabled': { opacity: disabledOpacity, cursor: 'default' },
  selectors: {
    '&:hover:not(:disabled)': { background: `color-mix(in srgb, ${vars.color.ink} ${hoverTint}, transparent)` },
    '&:active:not(:disabled)': { transform: `translateY(${pressShift})` },
  },
});

export const primary = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: vars.layout['control-h'],
  margin: 0,
  paddingInline: vars.space['space-4'],
  background: vars.color['line-items-primary'],
  border: 'none',
  borderRadius: vars.radius.sm,
  color: vars.color['on-primary'],
  cursor: 'pointer',
  fontFamily: vars.type.button.fontFamily,
  fontSize: vars.type.button.fontSize,
  fontWeight: vars.type.button.fontWeight,
  lineHeight: vars.type.button.lineHeight,
  letterSpacing: vars.type.button.letterSpacing,
  fontVariantNumeric: 'tabular-nums',
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
  ':disabled': { opacity: disabledOpacity, cursor: 'default' },
  selectors: {
    '&:hover:not(:disabled)': { background: vars.color['line-items-primary-hover'] },
    '&:active:not(:disabled)': { transform: `translateY(${pressShift})` },
  },
});

export const destructive = style([secondary, { minHeight: vars.layout['control-h'] }]);

const turn = keyframes({ to: { transform: 'rotate(360deg)' } });

export const spinner = style({
  boxSizing: 'border-box',
  flexShrink: 0,
  width: spinnerSize,
  height: spinnerSize,
  border: `${spinnerStroke} solid currentColor`,
  borderRightColor: 'transparent',
  borderRadius: vars.radius.pill,
  animation: `${turn} ${spinnerPeriod} linear infinite`,
  '@media': { '(prefers-reduced-motion: reduce)': { animation: 'none' } },
});
