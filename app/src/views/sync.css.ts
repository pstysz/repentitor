import { globalStyle, style, styleVariants } from '@vanilla-extract/css';
import { chip } from '../lessons/chip.css.ts';
import { focusOffset, focusRing, googleGap, hairline, ruleMeasure } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';
import { status } from './form.css.ts';

const iconSize = '20px';
const notRunStroke = 2.2;

export const lead = style({
  margin: 0,
  marginTop: vars.space['space-7'],
  maxWidth: ruleMeasure,
  color: vars.color['ink-2'],
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

export const lines = style({ selectors: { '&:not(:empty)': { marginTop: vars.space['space-4'] } } });

export const empty = style({
  margin: 0,
  marginTop: vars.space['space-6'],
  color: vars.color['ink-2'],
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
});

const linkBase = style({ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' });

export const link = styleVariants({
  docs: [linkBase, { paddingTop: vars.space['space-6'] }],
  empty: [linkBase, { paddingTop: vars.space['space-4'] }],
});

export const linkButton = style({
  columnGap: googleGap,
  selectors: { '&[aria-busy="true"]:disabled': { opacity: 1 } },
});

export const linkMessage = style([status, { maxWidth: ruleMeasure, overflowWrap: 'anywhere' }]);

export const list = style({
  margin: 0,
  marginTop: vars.space['space-6'],
  padding: 0,
  listStyle: 'none',
  borderTop: `${hairline} solid ${vars.color.rule}`,
});

export const item = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: vars.space['space-1'],
  paddingBlock: vars.space['space-6'],
  borderBottom: `${hairline} solid ${vars.color.rule}`,
});

export const title = style({
  margin: 0,
  maxWidth: ruleMeasure,
  overflowWrap: 'anywhere',
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const titleLink = style({
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: vars.layout.tap,
  color: 'inherit',
  textDecoration: 'underline',
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
});

export const titleIcon = style({ display: 'inline-flex', verticalAlign: 'middle', marginInlineStart: vars.space['space-1'] });

globalStyle(`${titleIcon} svg`, { width: iconSize, height: iconSize });

const labelType = {
  margin: 0,
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
};

export const resultStatus = style({ selectors: { '&:empty': { marginTop: `calc(-1 * ${vars.space['space-1']})` } } });

export const result = style({ ...labelType, display: 'flex', alignItems: 'flex-start', gap: vars.space['space-2'], color: vars.color.ink });

const resultIconBase = style({
  display: 'inline-flex',
  alignItems: 'center',
  flexShrink: 0,
  height: `calc(${vars.type.label.fontSize} * ${vars.type.label.lineHeight})`,
});

globalStyle(`${resultIconBase} svg`, { width: iconSize, height: iconSize });

const notRunIcon = style({});

globalStyle(`${notRunIcon} svg`, { strokeWidth: notRunStroke });

export const resultIcon = styleVariants({
  ok: [resultIconBase, { color: vars.color.ok }],
  quiet: [resultIconBase, { color: vars.color['ink-2'] }],
  idle: [resultIconBase, notRunIcon, { color: vars.color['ink-2'] }],
  warn: [resultIconBase, { color: vars.color.warn }],
  bad: [resultIconBase, { color: vars.color.bad }],
});

export const meta = style({
  ...labelType,
  fontWeight: vars.type.body.fontWeight,
  display: 'flex',
  flexWrap: 'wrap',
  columnGap: vars.space['space-3'],
  color: vars.color['ink-3'],
});

export const counts = style({ ...labelType, fontWeight: vars.type.body.fontWeight, color: vars.color['ink-3'] });

const afterGap = (space: keyof typeof vars.space): string => `calc(${vars.space[space]} - ${vars.space['space-1']})`;

export const notice = style({ alignSelf: 'stretch', maxWidth: ruleMeasure, marginTop: afterGap('space-3') });

export const linkAgain = style({ columnGap: vars.space['space-2'], textDecoration: 'underline' });

export const actions = style({ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', marginTop: afterGap('space-3') });

export const refresh = style({
  columnGap: vars.space['space-2'],
  selectors: { '&[aria-busy="true"]:disabled': { opacity: 1 } },
});

export const sectionsLabel = style({ ...labelType, marginTop: afterGap('space-5'), color: vars.color['ink-2'] });

export const chips = style({ display: 'flex', flexWrap: 'wrap', gap: vars.space['space-2'], margin: 0, padding: 0, listStyle: 'none' });

export const chipLook = styleVariants({
  plain: [chip.plain],
  dashed: [chip.plain, { borderStyle: 'dashed' }],
  held: [chip.plain, { background: vars.color['warn-bg'], borderColor: vars.color.warn }],
  failed: [chip.plain, { background: vars.color['bad-bg'], borderColor: vars.color.bad }],
  missing: [chip.plain, { borderStyle: 'dashed', color: vars.color['ink-3'] }],
  elsewhere: [chip.plain, { borderColor: vars.color.rule, color: vars.color['ink-3'] }],
});

export const mark = styleVariants({
  plain: { display: 'inline-flex', marginInlineEnd: vars.space['space-1'] },
  ok: { display: 'inline-flex', marginInlineEnd: vars.space['space-1'], color: vars.color.ok },
  warn: { display: 'inline-flex', marginInlineEnd: vars.space['space-1'], color: vars.color.warn },
  bad: { display: 'inline-flex', marginInlineEnd: vars.space['space-1'], color: vars.color.bad },
});
