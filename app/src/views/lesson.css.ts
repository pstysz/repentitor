import { createVar, keyframes, style } from '@vanilla-extract/css';
import { primary, secondary } from '../theme/button.css.ts';
import {
  countHeight,
  countMinWidth,
  countPadding,
  countWeight,
  focusOffset,
  focusRing,
  hairline,
  inViewTabHeight,
  inViewTabUnderline,
} from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

export const head = style({ display: 'flex', flexDirection: 'column', gap: vars.space['space-1'] });

export const topic = style({
  margin: 0,
  color: vars.color['ink-2'],
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

export const meta = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: vars.space['space-2'],
  margin: 0,
  color: vars.color['ink-3'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

const fade = vars.space['space-9'];
const fadeStart = createVar({ syntax: '<length>', inherits: false, initialValue: '0px' });
const fadeEnd = createVar({ syntax: '<length>', inherits: false, initialValue: '0px' });

const edges = keyframes({
  from: { vars: { [fadeStart]: '0px', [fadeEnd]: fade } },
  '10%': { vars: { [fadeStart]: fade } },
  '90%': { vars: { [fadeEnd]: fade } },
  to: { vars: { [fadeStart]: fade, [fadeEnd]: '0px' } },
});

export const tabs = style({
  display: 'flex',
  gap: vars.space['space-1'],
  overflowX: 'auto',
  scrollbarWidth: 'none',
  borderBottom: `${hairline} solid ${vars.color.rule}`,
  '::-webkit-scrollbar': { display: 'none' },
  '@supports': {
    '(animation-timeline: scroll())': {
      maskImage: `linear-gradient(to right, transparent, ${vars.color.ink} ${fadeStart}, ${vars.color.ink} calc(100% - ${fadeEnd}), transparent)`,
      animationName: edges,
      animationTimingFunction: 'linear',
      animationFillMode: 'both',
      animationTimeline: 'scroll(self inline)',
    },
  },
});

export const tab = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: vars.space['space-2'],
  flexShrink: 0,
  minHeight: inViewTabHeight,
  margin: 0,
  marginBottom: `calc(-1 * ${hairline})`,
  paddingBlock: 0,
  paddingInline: vars.space['space-3'],
  background: 'transparent',
  border: 0,
  borderBottom: `${inViewTabUnderline} solid transparent`,
  color: vars.color['ink-2'],
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: `calc(-1 * ${focusOffset})` },
  selectors: { '&[aria-selected="true"]': { color: vars.color.ink, borderBottomColor: vars.color.ink } },
});

export const count = style({
  display: 'inline-grid',
  placeItems: 'center',
  boxSizing: 'border-box',
  minWidth: countMinWidth,
  height: countHeight,
  paddingInline: countPadding,
  borderRadius: vars.radius.pill,
  background: vars.color['surface-2'],
  color: vars.color['ink-2'],
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: countWeight,
  lineHeight: vars.type.small.lineHeight,
  selectors: { [`${tab}[aria-selected="true"] &`]: { background: vars.color.badge, color: vars.color['on-badge'] } },
});

export const panel = style({ paddingTop: vars.space['space-5'] });

export const practiseAll = style([primary, { width: '100%' }]);

export const panelAction = style([secondary, { display: 'flex', width: 'fit-content', marginBottom: vars.space['space-4'] }]);
