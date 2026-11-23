import { style } from '@vanilla-extract/css';
import { vars } from '../theme/theme.css.ts';

const wide = '(min-width: 1024px)';
const railWidth = '104px';
const railTabHeight = '72px';
const pillWidth = '56px';
const hairline = '1px';
const focusRing = '2px';

export const nav = style({
  order: 1,
  position: 'sticky',
  bottom: 0,
  background: vars.color.bg,
  borderTop: `${hairline} solid ${vars.color.rule}`,
  '@media': {
    [wide]: {
      order: 0,
      top: 0,
      alignSelf: 'flex-start',
      width: railWidth,
      height: '100dvh',
      boxSizing: 'border-box',
      padding: `${vars.space['space-4']} ${vars.space['space-2']}`,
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
  minHeight: vars.space['space-10'],
  color: vars.color['ink-2'],
  textDecoration: 'none',
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: `-${focusRing}` },
  selectors: {
    '&[aria-current="page"]': { color: vars.color['line-items'] },
  },
  '@media': {
    [wide]: { minHeight: railTabHeight, borderRadius: vars.radius.md },
  },
});

export const pill = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: pillWidth,
  height: vars.space['space-7'],
  borderRadius: vars.radius.pill,
  selectors: {
    [`${tab}[aria-current="page"] &`]: { background: vars.color['line-items-soft'] },
  },
});
