import { style } from '@vanilla-extract/css';
import {
  controlBorder,
  focusOffset,
  focusRing,
  hairline,
  listRowMin,
  rowRoundelNudge,
  searchMarkSize,
  switchSegmentMin,
} from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';
import { input } from './form.css.ts';

const switchFocusOffset = '-6px';
const switchSelectedWeight = 800;

export const viewSwitch = style({
  display: 'grid',
  gridAutoFlow: 'column',
  gridAutoColumns: 'minmax(0, 1fr)',
  marginBottom: vars.space['space-5'],
  border: `${controlBorder} solid ${vars.color.ink}`,
  borderRadius: vars.radius.sm,
  overflow: 'hidden',
});

export const viewSwitchOption = style({
  display: 'grid',
  placeItems: 'center',
  boxSizing: 'border-box',
  minHeight: switchSegmentMin,
  paddingInline: vars.space['space-2'],
  color: vars.color.ink,
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
  textAlign: 'center',
  textDecoration: 'none',
  selectors: {
    '& + &': { borderInlineStart: `${controlBorder} solid ${vars.color.ink}` },
    '&:hover': { background: vars.color['surface-2'] },
    '&[aria-current="page"]': { background: vars.color.current, color: vars.color['on-current'], fontWeight: switchSelectedWeight },
    '&:focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: switchFocusOffset },
    '&[aria-current="page"]:focus-visible': { outlineColor: vars.color['on-current'] },
  },
});

export const searchBox = style({ position: 'relative' });

export const searchMark = style({
  position: 'absolute',
  insetInlineStart: vars.space['space-4'],
  top: '50%',
  display: 'flex',
  color: vars.color['ink-3'],
  transform: 'translateY(-50%)',
  pointerEvents: 'none',
});

export const search = style([
  input,
  {
    appearance: 'none',
    paddingInlineStart: `calc(${vars.space['space-4']} + ${searchMarkSize} + ${vars.space['space-3']})`,
    '::placeholder': { color: vars.color['ink-3'], opacity: 1 },
  },
]);

export const list = style({
  margin: 0,
  marginTop: vars.space['space-5'],
  padding: 0,
  listStyle: 'none',
  borderTop: `${hairline} solid ${vars.color.rule}`,
});

export const row = style({
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0, 1fr) auto',
  alignItems: 'start',
  columnGap: vars.space['space-3'],
  boxSizing: 'border-box',
  minHeight: listRowMin,
  padding: `${vars.space['space-3']} ${vars.space['space-2']} ${vars.space['space-3']} ${vars.space['space-1']}`,
  borderBottom: `${hairline} solid ${vars.color.rule}`,
  color: vars.color.ink,
  textDecoration: 'none',
  ':hover': { background: vars.color['surface-2'] },
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
  selectors: { '&[aria-current="true"]': { background: vars.color.surface } },
});

export const mark = style({ display: 'flex', marginTop: rowRoundelNudge });

export const title = style({
  display: 'block',
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const sub = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: vars.space['space-2'],
  color: vars.color['ink-2'],
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const chevron = style({ display: 'flex', alignSelf: 'center', color: vars.color['ink-3'] });

export const empty = style({
  margin: 0,
  marginTop: vars.space['space-5'],
  color: vars.color['ink-2'],
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});
