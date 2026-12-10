import { createVar, globalStyle, keyframes, style } from '@vanilla-extract/css';
import { bandOn } from '../frame/frame.css.ts';
import { destructive, primary, secondary } from '../theme/button.css.ts';
import {
  controlBorder,
  floatingFar,
  floatingFarAlphaDark,
  floatingFarAlphaLight,
  floatingNear,
  floatingNearAlphaDark,
  floatingNearAlphaLight,
  focusOffset,
  focusRing,
  hairline,
  hoverTint,
  pressShift,
  ruleMeasure,
  scrimBlack,
} from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';
import { input } from '../views/form.css.ts';

const wide = '(min-width: 1024px)';
const gapWidth = '3em';
const gapUnderline = '4px';
const verdictBorder = '3px';
const promptLines = 4;
const promptLinesWide = 3;
const bleed = '100vmax';
const slotWidth = '1.1em';
const slotHeight = '1em';
const slotUnderline = '3px';
const dialogWidth = '440px';
const shadowFar = '16%';
const shadowNear = '10%';
const scrimLight = '55%';
const scrimDark = '62%';
const wipeTime = '420ms';
const areaHeight = '112px';
const areaMarkTop = '14px';
const menuWidth = '232px';

export const keyboardInsetVar = '--keyboard-inset';
const keyboardInset = `var(${keyboardInsetVar}, 0px)`;
const safeBottom = 'env(safe-area-inset-bottom, 0px)';

export const lineColor = createVar();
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
    '&[data-line="translations"]': {
      vars: {
        [lineColor]: vars.color['line-translations'],
        [buttonFill]: vars.color['line-translations-primary'],
        [buttonHover]: vars.color['line-translations-primary-hover'],
      },
    },
  },
} as const;

export const lined = style(lines);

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

export const stage = style({
  ...lines,
  display: 'grid',
  gap: vars.space['space-4'],
  scrollMarginBottom: `calc(${keyboardInset} + ${vars.layout['control-h']} + 2 * ${vars.space['space-4']} + ${vars.space['space-6']} + ${vars.space['space-1']})`,
});

export const cue = style({
  margin: 0,
  maxWidth: ruleMeasure,
  color: vars.color['ink-2'],
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

const promptFade = vars.space['space-7'];
const fadeStart = createVar({ syntax: '<length>', inherits: false, initialValue: '0px' });
const fadeEnd = createVar({ syntax: '<length>', inherits: false, initialValue: '0px' });

const promptEdges = keyframes({
  from: { vars: { [fadeStart]: '0px', [fadeEnd]: promptFade } },
  '10%': { vars: { [fadeStart]: promptFade } },
  '90%': { vars: { [fadeEnd]: promptFade } },
  to: { vars: { [fadeStart]: promptFade, [fadeEnd]: '0px' } },
});

export const promptFrame = style({
  selectors: { '&:has(> :focus-visible)': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset } },
});

export const promptBlock = style({
  display: 'grid',
  alignContent: 'start',
  gap: vars.space['space-2'],
  height: `calc(${promptLines} * ${vars.type.prompt.lineHeight} * ${vars.type.prompt.fontSize})`,
  overflowY: 'auto',
  ':focus-visible': { outline: 'none' },
  '@media': {
    [wide]: { height: `calc(${promptLinesWide} * ${vars.type['prompt-wide'].lineHeight} * ${vars.type['prompt-wide'].fontSize})` },
  },
  '@supports': {
    '(animation-timeline: scroll())': {
      maskImage: `linear-gradient(to bottom, transparent, ${vars.color.ink} ${fadeStart}, ${vars.color.ink} calc(100% - ${fadeEnd}), transparent)`,
      animationName: promptEdges,
      animationTimingFunction: 'linear',
      animationFillMode: 'both',
      animationTimeline: 'scroll(self block)',
    },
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

export const fieldWrap = style({ display: 'grid', gap: vars.space['space-2'] });

export const area = style({
  display: 'block',
  minHeight: areaHeight,
  paddingBlock: vars.space['space-3'],
  resize: 'none',
});

globalStyle(`${area} + ${fieldMark}`, { top: areaMarkTop, transform: 'none' });

export const page = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-6'],
  minHeight: `calc(100dvh - ${vars.layout['band-h']} - env(safe-area-inset-top, 0px) - ${vars.space['space-6']})`,
  marginBlockEnd: `calc(-1 * ${vars.space['space-6']})`,
  selectors: { '&[data-keyboard]': { paddingBlockEnd: keyboardInset } },
});

export const actions = style({
  ...lines,
  position: 'sticky',
  bottom: keyboardInset,
  display: 'flex',
  alignItems: 'center',
  gap: vars.space['space-3'],
  marginBlockStart: 'auto',
  paddingBlock: vars.space['space-4'],
  paddingBottom: `calc(${vars.space['space-4']} + ${safeBottom})`,
  background: vars.color.bg,
  borderImage: `linear-gradient(${vars.color.bg} 0 0) fill 0 / 0 / 0 ${bleed}`,
  '::before': {
    content: '""',
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: '100%',
    height: vars.space['space-6'],
    borderImage: `linear-gradient(to top, ${vars.color.bg}, transparent) fill 0 / 0 / 0 ${bleed}`,
    pointerEvents: 'none',
  },
  selectors: { '[data-keyboard] > &': { paddingBottom: vars.space['space-4'] } },
});

export const stackedActions = style([actions, { flexWrap: 'wrap' }]);

export const action = style([
  primary,
  {
    flex: 1,
    background: buttonFill,
    selectors: { '&:hover:not(:disabled)': { background: buttonHover } },
  },
]);

export const plain = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: vars.layout.tap,
  margin: 0,
  paddingInline: vars.space['space-4'],
  background: 'transparent',
  border: 'none',
  borderRadius: vars.radius.sm,
  color: vars.color['ink-2'],
  cursor: 'pointer',
  fontFamily: vars.type.button.fontFamily,
  fontSize: vars.type.button.fontSize,
  fontWeight: vars.type.button.fontWeight,
  lineHeight: vars.type.button.lineHeight,
  letterSpacing: vars.type.button.letterSpacing,
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
  selectors: {
    '&:hover:not(:disabled)': { background: vars.color['surface-2'] },
    '&:active:not(:disabled)': { transform: `translateY(${pressShift})` },
  },
});

