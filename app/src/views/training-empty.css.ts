import { style } from '@vanilla-extract/css';
import { vars } from '../theme/theme.css.ts';

export const section = style({ paddingTop: vars.space['space-6'] });

export const heading = style({
  margin: 0,
  fontFamily: vars.type.heading.fontFamily,
  fontSize: vars.type.heading.fontSize,
  fontWeight: vars.type.heading.fontWeight,
  lineHeight: vars.type.heading.lineHeight,
  letterSpacing: vars.type.heading.letterSpacing,
});

export const lead = style({
  margin: 0,
  marginTop: vars.space['space-3'],
  maxWidth: '60ch',
  color: vars.color['ink-2'],
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});
