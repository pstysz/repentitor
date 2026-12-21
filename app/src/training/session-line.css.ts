import { createVar, style } from '@vanilla-extract/css';
import {
  currentRing,
  labelRow,
  lineFade,
  lineMark,
  lineMarkCompact,
  lineMarkTiny,
  lineTrack,
  lineTrackCompact,
  markRow,
  positionText,
  stationCompact,
  stationCurrent,
  stationDone,
  stationRow,
  stationTiny,
  stationUpcoming,
  upcomingRing,
} from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const accent = createVar();
const soft = createVar();
const mid = createVar();

export const line = style({
  vars: { [accent]: vars.color['line-items'], [soft]: vars.color['line-items-soft'], [mid]: vars.color['line-items-mid'] },
  position: 'relative',
  isolation: 'isolate',
  display: 'flex',
  margin: 0,
  padding: 0,
  listStyle: 'none',
  selectors: {
    '&[data-line="grammar"]': {
      vars: { [accent]: vars.color['line-grammar'], [soft]: vars.color['line-grammar-soft'], [mid]: vars.color['line-grammar-mid'] },
    },
    '&[data-line="translations"]': {
      vars: { [accent]: vars.color['line-translations'], [soft]: vars.color['line-translations-soft'], [mid]: vars.color['line-translations-mid'] },
    },
    '&[data-fade~="start"]::before, &[data-fade~="end"]::after': {
      content: '""',
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: lineFade,
      zIndex: 2,
      pointerEvents: 'none',
    },
    '&[data-fade~="start"]::before': { left: 0, background: `linear-gradient(to right, ${vars.color.bg}, transparent)` },
    '&[data-fade~="end"]::after': { right: 0, background: `linear-gradient(to left, ${vars.color.bg}, transparent)` },
  },
});

export const station = style({
  position: 'relative',
  flex: '1 1 0',
  minWidth: 0,
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gridTemplateRows: `${labelRow} ${stationRow} ${markRow}`,
  justifyItems: 'center',
  alignItems: 'center',
  selectors: {
    '&::before': {
      content: '""',
      position: 'absolute',
      left: 0,
      right: 0,
      top: `calc(${labelRow} + ${stationRow} / 2)`,
      height: lineTrack,
      transform: 'translateY(-50%)',
      background: soft,
    },
    '[data-compact] > &::before': { height: lineTrackCompact },
    '&[data-state="done"]::before': { background: vars.color.ink },
    '&[data-state="current"]::before': { background: `linear-gradient(to right, ${vars.color.ink} 50%, ${soft} 50%)` },
    '&[data-edge~="start"]::before': { clipPath: 'inset(0 0 0 50%)' },
    // rtl turns the start fallback of the label's safe centring into the right edge
    '&[data-edge="end"]': { direction: 'rtl' },
  },
});

export const dot = style({
  gridRow: 2,
  position: 'relative',
  zIndex: 1,
  boxSizing: 'border-box',
  borderRadius: vars.radius.pill,
  selectors: {
    '[data-state="done"] > &': { width: stationDone, height: stationDone, background: vars.color.ink },
    '[data-state="current"] > &': {
      width: stationCurrent,
      height: stationCurrent,
      background: vars.color.ink,
      border: `${currentRing} solid ${accent}`,
    },
    '[data-state="upcoming"] > &': {
      width: stationUpcoming,
      height: stationUpcoming,
      background: vars.color.bg,
      border: `${upcomingRing} solid ${mid}`,
    },
    '[data-compact] > li > &': { width: stationCompact, height: stationCompact },
    '[data-compact="tiny"] > li > &': { width: stationTiny, height: stationTiny },
  },
});

export const position = style({
  gridRow: 1,
  direction: 'ltr',
  whiteSpace: 'nowrap',
  color: vars.color.ink,
  fontFamily: vars.type.small.fontFamily,
  fontSize: positionText,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
  fontFeatureSettings: '"tnum"',
  selectors: { '[data-edge] > &': { justifySelf: 'safe center' } },
});

export const mark = style({
  gridRow: 3,
  width: lineMark,
  height: lineMark,
  selectors: {
    '[data-mark="pass"] > &': { background: vars.color.ok },
    '[data-mark="again"] > &': { background: vars.color.bad },
    '[data-compact] > li > &': { width: lineMarkCompact, height: lineMarkCompact },
    '[data-compact="tiny"] > li > &': { width: lineMarkTiny, height: lineMarkTiny },
  },
});
