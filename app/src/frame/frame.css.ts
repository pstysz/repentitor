import { style } from '@vanilla-extract/css';
import { vars } from '../theme/theme.css.ts';

const wide = '(min-width: 1024px)';
const columnMax = '640px';
const tap = '44px';
const focusRing = '2px';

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
  height: vars.space['space-10'],
  background: vars.color['line-items-plate'],
  color: vars.color['line-items-on'],
});

const columnBox = {
  maxWidth: columnMax,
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
  fontWeight: 700,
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
  minHeight: tap,
  marginInlineStart: `calc(-1 * ${vars.space['space-2']})`,
  paddingInline: vars.space['space-2'],
  borderRadius: vars.radius.sm,
  color: 'inherit',
  textDecoration: 'none',
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  ':focus-visible': { outline: `${focusRing} solid ${vars.color['line-items-on']}` },
});

export const column = style({
  ...columnBox,
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-6'],
  paddingBlock: vars.space['space-6'],
});
