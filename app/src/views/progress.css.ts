import { style } from '@vanilla-extract/css';
import { chartBaseline, hairline, listRowMin } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const wide = '(min-width: 1024px)';
const kpiValueSize = '1.75rem';
const strongWeight = 800;

const labelType = {
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
} as const;

const bodyType = {
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
} as const;

export const kpis = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  columnGap: vars.space['space-4'],
  margin: 0,
  marginTop: vars.space['space-5'],
  borderTop: `${chartBaseline} solid ${vars.color.ink}`,
  '@media': { [wide]: { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' } },
});

export const kpi = style({
  display: 'grid',
  alignContent: 'start',
  paddingBlock: vars.space['space-3'],
  borderBottom: `${hairline} solid ${vars.color.rule}`,
});

export const kpiLabel = style({ ...labelType, color: vars.color['ink-2'] });

export const kpiValue = style({
  margin: 0,
  fontFamily: vars.type.body.fontFamily,
  fontSize: kpiValueSize,
  fontWeight: strongWeight,
  lineHeight: 1.2,
});

export const kpiUnit = style({ ...labelType, margin: 0, color: vars.color['ink-2'] });

const linkPad = `calc((${vars.layout.tap} - ${vars.type.label.lineHeight} * 1em) / 2)`;

export const link = style({
  display: 'inline-block',
  paddingBlock: linkPad,
  marginBlock: `calc(-1 * ${linkPad})`,
  color: vars.color.ink,
});

export const subhead = style({
  margin: 0,
  marginBottom: vars.space['space-3'],
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const caption = style({ ...bodyType, margin: 0, marginTop: vars.space['space-3'], color: vars.color['ink-3'] });

export const meta = style({ ...bodyType, margin: 0, color: vars.color['ink-3'] });

export const tags = style({
  margin: 0,
  marginTop: vars.space['space-5'],
  color: vars.color['ink-2'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: '1rem',
  fontWeight: strongWeight,
});

export const list = style({
  margin: 0,
  marginTop: vars.space['space-3'],
  padding: 0,
  listStyle: 'none',
  borderTop: `${hairline} solid ${vars.color.rule}`,
});

export const row = style({
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0, 1fr) auto',
  alignItems: 'center',
  columnGap: vars.space['space-3'],
  minHeight: listRowMin,
  paddingBlock: vars.space['space-3'],
  borderBottom: `${hairline} solid ${vars.color.rule}`,
});

export const tagRow = style([row, { gridTemplateColumns: 'minmax(0, 1fr) auto' }]);

export const rowTitle = style({
  display: 'block',
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
  color: vars.color.ink,
});
