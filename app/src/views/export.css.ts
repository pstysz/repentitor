import { style } from '@vanilla-extract/css';
import { controlBorder, focusOffset, focusRing } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const textMinHeight = '240px';

export const section = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-4'],
  marginTop: vars.space['space-7'],
  selectors: { '& + &': { marginTop: vars.space['space-8'] } },
});

export const lead = style({
  margin: 0,
  maxWidth: '60ch',
  color: vars.color['ink-2'],
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const toggle = style({
  alignSelf: 'flex-start',
  paddingInline: vars.space['space-3'],
  selectors: { '&[aria-expanded="true"]': { boxShadow: `inset 0 0 0 ${controlBorder} ${vars.color.ink}` } },
});

export const file = style({ display: 'flex', flexDirection: 'column', gap: vars.space['space-2'] });

export const text = style({
  boxSizing: 'border-box',
  width: '100%',
  minHeight: textMinHeight,
  margin: 0,
  padding: vars.space['space-4'],
  overflow: 'auto',
  resize: 'vertical',
  whiteSpace: 'pre',
  background: vars.color.surface,
  border: `${controlBorder} solid ${vars.color['rule-strong']}`,
  borderRadius: vars.radius.sm,
  color: vars.color.ink,
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  lineHeight: vars.type.body.lineHeight,
  ':focus-visible': { borderColor: vars.color.ink, outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
});

export const copy = style({ alignSelf: 'flex-start' });
