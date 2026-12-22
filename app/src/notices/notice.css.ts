import { style, styleVariants } from '@vanilla-extract/css';
import { tabHeight } from '../nav/nav.css.ts';
import { hairline } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const wide = '(min-width: 1024px)';

const sidePadding = {
  paddingLeft: `max(${vars.space['space-4']}, env(safe-area-inset-left, 0px))`,
  paddingRight: `max(${vars.space['space-4']}, env(safe-area-inset-right, 0px))`,
};

const base = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: vars.space['space-3'],
  padding: vars.space['space-4'],
  background: vars.color.surface,
  border: `${hairline} solid ${vars.color.rule}`,
  borderRadius: vars.radius.md,
  color: vars.color.ink,
});

export const notice = styleVariants({
  info: [base],
  warn: [base, { background: vars.color['warn-bg'], borderColor: vars.color.warn }],
  bad: [base, { background: vars.color['bad-bg'], borderColor: vars.color.bad }],
});

const iconBase = style({ display: 'flex', flexShrink: 0, color: vars.color.ink });

export const icon = styleVariants({
  info: [iconBase],
  warn: [iconBase, { color: vars.color.warn }],
  bad: [iconBase, { color: vars.color.bad }],
});

export const content = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-1'],
  minWidth: 0,
});

export const title = style({
  margin: 0,
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const text = style({
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const actions = style({
  display: 'flex',
  flexWrap: 'wrap',
  gap: vars.space['space-2'],
  marginTop: vars.space['space-2'],
});

export const flashSlot = style({
  maxWidth: vars.layout['card-max'],
  margin: '0 auto',
  ...sidePadding,
  selectors: {
    '&:not(:empty)': { paddingTop: vars.space['space-6'] },
  },
});

export const toastViewport = style({
  position: 'fixed',
  insetInline: 0,
  bottom: `calc(${tabHeight} + ${hairline} + ${vars.space['space-4']} + env(safe-area-inset-bottom, 0px))`,
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-2'],
  maxWidth: vars.layout['card-max'],
  margin: '0 auto',
  ...sidePadding,
  pointerEvents: 'none',
  '@media': {
    [wide]: { left: vars.layout['rail-w'], bottom: `calc(${vars.space['space-4']} + env(safe-area-inset-bottom, 0px))` },
  },
});

export const toastViewportBare = style([
  toastViewport,
  { bottom: `calc(${vars.space['space-4']} + env(safe-area-inset-bottom, 0px))`, '@media': { [wide]: { left: 0 } } },
]);

export const toastSlot = style({
  position: 'absolute',
  insetInline: 0,
  bottom: '100%',
  pointerEvents: 'none',
});

export const toastRoot = style({ pointerEvents: 'auto' });

export const toastSlotInFlow = style({
  selectors: {
    [`&:not(:has(${toastRoot}))`]: { position: 'absolute' },
  },
});

export const toastViewportInSlot = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-2'],
  pointerEvents: 'none',
});
