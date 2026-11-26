import { createVar, globalStyle, keyframes, style } from '@vanilla-extract/css';
import { bandOn } from '../frame/frame.css.ts';
import { primary, secondary } from '../theme/button.css.ts';
import { focusRing, hoverTint, ruleMeasure } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';
import { input } from '../views/form.css.ts';

const wide = '(min-width: 1024px)';
const gapWidth = '3em';
const gapUnderline = '4px';
const verdictBorder = '3px';
const promptLines = 4;
const promptLinesWide = 3;
const bleed = '100vmax';

const lineColor = createVar();
const buttonFill = createVar();
const buttonHover = createVar();
const toneColor = createVar();

const lines = {
  vars: {
    [lineColor]: vars.color['line-items'],
    [buttonFill]: vars.color['line-items-primary'],
    [buttonHover]: vars.color['line-items-primary-hover'],
  },
  selectors: {
    '&[data-line="grammar"]': {
      vars: {
        [lineColor]: vars.color['line-grammar'],
        [buttonFill]: vars.color['line-grammar-primary'],
        [buttonHover]: vars.color['line-grammar-primary-hover'],
      },
    },
  },
} as const;

export const hidden = style({
  position: 'absolute',
  width: '1px',
  height: '1px',
  margin: '-1px',
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
});

export const end = style([
  secondary,
  {
    borderColor: bandOn,
    color: bandOn,
    ':focus-visible': { outline: `${focusRing} solid ${bandOn}` },
    selectors: { '&:hover:not(:disabled)': { background: `color-mix(in srgb, ${bandOn} ${hoverTint}, transparent)` } },
  },
]);

export const stage = style({ ...lines, display: 'grid', gap: vars.space['space-4'] });

export const cue = style({
  margin: 0,
  maxWidth: ruleMeasure,
  color: vars.color['ink-2'],
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

export const promptBlock = style({
  display: 'grid',
  alignContent: 'start',
  gap: vars.space['space-2'],
  height: `calc(${promptLines} * ${vars.type.prompt.lineHeight} * ${vars.type.prompt.fontSize})`,
  overflowY: 'auto',
  '@media': {
    [wide]: { height: `calc(${promptLinesWide} * ${vars.type['prompt-wide'].lineHeight} * ${vars.type['prompt-wide'].fontSize})` },
  },
});

export const prompt = style({
  margin: 0,
  overflowWrap: 'anywhere',
  fontFamily: vars.type.prompt.fontFamily,
  fontSize: vars.type.prompt.fontSize,
  fontWeight: vars.type.prompt.fontWeight,
  lineHeight: vars.type.prompt.lineHeight,
  letterSpacing: vars.type.prompt.letterSpacing,
  '@media': {
    [wide]: { fontSize: vars.type['prompt-wide'].fontSize },
  },
});

export const gap = style({
  display: 'inline-block',
  minWidth: gapWidth,
  borderBottom: `${gapUnderline} solid ${lineColor}`,
});

export const fieldBox = style({
  position: 'relative',
  vars: { [toneColor]: vars.color['rule-strong'] },
  selectors: {
    '&[data-tone="ok"]': { vars: { [toneColor]: vars.color.ok } },
    '&[data-tone="warn"]': { vars: { [toneColor]: vars.color.warn } },
    '&[data-tone="bad"]': { vars: { [toneColor]: vars.color.bad } },
  },
});

export const field = style([
  input,
  {
    caretColor: lineColor,
    selectors: {
      '[data-tone] > &': { borderBottom: `${verdictBorder} solid ${toneColor}`, paddingInlineEnd: vars.space['space-10'] },
    },
  },
]);

export const fieldMark = style({
  position: 'absolute',
  insetInlineEnd: vars.space['space-4'],
  top: '50%',
  display: 'flex',
  color: toneColor,
  transform: 'translateY(-50%)',
  pointerEvents: 'none',
});

globalStyle(`${fieldMark} path`, { stroke: vars.color.surface });

export const actions = style({
  ...lines,
  position: 'sticky',
  bottom: 0,
  display: 'flex',
  gap: vars.space['space-3'],
  paddingBlock: vars.space['space-4'],
  background: vars.color.bg,
  '::before': {
    content: '""',
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: '100%',
    height: vars.space['space-6'],
    background: `linear-gradient(to top, ${vars.color.bg}, transparent)`,
    pointerEvents: 'none',
  },
});

export const action = style([
  primary,
  {
    flex: 1,
    background: buttonFill,
    selectors: { '&:hover:not(:disabled)': { background: buttonHover } },
  },
]);

const wipe = keyframes({ from: { clipPath: `inset(0 calc(100% + ${bleed}) 0 -${bleed})` }, to: { clipPath: `inset(0 -${bleed})` } });

const plateColor = createVar();
const onPlate = createVar();

export const verdict = style({
  display: 'grid',
  gap: vars.space['space-3'],
  vars: { [plateColor]: vars.color['ok-plate'], [onPlate]: vars.color['on-ok'] },
  selectors: {
    '&[data-tone="warn"]': { vars: { [plateColor]: vars.color['warn-plate'], [onPlate]: vars.color['on-warn'] } },
    '&[data-tone="bad"]': { vars: { [plateColor]: vars.color['bad-plate'], [onPlate]: vars.color['on-bad'] } },
  },
});

export const plate = style({
  display: 'flex',
  alignItems: 'center',
  gap: vars.space['space-3'],
  minHeight: vars.layout['control-h'],
  margin: 0,
  background: plateColor,
  boxShadow: `0 0 0 ${bleed} ${plateColor}`,
  clipPath: `inset(0 -${bleed})`,
  color: onPlate,
  fontFamily: vars.type.verdict.fontFamily,
  fontSize: vars.type.verdict.fontSize,
  fontWeight: vars.type.verdict.fontWeight,
  lineHeight: vars.type.verdict.lineHeight,
  letterSpacing: vars.type.verdict.letterSpacing,
  animation: `${wipe} 0.2s ease-out`,
  '@media': { '(prefers-reduced-motion: reduce)': { animation: 'none' } },
});

export const plateMark = style({ display: 'flex', flexShrink: 0 });

globalStyle(`${plateMark} path`, { stroke: plateColor });

export const reveal = style({
  margin: 0,
  fontFamily: vars.type.verdict.fontFamily,
  fontSize: vars.type.verdict.fontSize,
  fontWeight: vars.type.verdict.fontWeight,
  lineHeight: vars.type.verdict.lineHeight,
});

export const explain = style({
  margin: 0,
  maxWidth: ruleMeasure,
  color: vars.color['ink-2'],
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});
