import { style } from '@vanilla-extract/css';
import { bandTitleWeight, focusOffset, focusRing, hoverTint, pressShift } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const wide = '(min-width: 1024px)';

export const shell = style({
  display: 'flex',
  flexDirection: 'column',
  minHeight: '100dvh',
  '@media': {
    [wide]: { flexDirection: 'row' },
  },
});

export const main = style({ flex: 1, minWidth: 0 });

export const band = style({
  height: vars.layout['band-h'],
  background: vars.color['line-items-plate'],
  color: vars.color['line-items-on'],
});

const columnBox = {
  maxWidth: vars.layout['card-max'],
  margin: '0 auto',
  paddingInline: vars.space['space-4'],
} as const;

export const bandInner = style({
  ...columnBox,
  display: 'flex',
  alignItems: 'center',
  gap: vars.space['space-2'],
  height: '100%',
});

export const title = style({
  margin: 0,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: bandTitleWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
  '@media': {
    [wide]: {
      fontSize: vars.type.verdict.fontSize,
      lineHeight: vars.type.verdict.lineHeight,
      letterSpacing: vars.type.verdict.letterSpacing,
    },
  },
});

export const back = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: vars.space['space-1'],
  flexShrink: 0,
  minHeight: vars.layout.tap,
  marginInlineStart: `calc(-1 * ${vars.space['space-2']})`,
  paddingInline: vars.space['space-2'],
  borderRadius: vars.radius.sm,
  color: 'inherit',
  textDecoration: 'none',
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  ':hover': { background: `color-mix(in srgb, ${vars.color['line-items-on']} ${hoverTint}, transparent)` },
  ':active': { transform: `translateY(${pressShift})` },
  ':focus-visible': { outline: `${focusRing} solid ${vars.color['line-items-on']}`, outlineOffset: focusOffset },
});

export const column = style({
  ...columnBox,
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-6'],
  paddingBlock: vars.space['space-6'],
});
