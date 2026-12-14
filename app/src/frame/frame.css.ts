import { createVar, globalStyle, style } from '@vanilla-extract/css';
import { bandTitleWeight, focusOffset, focusRing, hoverTint, pressShift, scrimBlack, scrimDarkAlpha, scrimLightAlpha } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const wide = '(min-width: 1024px)';

export const shell = style({
  display: 'flex',
  flexDirection: 'column',
  minHeight: '100%',
  '@media': {
    [wide]: { flexDirection: 'row' },
  },
});

export const main = style({ flex: 1, minWidth: 0 });

export const bandPlate = createVar();
export const bandOn = createVar();

const lines = {
  items: { plate: vars.color['line-items-plate'], on: vars.color['line-items-on'] },
  grammar: { plate: vars.color['line-grammar-plate'], on: vars.color['line-grammar-on'] },
  translations: { plate: vars.color['line-translations-plate'], on: vars.color['line-translations-on'] },
} as const;

const onLine = (line: keyof typeof lines): string => (line === 'items' ? '' : `[data-line="${line}"]`);

export const band = style({
  vars: { [bandPlate]: lines.items.plate, [bandOn]: lines.items.on },
  position: 'sticky',
  top: 0,
  zIndex: 1,
  height: vars.layout['band-h'],
  paddingLeft: 'env(safe-area-inset-left, 0px)',
  paddingRight: 'env(safe-area-inset-right, 0px)',
  background: bandPlate,
  color: bandOn,
  selectors: Object.fromEntries(
    (['grammar', 'translations'] as const).map((line) => [
      `&${onLine(line)}`,
      { vars: { [bandPlate]: lines[line].plate, [bandOn]: lines[line].on } },
    ]),
  ),
});

const dark = '(prefers-color-scheme: dark)';
const statusInset = 'env(safe-area-inset-top, 0px)';
const dimLight = `color-mix(in srgb, ${vars.color.ink} ${scrimLightAlpha}, transparent)`;
const dimDark = `color-mix(in srgb, ${scrimBlack} ${scrimDarkAlpha}, transparent)`;

export const scrim = style({
  position: 'fixed',
  insetInline: 0,
  top: `calc(var(--app-top, 0px) + ${statusInset})`,
  height: `calc(var(--app-h, 100%) - ${statusInset})`,
  background: dimLight,
  '@media': { [dark]: { background: dimDark } },
});

const strip = {
  content: '""',
  position: 'fixed',
  top: 'var(--app-top, 0px)',
  left: 0,
  right: 0,
  height: statusInset,
  pointerEvents: 'none',
} as const;

globalStyle(`body:has(${scrim})::before`, {
  ...strip,
  backgroundImage: `linear-gradient(${dimLight}, ${dimLight})`,
  '@media': { [dark]: { backgroundImage: `linear-gradient(${dimDark}, ${dimDark})` } },
});

for (const line of Object.keys(lines) as (keyof typeof lines)[]) {
  globalStyle(`body:has(${band}${onLine(line)})::before`, { ...strip, backgroundColor: lines[line].plate });
}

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

export const bandInnerWide = style({
  '@media': {
    [wide]: { maxWidth: vars.layout['admin-max'] },
  },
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

export const action = style({ flexShrink: 0, marginInlineStart: 'auto' });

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
  ':hover': { background: `color-mix(in srgb, ${bandOn} ${hoverTint}, transparent)` },
  ':active': { transform: `translateY(${pressShift})` },
  ':focus-visible': { outline: `${focusRing} solid ${bandOn}`, outlineOffset: focusOffset },
});

export const column = style({
  ...columnBox,
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-6'],
  paddingBlock: vars.space['space-6'],
});

export const columnWide = style({
  '@media': {
    [wide]: { maxWidth: vars.layout['admin-max'] },
  },
});
