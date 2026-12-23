import { style, styleVariants } from '@vanilla-extract/css';
import { chip } from '../lessons/chip.css.ts';
import { controlBorder, disabledOpacity, focusOffset, focusRing, googleGap, hairline, listRowMin, switchSegmentMin } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

const wide = '(min-width: 1024px)';

const columns = '168px minmax(0, 1.2fr) 148px minmax(0, 2fr) 168px';

const small = {
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
} as const;

export const panel = style({ paddingTop: vars.space['space-5'] });

export const head = style({
  display: 'none',
  color: vars.color['ink-2'],
  ...small,
  '@media': {
    [wide]: {
      display: 'grid',
      gridTemplateColumns: columns,
      columnGap: vars.space['space-3'],
      padding: `${vars.space['space-2']} ${vars.space['space-2']} ${vars.space['space-2']} ${vars.space['space-1']}`,
      borderBottom: `${controlBorder} solid ${vars.color.ink}`,
    },
  },
});

export const list = style({
  margin: 0,
  padding: 0,
  listStyle: 'none',
  borderTop: `${hairline} solid ${vars.color.rule}`,
  '@media': {
    [wide]: { borderTop: 'none' },
  },
});

export const row = style({
  display: 'grid',
  rowGap: vars.space['space-1'],
  boxSizing: 'border-box',
  minHeight: listRowMin,
  padding: `${vars.space['space-3']} ${vars.space['space-2']} ${vars.space['space-3']} ${vars.space['space-1']}`,
  borderBottom: `${hairline} solid ${vars.color.rule}`,
  color: vars.color.ink,
  '@media': {
    [wide]: { gridTemplateColumns: columns, columnGap: vars.space['space-3'], alignItems: 'start' },
  },
});

const cell = (column: number) =>
  ({
    '@media': {
      [wide]: { gridColumn: column, gridRow: 1, justifySelf: 'start', minWidth: 0 },
    },
  }) as const;

export const time = style({ color: vars.color['ink-3'], ...small, ...cell(1) });

export const action = style({ minWidth: 0, overflowWrap: 'anywhere', ...cell(2) });

export const chips = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: vars.space['space-2'],
  '@media': {
    [wide]: { display: 'contents' },
  },
});

export const actor = style([chip.plain, cell(3)]);

const resultBox = { gap: vars.space['space-1'], ...cell(5) } as const;

const failedBox = style({
  '@media': {
    [wide]: { maxWidth: '100%', whiteSpace: 'normal', overflowWrap: 'anywhere' },
  },
});

export const result = styleVariants({
  ok: [chip.ok, resultBox],
  pending: [chip.plain, resultBox],
  failed: [chip.bad, resultBox, failedBox],
});

export const details = style({
  display: 'flex',
  flexWrap: 'wrap',
  columnGap: vars.space['space-3'],
  color: vars.color['ink-2'],
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
  overflowWrap: 'anywhere',
  '@media': {
    [wide]: { gridColumn: 4, gridRow: 1, minWidth: 0 },
  },
});

export const more = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: vars.space['space-2'],
  marginTop: vars.space['space-3'],
});

export const older = style({ columnGap: googleGap });

export const statusSlot = style({ selectors: { '&:empty': { position: 'absolute' } } });

export const controls = style({ display: 'flex', flexDirection: 'column', gap: vars.space['space-8'] });

export const stateBox = style({ display: 'flex', flexDirection: 'column', gap: vars.space['space-3'], marginTop: vars.space['space-3'] });

