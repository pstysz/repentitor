import { globalStyle, style } from '@vanilla-extract/css';
import { chartBaseline, hairline } from '../../theme/constants.ts';
import { vars } from '../../theme/theme.css.ts';

const small = {
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
} as const;

export const frame = style({ position: 'relative', margin: 0, minWidth: 0 });

globalStyle(`${frame} [data-tip-date]`, { cursor: 'pointer' });

export const svg = style({ display: 'block', overflow: 'visible' });

export const label = style({ ...small, fill: vars.color['ink-2'] });

export const labelStrong = style({ ...small, fill: vars.color.ink, fontWeight: 800 });

export const value = style({ ...small, fill: vars.color.ink });

export const baseline = style({ stroke: vars.color.ink, strokeWidth: chartBaseline });

export const grid = style({ stroke: vars.color.rule, strokeWidth: hairline });

export const fill1 = style({ fill: vars.color['chart-1'] });
export const fill2 = style({ fill: vars.color['chart-2'] });
export const fill3 = style({ fill: vars.color['chart-3'] });

export const empty = style({ fill: 'transparent', stroke: vars.color.rule, strokeWidth: hairline });

export const ring = style({ stroke: vars.color['chart-1-ring'], strokeWidth: hairline });

export const today = style({ stroke: vars.color.ink, strokeWidth: chartBaseline });

export const partial = style({ stroke: vars.color['chart-3'], strokeWidth: chartBaseline });

export const hatch = style({ stroke: vars.color['chart-3'], strokeWidth: chartBaseline });

export const hit = style({ fill: 'transparent' });

export const itemsLine = style({ fill: 'none', stroke: vars.color['line-items'], strokeWidth: 1.5 });
export const grammarLine = style({ fill: 'none', stroke: vars.color['line-grammar'], strokeWidth: 1.5, strokeDasharray: '5 3' });
export const itemsMarker = style({ fill: vars.color['line-items'] });
export const grammarMarker = style({ fill: vars.color['line-grammar'] });
export const itemsName = style({ ...small, fill: vars.color['line-items'], fontWeight: 800 });
export const grammarName = style({ ...small, fill: vars.color['line-grammar'], fontWeight: 800 });

export const key = style({
  display: 'flex',
  flexWrap: 'wrap',
  gap: vars.space['space-2'],
  columnGap: vars.space['space-4'],
  margin: 0,
  marginTop: vars.space['space-3'],
  padding: 0,
  listStyle: 'none',
  ...small,
  color: vars.color['ink-2'],
});

export const keyItem = style({ display: 'flex', alignItems: 'center', gap: vars.space['space-2'] });

const swatchBase = { display: 'inline-block', width: '12px', height: '12px', borderRadius: '2px' } as const;
export const swatch = [
  style({ ...swatchBase, background: vars.color['chart-1'] }),
  style({ ...swatchBase, background: vars.color['chart-2'] }),
  style({ ...swatchBase, background: vars.color['chart-3'] }),
] as const;

export const tip = style({
  position: 'absolute',
  transform: 'translate(-50%, calc(-100% - 6px))',
  display: 'grid',
  padding: `${vars.space['space-1']} ${vars.space['space-3']}`,
  background: vars.color.raised,
  border: `${hairline} solid ${vars.color.rule}`,
  borderRadius: vars.radius.md,
  color: vars.color.ink,
  width: 'max-content',
  maxWidth: '100%',
  whiteSpace: 'normal',
  pointerEvents: 'none',
  ...small,
});

export const tipDate = style({ color: vars.color['ink-2'] });

export const tipValue = style({ fontWeight: 800 });
