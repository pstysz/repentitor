import { globalStyle, style } from '@vanilla-extract/css';
import { hairline, ruleMeasure, taskTitleWeight } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

export const cards = style({ display: 'flex', flexDirection: 'column', gap: vars.space['space-3'] });

export const card = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-4'],
  padding: vars.space['space-4'],
  background: vars.color.surface,
  border: `${hairline} solid ${vars.color.rule}`,
  borderRadius: vars.radius.md,
});

export const title = style({
  margin: 0,
  textWrap: 'balance',
  fontFamily: vars.type.verdict.fontFamily,
  fontSize: vars.type.verdict.fontSize,
  fontWeight: vars.type.verdict.fontWeight,
  lineHeight: vars.type.verdict.lineHeight,
  letterSpacing: vars.type.verdict.letterSpacing,
});

export const rule = style({
  margin: 0,
  maxWidth: ruleMeasure,
  color: vars.color['ink-2'],
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

export const examples = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-3'],
  margin: 0,
  padding: 0,
  listStyle: 'none',
});

const example = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: vars.space['space-2'],
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: taskTitleWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

export const ok = style([example, { color: vars.color.ink }]);

export const bad = style([example, { color: vars.color['ink-2'] }]);

const mark = style({ display: 'flex', flexShrink: 0 });

export const okMark = style([mark, { color: vars.color.ok }]);

export const badMark = style([mark, { color: vars.color.bad }]);

globalStyle(`${mark} path`, { stroke: vars.color.surface });

export const source = style({ alignSelf: 'flex-start' });