export const stateLine = style({
  margin: 0,
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

const modelColumns = '168px minmax(0, 2fr) 120px 120px';

export const modelHead = style({
  display: 'none',
  color: vars.color['ink-2'],
  ...small,
  '@media': {
    [wide]: {
      display: 'grid',
      gridTemplateColumns: modelColumns,
      columnGap: vars.space['space-3'],
      marginTop: vars.space['space-3'],
      padding: `${vars.space['space-2']} ${vars.space['space-2']} ${vars.space['space-2']} ${vars.space['space-1']}`,
      borderBottom: `${controlBorder} solid ${vars.color.ink}`,
    },
  },
});

export const modelList = style({
  margin: 0,
  marginTop: vars.space['space-3'],
  padding: 0,
  listStyle: 'none',
  borderTop: `${hairline} solid ${vars.color.rule}`,
  '@media': {
    [wide]: { marginTop: 0, borderTop: 'none' },
  },
});

export const modelRow = style({
  display: 'grid',
  rowGap: vars.space['space-2'],
  boxSizing: 'border-box',
  padding: `${vars.space['space-3']} ${vars.space['space-2']} ${vars.space['space-3']} ${vars.space['space-1']}`,
  borderBottom: `${hairline} solid ${vars.color.rule}`,
  color: vars.color.ink,
  '@media': {
    [wide]: { gridTemplateColumns: modelColumns, columnGap: vars.space['space-3'], alignItems: 'center' },
  },
});

export const modelName = style({
  margin: 0,
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const modelFact = style({ display: 'flex', columnGap: vars.space['space-2'], color: vars.color['ink-2'], ...small });

export const modelFactLabel = style({
  '@media': {
    [wide]: { position: 'absolute', width: '1px', height: '1px', margin: '-1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' },
  },
});

export const segments = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  border: `${controlBorder} solid ${vars.color.ink}`,
  borderRadius: vars.radius.sm,
  overflow: 'hidden',
});

export const segment = style({
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: vars.space['space-1'],
  boxSizing: 'border-box',
  minHeight: switchSegmentMin,
  paddingInline: vars.space['space-2'],
  color: vars.color.ink,
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
  textAlign: 'center',
  cursor: 'pointer',
  selectors: {
    '& + &': { borderInlineStart: `${controlBorder} solid ${vars.color.ink}` },
    '&:hover:not(:has(:checked, :disabled))': { background: vars.color['surface-2'] },
    '&:has(:checked)': { background: vars.color.current, color: vars.color['on-current'], fontWeight: 800 },
    '&:has(:disabled)': { cursor: 'default', opacity: disabledOpacity },
    '&:has(:focus-visible)': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: `-${focusRing}` },
    '&:has(:checked:focus-visible)': { outlineColor: vars.color['on-current'] },
  },
});

export const segmentInput = style({ position: 'absolute', inset: 0, margin: 0, opacity: 0, cursor: 'inherit' });

export const state = styleVariants({
  plain: [chip.plain],
  warn: [chip.plain, { gap: vars.space['space-1'], background: vars.color['warn-bg'], borderColor: vars.color.warn, color: vars.color.warn }],
});

export const item = style({ borderBottom: `${hairline} solid ${vars.color.rule}` });

const reportColumns = 'minmax(0, 1.2fr) 168px minmax(0, 2fr) 128px 128px 24px';

export const reportHead = style({
  display: 'none',
  color: vars.color['ink-2'],
  ...small,
  '@media': {
    [wide]: {
      display: 'grid',
      gridTemplateColumns: reportColumns,
      columnGap: vars.space['space-3'],
      marginTop: vars.space['space-5'],
      padding: `${vars.space['space-2']} ${vars.space['space-2']} ${vars.space['space-2']} ${vars.space['space-1']}`,
      borderBottom: `${controlBorder} solid ${vars.color.ink}`,
    },
  },
});

export const reportList = style({
  margin: 0,
  marginTop: vars.space['space-5'],
  padding: 0,
  listStyle: 'none',
  borderTop: `${hairline} solid ${vars.color.rule}`,
  '@media': {
    [wide]: { marginTop: 0, borderTop: 'none' },
  },
});

const itemBody = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  columnGap: vars.space['space-3'],
  boxSizing: 'border-box',
  width: '100%',
  minHeight: listRowMin,
  margin: 0,
  padding: `${vars.space['space-3']} ${vars.space['space-2']} ${vars.space['space-3']} ${vars.space['space-1']}`,
  background: 'transparent',
  border: 'none',
  color: vars.color.ink,
  font: 'inherit',
  textAlign: 'start',
  '@media': {
    [wide]: { gridTemplateColumns: reportColumns, alignItems: 'start' },
  },
} as const;

export const itemPlain = style(itemBody);

export const itemButton = style([
  itemBody,
  {
    cursor: 'pointer',
    ':hover': { background: vars.color['surface-2'] },
    ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
  },
]);

export const itemText = style({
  display: 'grid',
  rowGap: vars.space['space-1'],
  minWidth: 0,
  '@media': {
    [wide]: { display: 'contents' },
  },
});

export const column = styleVariants({
  target: [cell(1)],
  status: [cell(2)],
});

export const resolution = style({
  display: 'contents',
  '@media': {
    [wide]: { display: 'grid', rowGap: vars.space['space-1'], gridColumn: 3, gridRow: 1, minWidth: 0 },
  },
});