export const more = style([plain, { gap: vars.space['space-2'], paddingInline: vars.space['space-3'] }]);

globalStyle(`${stackedActions} > :not(${more}, ${action})`, { flexBasis: '100%' });

export const moreLabel = style({
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  '@media': { [wide]: { position: 'static', width: 'auto', height: 'auto', overflow: 'visible', clip: 'auto' } },
});

const tint = (color: string, alpha: string): string => `color-mix(in srgb, ${color} ${alpha}, transparent)`;

export const menu = style({
  boxSizing: 'border-box',
  minWidth: menuWidth,
  paddingBlock: vars.space['space-1'],
  background: vars.color.raised,
  border: `${hairline} solid ${vars.color.rule}`,
  borderRadius: vars.radius.md,
  boxShadow: `${floatingFar} ${tint(vars.color.ink, floatingFarAlphaLight)}, ${floatingNear} ${tint(vars.color.ink, floatingNearAlphaLight)}`,
  color: vars.color.ink,
  outline: 'none',
  '@media': {
    '(prefers-color-scheme: dark)': {
      boxShadow: `${floatingFar} ${tint(scrimBlack, floatingFarAlphaDark)}, ${floatingNear} ${tint(scrimBlack, floatingNearAlphaDark)}`,
    },
  },
});

export const menuItem = style({
  display: 'flex',
  alignItems: 'center',
  gap: vars.space['space-3'],
  minHeight: vars.layout.tap,
  paddingInline: vars.space['space-4'],
  cursor: 'pointer',
  outline: 'none',
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
  selectors: {
    '&[data-highlighted]': { background: vars.color['surface-2'] },
    '&:focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: `-${focusRing}` },
  },
});

const shadowTint = createVar();
const scrimAlpha = createVar();

const floating = {
  vars: { [shadowTint]: vars.color.ink, [scrimAlpha]: scrimLight },
  '@media': {
    '(prefers-color-scheme: dark)': { vars: { [shadowTint]: 'black', [scrimAlpha]: scrimDark } },
  },
} as const;

export const scrim = style({
  ...floating,
  position: 'fixed',
  inset: 0,
  background: `color-mix(in srgb, ${shadowTint} ${scrimAlpha}, transparent)`,
});

export const dialogViewport = style({
  position: 'fixed',
  inset: 0,
  display: 'grid',
  placeItems: 'center',
  padding: vars.space['space-4'],
});

export const dialog = style([
  lined,
  {
    ...floating,
    boxSizing: 'border-box',
    display: 'grid',
    gap: vars.space['space-3'],
    width: '100%',
    maxWidth: dialogWidth,
    padding: vars.space['space-6'],
    background: vars.color.raised,
    borderRadius: vars.radius.md,
    boxShadow: `0 16px 40px color-mix(in srgb, ${shadowTint} ${shadowFar}, transparent), 0 2px 6px color-mix(in srgb, ${shadowTint} ${shadowNear}, transparent)`,
    color: vars.color.ink,
  },
]);

export const dialogTitle = style({
  margin: 0,
  fontFamily: vars.type.heading.fontFamily,
  fontSize: vars.type.heading.fontSize,
  fontWeight: vars.type.heading.fontWeight,
  lineHeight: vars.type.heading.lineHeight,
  letterSpacing: vars.type.heading.letterSpacing,
});

export const dialogPrimary = style([action, { width: '100%' }]);

