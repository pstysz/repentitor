import { style } from '@vanilla-extract/css';
import {
  controlBorder,
  googleGap,
  googleMarkSize,
  googleTileRadius,
  googleTileSize,
  googleTileWhite,
  hairline,
  signInTitleText,
} from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const stopSize = '10px';
const barHeight = '5px';
const columnMax = '480px';

export const page = style({
  display: 'grid',
  alignContent: 'center',
  justifyItems: 'center',
  minHeight: '100%',
  boxSizing: 'border-box',
  paddingTop: vars.space['space-9'],
  paddingBottom: `max(${vars.space['space-9']}, env(safe-area-inset-bottom, 0px))`,
  paddingLeft: 'env(safe-area-inset-left, 0px)',
  paddingRight: 'env(safe-area-inset-right, 0px)',
});

export const column = style({
  display: 'flex',
  flexDirection: 'column',
  width: `min(100% - 2 *${vars.space['space-4']}, ${columnMax})`,
});

export const line = style({ display: 'flex', alignItems: 'center' });

export const stop = style({
  boxSizing: 'border-box',
  width: stopSize,
  height: stopSize,
  border: `${controlBorder} solid ${vars.color['line-items']}`,
  borderRadius: vars.radius.pill,
});

export const bar = style({ width: vars.space['space-7'], height: barHeight, background: vars.color['line-items'] });

export const title = style({
  margin: 0,
  marginTop: vars.space['space-6'],
  fontFamily: vars.type.prompt.fontFamily,
  fontSize: signInTitleText,
  fontWeight: vars.type.prompt.fontWeight,
  lineHeight: vars.type.prompt.lineHeight,
  letterSpacing: vars.type.prompt.letterSpacing,
});

export const lead = style({
  margin: 0,
  marginTop: vars.space['space-2'],
  color: vars.color['ink-2'],
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

export const description = style({
  margin: 0,
  marginTop: vars.space['space-4'],
  color: vars.color.ink,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const action = style({
  width: '100%',
  marginTop: vars.space['space-8'],
  columnGap: googleGap,
  selectors: { '&[aria-busy="true"]:disabled': { opacity: 1 } },
});

export const slot = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  width: googleTileSize,
  height: googleTileSize,
});

export const tile = style([slot, { background: googleTileWhite, borderRadius: googleTileRadius }]);

export const mark = style({ width: googleMarkSize, height: googleMarkSize });

export const error = style({
  margin: 0,
  marginTop: vars.space['space-4'],
  color: vars.color.bad,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
});

export const help = style({
  margin: 0,
  marginTop: vars.space['space-4'],
  color: vars.color['ink-3'],
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const legal = style({
  marginTop: vars.space['space-7'],
  paddingTop: vars.space['space-7'],
  borderTop: `${hairline} solid ${vars.color.rule}`,
});
