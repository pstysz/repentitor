import { style } from '@vanilla-extract/css';
import { googleGap, hairline } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

export const subject = style({
  display: 'grid',
  gap: vars.space['space-1'],
  paddingBlock: vars.space['space-3'],
  borderBlock: `${hairline} solid ${vars.color.rule}`,
});

export const subjectLabel = style({
  color: vars.color['ink-2'],
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
});

export const subjectValue = style({
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
  overflowWrap: 'anywhere',
});

export const detail = style({
  color: vars.color['ink-3'],
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
});

export const fields = style({ display: 'flex', flexDirection: 'column', gap: vars.space['space-2'] });

export const failed = style({
  margin: 0,
  color: vars.color.bad,
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: 700,
  lineHeight: vars.type.body.lineHeight,
});

export const confirm = style({ columnGap: googleGap, selectors: { '&[aria-busy="true"]:disabled': { opacity: 1 } } });

export const cancel = style({ justifyContent: 'center' });
