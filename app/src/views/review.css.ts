import { style } from '@vanilla-extract/css';
import { chartBaseline, chartGap } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

export const section = style({ paddingTop: vars.space['space-6'] });

export const heading = style({
  margin: 0,
  fontFamily: vars.type.heading.fontFamily,
  fontSize: vars.type.heading.fontSize,
  fontWeight: vars.type.heading.fontWeight,
  lineHeight: vars.type.heading.lineHeight,
  letterSpacing: vars.type.heading.letterSpacing,
});

export const lead = style({
  margin: 0,
  marginTop: vars.space['space-3'],
  maxWidth: '60ch',
  color: vars.color['ink-2'],
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

export const actions = style({ display: 'grid', gap: vars.space['space-3'], marginTop: vars.space['space-5'] });

export const intervals = style({ paddingTop: vars.space['space-7'] });

export const subhead = style({
  margin: 0,
  marginBottom: vars.space['space-3'],
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const figure = style({ margin: 0 });

const columns = {
  display: 'grid',
  gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
  columnGap: chartGap,
  margin: 0,
  padding: 0,
} as const;

const small = {
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
} as const;

export const bars = style({
  ...columns,
  alignItems: 'end',
  listStyle: 'none',
  borderBottom: `${chartBaseline} solid ${vars.color.ink}`,
});

export const column = style({ display: 'flex', flexDirection: 'column', alignItems: 'stretch' });

export const value = style({ ...small, textAlign: 'center' });

export const bar = style({
  display: 'block',
  background: vars.color['chart-3'],
  borderStartStartRadius: vars.radius.sm,
  borderStartEndRadius: vars.radius.sm,
});

export const labels = style({
  ...columns,
  ...small,
  marginTop: vars.space['space-1'],
  color: vars.color['ink-2'],
  textAlign: 'center',
});

export const masteredRow = style({ ...columns, marginTop: vars.space['space-1'] });

export const masteredSpan = style({
  ...small,
  gridColumn: '4 / 8',
  paddingTop: vars.space['space-1'],
  borderTop: `${chartBaseline} solid ${vars.color['rule-strong']}`,
  color: vars.color['ink-2'],
  textAlign: 'center',
});

export const caption = style({
  marginTop: vars.space['space-3'],
  color: vars.color['ink-2'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});