export const dialogDestructive = style([destructive, { width: '100%' }]);

export const dialogNote = style({
  margin: 0,
  color: vars.color['ink-2'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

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
  animation: `${wipe} ${wipeTime} ease-out`,
  '@media': { '(prefers-reduced-motion: reduce)': { animation: 'none' } },
});

export const plateMark = style({ display: 'flex', flexShrink: 0 });

globalStyle(`${plateMark} path`, { stroke: plateColor });

const explainFirstLine = `${vars.type['body-large'].lineHeight} * ${vars.type['body-large'].fontSize}`;

export const reveal = style({
  margin: 0,
  scrollMarginBottom: `calc(2 * ${vars.layout['control-h']} + ${vars.space['space-3']} + 2 * ${vars.space['space-4']} + ${safeBottom} + ${vars.space['space-6']} + ${vars.space['space-3']} + ${explainFirstLine})`,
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

export const checkBox = style({
  display: 'grid',
  gap: vars.space['space-2'],
  paddingBlock: vars.space['space-3'],
  paddingInline: vars.space['space-4'],
  border: `${hairline} solid ${vars.color.rule}`,
  borderRadius: vars.radius.md,
});

const checkLabelType = {
  margin: 0,
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
} as const;

export const checkLabel = style({ ...checkLabelType, color: vars.color['ink-2'] });

export const checkFix = style({ ...checkLabelType, color: vars.color.ink });

export const checkRow = style({
  ...checkLabelType,
  display: 'flex',
  alignItems: 'center',
  gap: vars.space['space-2'],
  color: vars.color['ink-2'],
});

globalStyle(`${checkRow} svg`, { flexShrink: 0 });

export const secondRow = style([secondary, { flex: '0 0 auto' }]);

export const suggestion = style({
  display: 'grid',
  justifyItems: 'start',
  gap: vars.space['space-3'],
  paddingBlockEnd: vars.space['space-3'],
  borderBottom: `${hairline} solid ${vars.color.rule}`,
});

export const suggestionLine = style({
  display: 'flex',
  alignItems: 'center',
  gap: vars.space['space-3'],
  margin: 0,
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const suggestionMark = style({ display: 'flex', flexShrink: 0, color: vars.color['ink-2'] });

export const hintButton = style([
  secondary,
  { flex: '0 0 auto', columnGap: vars.space['space-2'], selectors: { '&[aria-busy="true"]:disabled': { opacity: 1 } } },
]);

export const hintRows = style({ display: 'grid', gap: vars.space['space-2'] });

export const hintRow = style({ display: 'flex', alignItems: 'baseline', gap: vars.space['space-3'], margin: 0 });

export const hintLabel = style({
  color: vars.color['ink-2'],
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
});

export const hintText = style({
  color: vars.color.ink,
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const slots = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'flex-end',
  gap: vars.space['space-1'],
  fontFamily: vars.type.verdict.fontFamily,
  fontSize: vars.type.verdict.fontSize,
  fontWeight: vars.type.verdict.fontWeight,
  lineHeight: vars.type.verdict.lineHeight,
});

export const slot = style({
  display: 'inline-block',
  width: slotWidth,
  height: slotHeight,
  lineHeight: slotHeight,
  textAlign: 'center',
  borderBottom: `${slotUnderline} solid transparent`,
  selectors: {
    '&[data-slot="blank"]': { borderBottomColor: vars.color['ink-2'] },
    '&[data-slot="space"]': { width: `calc(${slotWidth} - 2 * ${vars.space['space-1']})` },
  },
});

export const hintNote = style({
  margin: 0,
  color: vars.color['ink-3'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const options = style({
  ...lines,
  display: 'grid',
  gap: vars.space['space-3'],
  selectors: { '&[data-pair]': { gridTemplateColumns: '1fr 1fr' } },
});

export const optionMark = style({ display: 'flex', flexShrink: 0, color: toneColor });

globalStyle(`${optionMark} path`, { stroke: vars.color.surface });

export const option = style({
  boxSizing: 'border-box',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: vars.space['space-2'],
  minHeight: vars.layout['control-h'],
  margin: 0,
  paddingInline: vars.space['space-4'],
  background: vars.color.surface,
  border: `${controlBorder} solid ${vars.color['rule-strong']}`,
  borderRadius: vars.radius.sm,
  color: vars.color.ink,
  cursor: 'pointer',
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
  vars: { [toneColor]: vars.color.ok },
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
  selectors: {
    '&:hover:not([data-result])': { borderColor: vars.color['ink-2'] },
    '&[data-result]': { cursor: 'default' },
    '&[data-result="right"]': { borderColor: vars.color.ok, background: vars.color['ok-bg'] },
    '&[data-result="wrong"]': { borderColor: vars.color.bad, background: vars.color['bad-bg'], vars: { [toneColor]: vars.color.bad } },
    '&[data-result="rest"]': { color: vars.color['ink-3'] },
  },
});
