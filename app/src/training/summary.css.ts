import { style } from '@vanilla-extract/css';
import { secondary } from '../theme/button.css.ts';
import { controlBorder, hairline, listRowMin } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';
import { actions, lined } from './session.css.ts';

const swatchSize = '12px';

export const head = style({
  margin: 0,
  fontFamily: vars.type.heading.fontFamily,
  fontSize: vars.type.heading.fontSize,
  fontWeight: vars.type.heading.fontWeight,
  lineHeight: vars.type.heading.lineHeight,
  letterSpacing: vars.type.heading.letterSpacing,
});

export const tally = style({
  margin: 0,
  padding: 0,
  listStyle: 'none',
  borderTop: `${controlBorder} solid ${vars.color.ink}`,
});

export const row = style({
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0, 1fr) auto',
  alignItems: 'center',
  columnGap: vars.space['space-3'],
  minHeight: vars.layout['control-h'],
  borderBottom: `${hairline} solid ${vars.color.rule}`,
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
});

export const swatch = style({
  width: swatchSize,
  height: swatchSize,
  background: vars.color.ok,
  selectors: { '&[data-tone="bad"]': { background: vars.color.bad } },
});

export const count = style({
  fontVariantNumeric: 'tabular-nums',
  color: vars.color.ok,
  selectors: { '&[data-tone="bad"]': { color: vars.color.bad } },
});

export const card = style([
  lined,
  {
    display: 'grid',
    alignContent: 'center',
    gap: vars.space['space-1'],
    minHeight: listRowMin,
    paddingBlock: vars.space['space-3'],
    borderBottom: `${hairline} solid ${vars.color.rule}`,
  },
]);

export const cardPrompt = style({
  margin: 0,
  overflowWrap: 'anywhere',
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

export const cardMeta = style({
  margin: 0,
  color: vars.color['ink-3'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const buttons = style([actions, { flexDirection: 'column', alignItems: 'stretch' }]);

export const done = style([secondary, { minHeight: vars.layout['control-h'] }]);
