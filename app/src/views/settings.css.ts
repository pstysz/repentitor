import { style } from '@vanilla-extract/css';
import { controlBorder, disabledOpacity, focusOffset, focusRing, hairline } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const switchWidth = '52px';
const switchHeight = '32px';
const knobInset = '4px';
const knobSize = '24px';
const knobTravel = '20px';
const timeMaxWidth = '12rem';

export const section = style({
  marginTop: vars.space['space-7'],
  selectors: { '& + &': { marginTop: vars.space['space-4'] } },
});

export const sectionBody = style({ marginTop: vars.space['space-7'] });

export const switchRow = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: vars.space['space-4'],
  minHeight: vars.layout.tap,
  borderTop: `${hairline} solid ${vars.color.rule}`,
  color: vars.color.ink,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
  cursor: 'pointer',
});

export const switchInput = style({
  position: 'relative',
  flexShrink: 0,
  width: switchWidth,
  height: switchHeight,
  margin: 0,
  appearance: 'none',
  background: vars.color['rule-strong'],
  borderRadius: vars.radius.pill,
  cursor: 'pointer',
  '::before': {
    content: '""',
    position: 'absolute',
    top: knobInset,
    left: knobInset,
    width: knobSize,
    height: knobSize,
    borderRadius: vars.radius.pill,
    background: vars.color.bg,
  },
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
  ':disabled': { opacity: disabledOpacity, cursor: 'not-allowed' },
  selectors: {
    '&:checked': { background: vars.color.ink },
    '&:checked::before': { transform: `translateX(${knobTravel})` },
  },
});

export const fieldset = style({ minInlineSize: 0, margin: 0, padding: 0, border: 0 });

export const legend = style({ padding: 0, marginBottom: vars.space['space-2'] });

export const days = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
  gap: vars.space['space-2'],
});

export const day = style({
  display: 'grid',
  gridTemplateRows: '16px auto',
  justifyItems: 'center',
  alignContent: 'center',
  minHeight: vars.layout.tap,
  margin: 0,
  padding: 0,
  background: 'transparent',
  border: `${controlBorder} solid ${vars.color['rule-strong']}`,
  borderRadius: vars.radius.sm,
  color: vars.color.ink,
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
  cursor: 'pointer',
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
  selectors: {
    '&:hover:not([aria-pressed="true"])': { background: vars.color['surface-2'] },
    '&[aria-pressed="true"]': { background: vars.color.ink, borderColor: vars.color.ink, color: vars.color.bg },
  },
});

export const dayLabel = style({ gridRow: 2 });

export const time = style({ maxWidth: timeMaxWidth });

export const permissionNote = style({
  selectors: { '&:not(:empty)': { marginTop: vars.space['space-2'] } },
});

export const noticeText = style({ margin: 0 });

export const steps = style({
  margin: 0,
  marginTop: vars.space['space-2'],
  paddingInlineStart: vars.space['space-6'],
});

export const error = style({
  margin: 0,
  marginTop: vars.space['space-2'],
  color: vars.color.bad,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
});
