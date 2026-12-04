import { style } from '@vanilla-extract/css';
import { destructive, secondary } from '../theme/button.css.ts';
import {
  capsUnderline,
  capsUnderlineOffset,
  capsWeight,
  focusOffset,
  focusRing,
  hairline,
  listRowMin,
  strikeWidth,
  taskTitleWeight,
} from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

export const list = style({ margin: 0, padding: 0, listStyle: 'none' });

export const item = style({ selectors: { '& + &': { borderTop: `${hairline} solid ${vars.color.rule}` } } });

export const open = style([item, { background: vars.color.surface, borderRadius: vars.radius.md }]);

export const row = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  justifyContent: 'center',
  gap: vars.space['space-1'],
  boxSizing: 'border-box',
  width: '100%',
  minHeight: listRowMin,
  margin: 0,
  padding: vars.space['space-3'],
  background: 'transparent',
  border: 0,
  borderRadius: vars.radius.md,
  color: vars.color.ink,
  cursor: 'pointer',
  textAlign: 'start',
  font: 'inherit',
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: `calc(-1 * ${focusOffset})` },
});

export const removed = style({ color: vars.color['ink-3'] });

export const title = style({
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: taskTitleWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

export const sub = style({
  color: vars.color['ink-2'],
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
  selectors: { [`${removed} &`]: { color: vars.color['ink-3'] } },
});

export const mark = style({ marginInlineStart: vars.space['space-2'], verticalAlign: 'middle' });

export const detail = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-2'],
  paddingInline: vars.space['space-3'],
  paddingBottom: vars.space['space-3'],
});

export const field = style({ display: 'flex', flexDirection: 'column', margin: 0 });

export const label = style({
  color: vars.color['ink-3'],
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
});

export const value = style({
  margin: 0,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const wrong = style({
  color: vars.color['ink-2'],
  textDecorationLine: 'line-through',
  textDecorationThickness: strikeWidth,
  textDecorationColor: vars.color.bad,
});

export const chips = style({ display: 'flex', flexWrap: 'wrap', gap: vars.space['space-2'] });

export const caps = style({
  fontWeight: capsWeight,
  textDecorationLine: 'underline',
  textDecorationThickness: capsUnderline,
  textUnderlineOffset: capsUnderlineOffset,
});

export const capsOk = style([caps, { textDecorationColor: vars.color.ok }]);

export const note = style({
  margin: 0,
  color: vars.color['ink-2'],
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const actions = style({ display: 'flex', flexWrap: 'wrap', gap: vars.space['space-3'] });

export const action = style({ gap: vars.space['space-2'] });

export const removeButton = style([destructive, { width: '100%' }]);

export const restoreButton = style([secondary, { width: '100%' }]);
