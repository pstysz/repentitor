import { style } from '@vanilla-extract/css';
import { controlBorder, focusOffset, focusRing, hairline, listRowMin } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

export const subhead = style({
  margin: 0,
  marginBottom: vars.space['space-3'],
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const latest = style({
  display: 'grid',
  gap: vars.space['space-4'],
  padding: vars.space['space-4'],
  border: `${hairline} solid ${vars.color.rule}`,
  borderRadius: vars.radius.md,
  background: vars.color.surface,
  selectors: { '&:has(> a:hover)': { background: vars.color['surface-2'] } },
});

export const card = style({
  display: 'grid',
  gap: vars.space['space-4'],
  color: vars.color.ink,
  textDecoration: 'none',
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
});

export const practise = style({ justifySelf: 'start' });

export const stats = style({
  display: 'flex',
  flexWrap: 'wrap',
  columnGap: vars.space['space-2'],
  margin: 0,
  color: vars.color['ink-3'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const stat = style({ whiteSpace: 'nowrap' });

export const head = style({
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0, 1fr) auto',
  alignItems: 'center',
  columnGap: vars.space['space-3'],
});

export const title = style({
  display: 'block',
  fontFamily: vars.type.verdict.fontFamily,
  fontSize: vars.type.verdict.fontSize,
  fontWeight: vars.type.verdict.fontWeight,
  lineHeight: '1.15',
});

export const meta = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: vars.space['space-2'],
  color: vars.color['ink-3'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const chevron = style({ display: 'flex', color: vars.color['ink-3'] });

export const counts = style({
  display: 'flex',
  flexWrap: 'wrap',
  gap: `${vars.space['space-2']} ${vars.space['space-5']}`,
  margin: 0,
  padding: 0,
  listStyle: 'none',
  color: vars.color['ink-2'],
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const number = style({ color: vars.color.ink, fontWeight: 800 });

export const quick = style({ display: 'grid', gap: vars.space['space-4'] });

export const lengths = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  border: `${controlBorder} solid ${vars.color.ink}`,
  borderRadius: vars.radius.sm,
  overflow: 'hidden',
});

export const length = style({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: listRowMin,
  paddingInline: vars.space['space-2'],
  color: vars.color.ink,
  textAlign: 'center',
  cursor: 'pointer',
  selectors: {
    '& + &': { borderInlineStart: `${controlBorder} solid ${vars.color.ink}` },
    '&:hover:not(:has(:checked))': { background: vars.color['surface-2'] },
    '&:has(:checked)': { background: vars.color.current, color: vars.color['on-current'] },
    '&:has(:focus-visible)': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: `-${focusRing}` },
  },
});

export const lengthInput = style({
  position: 'absolute',
  inset: 0,
  margin: 0,
  opacity: 0,
  cursor: 'pointer',
});

export const minutes = style({
  fontFamily: vars.type.button.fontFamily,
  fontSize: vars.type.button.fontSize,
  fontWeight: vars.type.button.fontWeight,
  lineHeight: vars.type.button.lineHeight,
  letterSpacing: vars.type.button.letterSpacing,
});

export const cards = style({
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
});
