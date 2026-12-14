import type { Outcome } from '@repentitor/core/srs/outcome';
import { style, styleVariants } from '@vanilla-extract/css';
import { hairline } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const wide = '(min-width: 1024px)';
const barHeight = '14px';
const barCorner = '4px';
const segmentGap = '2px';
const figuresWidth = '8rem';

const labelType = {
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
} as const;

const smallType = {
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
} as const;

const bar = { height: barHeight, borderRadius: barCorner, background: vars.color['chart-1'] } as const;

export const section = style({ marginTop: vars.space['space-7'] });

export const charts = style({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  rowGap: vars.space['space-7'],
  marginTop: vars.space['space-7'],
  '@media': { [wide]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: vars.space['space-7'] } },
});

export const list = style({
  margin: 0,
  padding: 0,
  listStyle: 'none',
  borderTop: `${hairline} solid ${vars.color.rule}`,
});

export const row = style({
  display: 'grid',
  gridTemplateColumns: `minmax(0, 1fr) minmax(0, 1fr) ${figuresWidth}`,
  alignItems: 'center',
  columnGap: vars.space['space-3'],
  minHeight: vars.layout.tap,
  boxSizing: 'border-box',
  paddingBlock: vars.space['space-2'],
  borderBottom: `${hairline} solid ${vars.color.rule}`,
});

export const label = style({ ...labelType, color: vars.color.ink, overflowWrap: 'anywhere' });

export const track = style({ ...bar, overflow: 'hidden' });

export const fill = style({ height: '100%', borderRadius: barCorner, background: vars.color['chart-3'] });

export const figures = style({ display: 'flex', alignItems: 'baseline', justifyContent: 'flex-end', columnGap: vars.space['space-2'] });

export const value = style({ ...smallType, fontWeight: 800, textAlign: 'right', color: vars.color.ink });

export const percent = style({ ...smallType, color: vars.color['ink-3'] });

const FILL = {
  correct: 'ok-plate',
  alt: 'ok',
  typo: 'warn-plate',
  initials: 'warn-plate',
  hint: 'line-items-mid',
  wrong: 'bad-plate',
  skip: 'rule-strong',
} as const satisfies Record<Outcome, keyof typeof vars.color>;

export const fills = styleVariants(FILL, (token) => ({ background: vars.color[token] }));

export const swatch = style({ display: 'inline-block', width: '12px', height: '12px', borderRadius: '2px' });

export const type = style({
  display: 'grid',
  rowGap: vars.space['space-1'],
  minHeight: vars.layout.tap,
  boxSizing: 'border-box',
  paddingBlock: vars.space['space-3'],
  borderBottom: `${hairline} solid ${vars.color.rule}`,
});

export const stack = style({ ...bar, display: 'flex', columnGap: segmentGap, overflow: 'hidden' });

export const segment = style({ flexBasis: 0, minWidth: 0 });

export const counts = style({
  display: 'flex',
  flexWrap: 'wrap',
  columnGap: vars.space['space-3'],
  ...smallType,
  color: vars.color['ink-3'],
});
