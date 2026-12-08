import { style } from '@vanilla-extract/css';
import { hairline } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

export const probe = style({
  position: 'fixed',
  visibility: 'hidden',
  pointerEvents: 'none',
  paddingTop: 'env(safe-area-inset-top, 0px)',
  paddingRight: 'env(safe-area-inset-right, 0px)',
  paddingBottom: 'env(safe-area-inset-bottom, 0px)',
  paddingLeft: 'env(safe-area-inset-left, 0px)',
});

export const list = style({
  margin: 0,
  marginTop: vars.space['space-5'],
  borderTop: `${hairline} solid ${vars.color.rule}`,
});

export const row = style({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  alignItems: 'baseline',
  columnGap: vars.space['space-3'],
  paddingBlock: vars.space['space-2'],
  borderBottom: `${hairline} solid ${vars.color.rule}`,
});

export const name = style({
  color: vars.color['ink-2'],
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
});

export const value = style({
  margin: 0,
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
  overflowWrap: 'anywhere',
});
