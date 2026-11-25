import { style } from '@vanilla-extract/css';
import { focusOffset, focusRing, hairline } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

export const subhead = style({
  margin: 0,
  marginBottom: vars.space['space-3'],
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const card = style({
  display: 'grid',
  gap: vars.space['space-4'],
  padding: vars.space['space-4'],
  border: `${hairline} solid ${vars.color.rule}`,
  borderRadius: vars.radius.md,
  background: vars.color.surface,
  color: vars.color.ink,
  textDecoration: 'none',
  ':hover': { background: vars.color['surface-2'] },
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
});

export const head = style({
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0, 1fr) auto',
  alignItems: 'center',
  columnGap: vars.space['space-3'],
});

export const title = style({
  display: 'block',
  fontFamily: vars.type.verdict.fontFamily,
  fontSize: vars.type.verdict.fontSize,
  fontWeight: vars.type.verdict.fontWeight,
  lineHeight: '1.15',
});

export const meta = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: vars.space['space-2'],
  color: vars.color['ink-3'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const chevron = style({ display: 'flex', color: vars.color['ink-3'] });

export const counts = style({
  display: 'flex',
  flexWrap: 'wrap',
  gap: `${vars.space['space-2']} ${vars.space['space-5']}`,
  margin: 0,
  padding: 0,
  listStyle: 'none',
  color: vars.color['ink-2'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const number = style({ color: vars.color.ink, fontWeight: 800 });
