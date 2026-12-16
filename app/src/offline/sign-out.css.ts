import { style } from '@vanilla-extract/css';
import { destructive } from '../theme/button.css.ts';
import {
  floatingFar,
  floatingFarAlphaDark,
  floatingFarAlphaLight,
  floatingNear,
  floatingNearAlphaDark,
  floatingNearAlphaLight,
  googleGap,
  scrimBlack,
  scrimDarkAlpha,
  scrimLightAlpha,
} from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const dialogMax = '440px';
const tint = (color: string, alpha: string): string => `color-mix(in srgb, ${color} ${alpha}, transparent)`;
const scrimLight = tint(vars.color.ink, scrimLightAlpha);
const scrimDark = tint(scrimBlack, scrimDarkAlpha);
const shadowLight = `${floatingFar} ${tint(vars.color.ink, floatingFarAlphaLight)}, ${floatingNear} ${tint(vars.color.ink, floatingNearAlphaLight)}`;
const shadowDark = `${floatingFar} ${tint(scrimBlack, floatingFarAlphaDark)}, ${floatingNear} ${tint(scrimBlack, floatingNearAlphaDark)}`;
const dark = '(prefers-color-scheme: dark)';

export const wrapper = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: vars.space['space-4'],
  marginTop: vars.space['space-10'],
});

export const trigger = style([
  destructive,
  {
    columnGap: googleGap,
    selectors: { '&[aria-busy="true"]:disabled': { opacity: 1 } },
  },
]);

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
  paddingTop: `max(${vars.space['space-4']}, env(safe-area-inset-top, 0px))`,
  paddingRight: `max(${vars.space['space-4']}, env(safe-area-inset-right, 0px))`,
  paddingBottom: `max(${vars.space['space-4']}, env(safe-area-inset-bottom, 0px))`,
  paddingLeft: `max(${vars.space['space-4']}, env(safe-area-inset-left, 0px))`,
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
