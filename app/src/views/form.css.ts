import { style } from '@vanilla-extract/css';
import { controlBorder, fineText, focusOffset, focusRing, googleGap } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const checkboxSize = '24px';
const chevronSize = '10px';

export const heading = style({
  margin: 0,
  fontFamily: vars.type.heading.fontFamily,
  fontSize: vars.type.heading.fontSize,
  fontWeight: vars.type.heading.fontWeight,
  lineHeight: vars.type.heading.lineHeight,
  letterSpacing: vars.type.heading.letterSpacing,
});

export const form = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-6'],
  marginTop: vars.space['space-7'],
});

export const field = style({ display: 'flex', flexDirection: 'column', gap: vars.space['space-2'] });

export const label = style({
  color: vars.color['ink-2'],
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
});

export const help = style({
  margin: 0,
  color: vars.color['ink-3'],
  fontSize: fineText,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const error = style([help, { color: vars.color.bad, fontWeight: vars.type.label.fontWeight }]);

export const input = style({
  boxSizing: 'border-box',
  width: '100%',
  minHeight: vars.layout['control-h'],
  margin: 0,
  paddingInline: vars.space['space-4'],
  background: vars.color.surface,
  border: `${controlBorder} solid ${vars.color['rule-strong']}`,
  borderRadius: vars.radius.sm,
  color: vars.color.ink,
  caretColor: vars.color['line-items'],
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
  ':hover': { borderColor: vars.color['ink-2'] },
  ':focus-visible': { borderColor: vars.color.ink, outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
});

export const select = style([input, { appearance: 'none', paddingInlineEnd: vars.space['space-9'] }]);

export const selectBox = style({
  position: 'relative',
  '::after': {
    content: '""',
    position: 'absolute',
    insetInlineEnd: vars.space['space-5'],
    top: '50%',
    width: chevronSize,
    height: chevronSize,
    borderRight: `${controlBorder} solid ${vars.color['ink-2']}`,
    borderBottom: `${controlBorder} solid ${vars.color['ink-2']}`,
    transform: 'translateY(-75%) rotate(45deg)',
    pointerEvents: 'none',
  },
});

export const check = style({
  display: 'flex',
  alignItems: 'center',
  gap: vars.space['space-3'],
  minHeight: vars.layout.tap,
  color: vars.color.ink,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
  cursor: 'pointer',
});

export const checkbox = style({
  flexShrink: 0,
  width: checkboxSize,
  height: checkboxSize,
  margin: 0,
  accentColor: vars.color.ink,
  cursor: 'pointer',
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
});

export const submit = style({
  width: '100%',
  columnGap: googleGap,
  selectors: { '&[aria-busy="true"]:disabled': { opacity: 1 } },
});

export const status = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: vars.space['space-2'],
  margin: 0,
  marginTop: vars.space['space-2'],
  color: vars.color['ink-2'],
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
});

export const statusIcon = style({ display: 'flex', flexShrink: 0 });
