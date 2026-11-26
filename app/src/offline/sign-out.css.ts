import { style } from '@vanilla-extract/css';
import { vars } from '../theme/theme.css.ts';

const dialogMax = '440px';
const scrimLight = 'color-mix(in srgb, #0b1626 55%, transparent)';
const scrimDark = 'color-mix(in srgb, #000000 62%, transparent)';
const shadowLight = '0 16px 40px color-mix(in srgb, #0b1626 28%, transparent), 0 2px 6px color-mix(in srgb, #0b1626 18%, transparent)';
const shadowDark = '0 16px 40px color-mix(in srgb, #000000 60%, transparent), 0 2px 6px color-mix(in srgb, #000000 40%, transparent)';
const dark = '(prefers-color-scheme: dark)';

export const wrapper = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'stretch',
  gap: vars.space['space-3'],
  marginTop: vars.space['space-7'],
});

export const scrim = style({
  position: 'fixed',
  inset: 0,
  background: scrimLight,
  '@media': { [dark]: { background: scrimDark } },
});

export const viewport = style({
  position: 'fixed',
  inset: 0,
  display: 'grid',
  placeItems: 'center',
  padding: vars.space['space-4'],
});

export const dialog = style({
  boxSizing: 'border-box',
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-4'],
  width: '100%',
  maxWidth: dialogMax,
  padding: vars.space['space-6'],
  background: vars.color.raised,
  color: vars.color.ink,
  borderRadius: vars.radius.md,
  boxShadow: shadowLight,
  '@media': { [dark]: { boxShadow: shadowDark } },
});

export const title = style({
  margin: 0,
  fontFamily: vars.type.heading.fontFamily,
  fontSize: vars.type.heading.fontSize,
  fontWeight: vars.type.heading.fontWeight,
  lineHeight: vars.type.heading.lineHeight,
  letterSpacing: vars.type.heading.letterSpacing,
});

export const text = style({
  margin: 0,
  color: vars.color['ink-2'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const actions = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-3'],
  marginTop: vars.space['space-2'],
});
