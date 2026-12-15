import { style } from '@vanilla-extract/css';
import { hairline } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

export const summary = style({
  display: 'grid',
  margin: 0,
  background: vars.color.surface,
  border: `${hairline} solid ${vars.color.rule}`,
  borderRadius: vars.radius.md,
});

export const row = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  columnGap: vars.space['space-3'],
  padding: vars.space['space-3'],
  selectors: { '&:not(:first-child)': { borderTop: `${hairline} solid ${vars.color.rule}` } },
});

export const rowLabel = style({
  margin: 0,
  color: vars.color['ink-2'],
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
});

export const rowValue = style({
  margin: 0,
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const none = style({
  display: 'flex',
  alignItems: 'center',
  gap: vars.space['space-2'],
  margin: 0,
  color: vars.color['ink-2'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});