const dateCell = (track: number) =>
  ({
    display: 'none',
    color: vars.color['ink-3'],
    ...small,
    '@media': {
      [wide]: { display: 'block', gridColumn: track, gridRow: 1, minWidth: 0 },
    },
  }) as const;

export const date = styleVariants({
  sent: [dateCell(4)],
  answered: [dateCell(5)],
});

export const phoneDate = style({
  display: 'block',
  color: vars.color['ink-3'],
  ...small,
  '@media': {
    [wide]: { display: 'none' },
  },
});

export const reportChevron = style({
  '@media': {
    [wide]: { gridColumn: 6, gridRow: 1 },
  },
});

export const view = style({ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: vars.space['space-4'] });

export const facts = style({
  display: 'grid',
  rowGap: vars.space['space-3'],
  alignSelf: 'stretch',
  margin: 0,
  padding: `${vars.space['space-3']} 0`,
  borderTop: `${hairline} solid ${vars.color.rule}`,
  borderBottom: `${hairline} solid ${vars.color.rule}`,
});

export const factLabel = style({ margin: 0, color: vars.color['ink-2'], ...small });

export const factValue = style({
  margin: 0,
  color: vars.color.ink,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
  overflowWrap: 'anywhere',
  whiteSpace: 'pre-wrap',
});

export const steps = style({
  alignSelf: 'stretch',
  display: 'grid',
  rowGap: vars.space['space-5'],
  margin: 0,
  padding: 0,
  listStyle: 'none',
});

export const step = style({ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', columnGap: vars.space['space-3'], alignItems: 'start' });

const stepMarkBase = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxSizing: 'border-box',
  width: '32px',
  height: '32px',
  border: `${controlBorder} solid ${vars.color.ink}`,
  borderRadius: vars.radius.pill,
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
} as const;

export const stepMark = styleVariants({
  todo: [stepMarkBase, { background: 'transparent', color: vars.color.ink }],
  done: [stepMarkBase, { background: vars.color.ink, color: vars.color.bg }],
});

export const stepBody = style({ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: vars.space['space-2'], minWidth: 0 });

export const stepTitle = style({
  margin: 0,
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const stepText = style({
  margin: 0,
  color: vars.color['ink-2'],
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const create = style({ columnGap: googleGap, textDecoration: 'none' });

export const numberBox = style({ position: 'relative', alignSelf: 'stretch' });

export const hash = style({
  position: 'absolute',
  insetInlineStart: vars.space['space-4'],
  top: '50%',
  transform: 'translateY(-50%)',
  color: vars.color['ink-2'],
  pointerEvents: 'none',
});

export const numberInput = style({ paddingInlineStart: vars.space['space-8'] });

export const reject = style({
  alignSelf: 'stretch',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: vars.space['space-2'],
  paddingTop: vars.space['space-4'],
  borderTop: `${hairline} solid ${vars.color.rule}`,
});

export const outcome = style({
  display: 'flex',
  alignItems: 'center',
  gap: vars.space['space-2'],
  margin: 0,
  color: vars.color.ink,
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
});

export const noteInput = style({ minHeight: '112px', paddingBlock: vars.space['space-3'], resize: 'vertical' });

const monthColumns = 'repeat(3, minmax(0, 1fr))';

export const statistics = style({ display: 'flex', flexDirection: 'column', gap: vars.space['space-6'] });

export const charts = style({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  columnGap: vars.space['space-5'],
  rowGap: vars.space['space-6'],
  '@media': {
    [wide]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
  },
});

export const monthHead = style([head, { '@media': { [wide]: { gridTemplateColumns: monthColumns } } }]);

export const monthRow = style([row, { '@media': { [wide]: { gridTemplateColumns: monthColumns, alignItems: 'baseline' } } }]);

export const figures = style({
  display: 'flex',
  flexWrap: 'wrap',
  columnGap: vars.space['space-3'],
  color: vars.color['ink-3'],
  ...small,
  '@media': {
    [wide]: { display: 'contents', color: vars.color.ink },
  },
});

export const figureValue = style({
  fontWeight: 800,
  '@media': {
    [wide]: { fontWeight: vars.type.small.fontWeight },
  },
});

export const figureLabel = style({
  '@media': {
    [wide]: { position: 'absolute', width: '1px', height: '1px', margin: '-1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' },
  },
});
