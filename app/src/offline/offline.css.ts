import { style } from '@vanilla-extract/css';
import { vars } from '../theme/theme.css.ts';

export const note = style({
  display: 'flex',
  alignItems: 'center',
  gap: vars.space['space-2'],
  margin: 0,
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
  color: vars.color['ink-2'],
});

export const icon = style({
  display: 'flex',
  flexShrink: 0,
  color: vars.color.warn,
});

export const mark = style({ stroke: vars.color['on-warn'] });
