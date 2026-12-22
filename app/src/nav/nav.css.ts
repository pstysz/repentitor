import { style } from '@vanilla-extract/css';
import {
  badgeHeight,
  badgeLeft,
  badgeMinWidth,
  badgePadding,
  badgeTop,
  controlBorder,
  countWeight,
  dotLeft,
  dotSize,
  dotTop,
  focusRing,
  hairline,
  railTabHeight,
  tabPillWidth,
} from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const wide = '(min-width: 1024px)';
const inset = 'env(safe-area-inset-bottom, 0px)';
const freeSpace = `(${vars.space['space-10']} - ${vars.space['space-7']} - ${vars.space['space-1']} - ${vars.type.small.fontSize} * ${vars.type.small.lineHeight}) / 2`;
const absorbed = `max(0px, min(${inset}, ${freeSpace}))`;
export const tabHeight = `calc(${vars.space['space-10']} - ${absorbed})`;

export const nav = style({
  order: 1,
  position: 'sticky',
  bottom: 0,
  zIndex: 1,
  background: vars.color.bg,
  borderTop: `${hairline} solid ${vars.color.rule}`,
  paddingBottom: 'env(safe-area-inset-bottom, 0px)',
  paddingLeft: `max(env(safe-area-inset-left, 0px), min(env(safe-area-inset-bottom, 0px), ${vars.space['space-3']}))`,
  paddingRight: `max(env(safe-area-inset-right, 0px), min(env(safe-area-inset-bottom, 0px), ${vars.space['space-3']}))`,
  '@media': {
    '(max-width: 1023px)': {
      selectors: { ':root[data-keyboard] &': { display: 'none' } },
    },
    [wide]: {
      order: 0,
      top: 0,
      alignSelf: 'flex-start',
      width: vars.layout['rail-w'],
      height: 'calc(var(--app-h, 100dvh) - env(safe-area-inset-top, 0px))',
      boxSizing: 'border-box',
      paddingTop: vars.space['space-4'],
      paddingBottom: vars.space['space-4'],
      paddingInline: vars.space['space-2'],
      background: vars.color.surface,
      borderTop: 'none',
    },
  },
});

export const list = style({
  display: 'flex',
  margin: 0,
  padding: 0,
  listStyle: 'none',
  '@media': {
    [wide]: { flexDirection: 'column', gap: vars.space['space-2'] },
  },
});

export const item = style({ flex: 1 });

export const tab = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: vars.space['space-1'],
  boxSizing: 'border-box',
  minHeight: tabHeight,
  paddingTop: absorbed,
  color: vars.color['ink-2'],
  textDecoration: 'none',
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: `calc(min(${inset}, ${focusRing}) - ${focusRing})` },
  selectors: {
    '&[aria-current="page"]': { color: vars.color['line-items'] },
  },
  '@media': {
    [wide]: { minHeight: railTabHeight, paddingTop: 0, borderRadius: vars.radius.md, ':focus-visible': { outlineOffset: `-${focusRing}` } },
  },
});

export const badge = style({
  position: 'absolute',
  top: badgeTop,
  left: badgeLeft,
  boxSizing: 'border-box',
  minWidth: badgeMinWidth,
  height: badgeHeight,
  paddingInline: badgePadding,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: vars.radius.pill,
  outline: `${controlBorder} solid ${vars.color.bg}`,
  background: vars.color.badge,
  color: vars.color['on-badge'],
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: countWeight,
  lineHeight: vars.type.small.lineHeight,
  '@media': {
    [wide]: { outlineColor: vars.color.surface },
  },
});

export const dot = style({
  position: 'absolute',
  top: dotTop,
  left: dotLeft,
  boxSizing: 'border-box',
  width: dotSize,
  height: dotSize,
  borderRadius: vars.radius.pill,
  outline: `${controlBorder} solid ${vars.color.bg}`,
  background: vars.color.ink,
  '@media': {
    [wide]: { outlineColor: vars.color.surface },
  },
});

export const pill = style({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: tabPillWidth,
  height: vars.space['space-7'],
  borderRadius: vars.radius.pill,
  selectors: {
    [`${tab}[aria-current="page"] &`]: { background: vars.color['line-items-soft'] },
  },
});
