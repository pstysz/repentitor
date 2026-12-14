import { style, styleVariants } from '@vanilla-extract/css';
import { hairline } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const wide = '(min-width: 1024px)';

const strip = style({
  background: vars.color.surface,
  borderBottom: `${hairline} solid ${vars.color.rule}`,
  paddingBlock: vars.space['space-3'],
  paddingLeft: 'env(safe-area-inset-left, 0px)',
  paddingRight: 'env(safe-area-inset-right, 0px)',
  color: vars.color.ink,
});

export const banner = styleVariants({
  maintenance: [strip],
  hardStop: [strip, { background: vars.color['warn-bg'], borderBottomColor: vars.color.warn }],
});

export const inner = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: vars.space['space-3'],
  maxWidth: vars.layout['card-max'],
  margin: '0 auto',
  paddingInline: vars.space['space-4'],
});

export const innerWide = style({
  '@media': {
    [wide]: { maxWidth: vars.layout['admin-max'] },
  },
});

export const icon = styleVariants({
  maintenance: { display: 'flex', flexShrink: 0, color: vars.color['ink-2'] },
  hardStop: { display: 'flex', flexShrink: 0, color: vars.color.warn },
});

export const content = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-1'],
  minWidth: 0,
});

export const title = style({
  margin: 0,
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const text = style({
  margin: 0,
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});
