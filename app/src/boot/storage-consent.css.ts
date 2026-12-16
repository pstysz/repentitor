import { style } from '@vanilla-extract/css';
import { hairline } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const columnMax = '480px';

export const page = style({
  display: 'grid',
  alignContent: 'center',
  justifyItems: 'center',
  minHeight: '100%',
  boxSizing: 'border-box',
  paddingTop: vars.space['space-9'],
  paddingBottom: `max(${vars.space['space-9']}, env(safe-area-inset-bottom, 0px))`,
  paddingLeft: 'env(safe-area-inset-left, 0px)',
  paddingRight: 'env(safe-area-inset-right, 0px)',
  background: vars.color.bg,
  color: vars.color.ink,
});

export const card = style({
  display: 'flex',
  flexDirection: 'column',
  boxSizing: 'border-box',
  width: `min(100% - 2 * ${vars.space['space-4']}, ${columnMax})`,
  padding: vars.space['space-6'],
  background: vars.color.surface,
  border: `${hairline} solid ${vars.color.rule}`,
  borderRadius: vars.radius.md,
});

export const line = style({ display: 'flex', alignItems: 'center' });

export const stop = style({
  boxSizing: 'border-box',
  width: '10px',
  height: '10px',
  border: `2px solid ${vars.color['line-items']}`,
  borderRadius: vars.radius.pill,
});

export const bar = style({ width: vars.space['space-7'], height: '5px', background: vars.color['line-items'] });

export const title = style({
  margin: 0,
  marginTop: vars.space['space-6'],
  fontFamily: vars.type.heading.fontFamily,
  fontSize: vars.type.heading.fontSize,
  fontWeight: vars.type.heading.fontWeight,
  lineHeight: vars.type.heading.lineHeight,
  letterSpacing: vars.type.heading.letterSpacing,
  outline: 'none',
});

export const text = style({
  margin: 0,
  marginTop: vars.space['space-3'],
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const link = style({ alignSelf: 'flex-start', marginTop: vars.space['space-1'] });

export const withdrawSettings = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  marginTop: vars.space['space-4'],
  paddingTop: vars.space['space-2'],
  borderTop: `${hairline} solid ${vars.color.rule}`,
});

export const withdrawButton = style({ marginTop: vars.space['space-4'] });

export const withdrawSignIn = style({ alignSelf: 'flex-start', marginTop: vars.space['space-1'], textDecoration: 'none' });

export const actions = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-3'],
  marginTop: vars.space['space-6'],
});
