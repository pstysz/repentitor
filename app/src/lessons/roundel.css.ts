import { style } from '@vanilla-extract/css';
import { bandOn, bandPlate } from '../frame/frame.css.ts';
import { bandRoundelRing, roundelOffset, roundelRing, roundelSize, roundelWeight } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

export const roundel = style({
  display: 'inline-grid',
  placeItems: 'center',
  flexShrink: 0,
  width: roundelSize,
  height: roundelSize,
  borderRadius: vars.radius.pill,
  background: vars.color.bg,
  color: vars.color.ink,
  outline: `${roundelRing} solid ${vars.color.ink}`,
  outlineOffset: roundelOffset,
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: roundelWeight,
  lineHeight: vars.type.small.lineHeight,
});

export const band = style([
  roundel,
  {
    background: bandOn,
    color: bandPlate,
    outline: `${bandRoundelRing} solid ${bandOn}`,
  },
]);
