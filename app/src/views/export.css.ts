import { style } from '@vanilla-extract/css';
import { controlBorder, disabledOpacity, focusOffset, focusRing, googleGap } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const textMinHeight = '240px';

const faded = (color: string): string => `color-mix(in srgb, ${color} ${disabledOpacity * 100}%, transparent)`;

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
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

export const status = style({ marginTop: `calc(-1 * ${vars.space['space-4']})` });

export const toggle = style({
  alignSelf: 'flex-start',
  columnGap: googleGap,
  position: 'relative',
  ':disabled': { opacity: disabledOpacity, cursor: 'default' },
  selectors: {
    '&[aria-expanded="true"]': { boxShadow: `inset 0 0 0 ${controlBorder} ${vars.color.ink}` },
    '&[aria-expanded="true"]::after': {
      '@media': {
        '(forced-colors: active)': { content: '""', position: 'absolute', inset: 0, border: `${controlBorder} solid`, borderRadius: 'inherit' },
      },
    },
    '&[aria-disabled="true"]': { cursor: 'default' },
    '&[aria-disabled="true"]:not([aria-busy="true"])': {
      color: faded(vars.color['ink-2']),
      '@media': { '(forced-colors: active)': { color: 'GrayText' } },
    },
    '&[aria-expanded="true"][aria-disabled="true"]:not([aria-busy="true"])': {
      boxShadow: `inset 0 0 0 ${controlBorder} ${faded(vars.color.ink)}`,
    },
  },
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
  ':hover': { borderColor: vars.color['ink-2'] },
  ':focus-visible': { borderColor: vars.color.ink, outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
});

export const copy = style({ alignSelf: 'flex-start' });

export const group = style({ display: 'flex', flexDirection: 'column', minInlineSize: 0, margin: 0, padding: 0, border: 0 });

export const legend = style({ padding: 0, marginBottom: vars.space['space-2'] });

export const actions = style({ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: vars.space['space-4'] });
