import { type ComplexStyleRule, keyframes, style } from '@vanilla-extract/css';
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
    '&[aria-disabled="true"]': { cursor: 'default' },
    '&[aria-disabled="true"]:not(:disabled, [aria-busy="true"])': {
      color: `color-mix(in srgb, ${vars.color.ink} ${disabledOpacity * 100}%, transparent)`,
      borderColor: `color-mix(in srgb, ${vars.color.ink} ${disabledOpacity * 100}%, transparent)`,
      '@media': { '(forced-colors: active)': { color: 'GrayText', borderColor: 'GrayText' } },
    },
    '&:hover:not(:disabled, [aria-disabled="true"])': { background: `color-mix(in srgb, ${vars.color.ink} ${hoverTint}, transparent)` },
    '&:active:not(:disabled, [aria-disabled="true"])': { transform: `translateY(${pressShift})` },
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
  '@media': { '(forced-colors: active)': { border: `${controlBorder} solid` } },
  selectors: {
    '&[aria-disabled="true"]': { cursor: 'default' },
    '&[aria-disabled="true"]:not(:disabled, [aria-busy="true"])': {
      color: `color-mix(in srgb, ${vars.color['on-primary']} ${disabledOpacity * 100}%, ${vars.color.bg})`,
      background: `color-mix(in srgb, ${vars.color['line-items-primary']} ${disabledOpacity * 100}%, transparent)`,
      '@media': { '(forced-colors: active)': { color: 'GrayText', borderColor: 'GrayText' } },
    },
    '&:hover:not(:disabled, [aria-disabled="true"])': { background: vars.color['line-items-primary-hover'] },
    '&:active:not(:disabled, [aria-disabled="true"])': { transform: `translateY(${pressShift})` },
  },
});

export const textButton = style({
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: vars.layout.tap,
  margin: 0,
  padding: 0,
  background: 'transparent',
  border: 'none',
  color: vars.color['ink-2'],
  cursor: 'pointer',
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
  borderRadius: vars.radius.sm,
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
  selectors: {
    '&:disabled': { opacity: disabledOpacity, cursor: 'default' },
    '&[aria-disabled="true"]': { cursor: 'default' },
    '&[aria-disabled="true"]:not(:disabled, [aria-busy="true"])': {
      color: `color-mix(in srgb, ${vars.color['ink-2']} ${disabledOpacity * 100}%, transparent)`,
      '@media': { '(forced-colors: active)': { color: 'GrayText' } },
    },
    '&:hover:not(:disabled, [aria-disabled="true"])': { background: vars.color['surface-2'] },
    '&:active:not(:disabled, [aria-disabled="true"])': { transform: `translateY(${pressShift})` },
  },
});

export const destructive = style([secondary, { minHeight: vars.layout['control-h'] }]);

const slide = keyframes({
  from: { transform: 'translateX(-100%)' },
  to: { transform: 'translateX(250%)' },
});

const bounce = keyframes({
  from: { transform: 'translateX(0)' },
  to: { transform: 'translateX(150%)' },
});

const line = {
  position: 'relative',
  boxSizing: 'border-box',
  flexShrink: 0,
  overflow: 'hidden',
  height: spinnerStroke,
  background: 'color-mix(in srgb, currentColor 25%, transparent)',
  borderRadius: vars.radius.pill,
  '::after': {
    content: '""',
    position: 'absolute',
    inset: 0,
    width: '40%',
    background: 'currentColor',
    borderRadius: vars.radius.pill,
    animation: `${slide} ${spinnerPeriod} ease-in-out infinite`,
  },
  '@media': {
    '(forced-colors: active)': { '::after': { borderTop: `${spinnerStroke} solid`, animationName: bounce, animationDirection: 'alternate' } },
  },
} satisfies ComplexStyleRule;

export const spinner = style({ ...line, width: spinnerSize });

export const loadingLine = style({ ...line, display: 'block', width: `calc(${spinnerSize} * 6)`, margin: 0 });
