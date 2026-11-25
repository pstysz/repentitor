import { style, styleVariants } from '@vanilla-extract/css';
import { chipBorder, chipHeight, chipPadding } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const base = style({
  display: 'inline-flex',
  alignItems: 'center',
  boxSizing: 'border-box',
  minHeight: chipHeight,
  paddingInline: chipPadding,
  background: vars.color.bg,
  border: `${chipBorder} solid ${vars.color['rule-strong']}`,
  borderRadius: vars.radius.pill,
  color: vars.color.ink,
  whiteSpace: 'nowrap',
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
});

export const chip = styleVariants({
  plain: [base],
  ok: [base, { background: vars.color['ok-bg'], borderColor: vars.color.ok, color: vars.color.ok }],
  bad: [base, { background: vars.color['bad-bg'], borderColor: vars.color.bad, color: vars.color.bad }],
});
