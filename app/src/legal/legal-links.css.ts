import { style } from '@vanilla-extract/css';
import { focusOffset, focusRing } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

export const row = style({
  display: 'flex',
  flexWrap: 'wrap',
  columnGap: vars.space['space-6'],
});

export const link = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: vars.space['space-1'],
  minHeight: vars.layout.tap,
  color: vars.color['ink-2'],
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
  textDecoration: 'underline',
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
});

export const icon = style({ display: 'flex', flexShrink: 0 });
