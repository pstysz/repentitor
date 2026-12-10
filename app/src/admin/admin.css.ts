import { style, styleVariants } from '@vanilla-extract/css';
import { chip } from '../lessons/chip.css.ts';
import { controlBorder, googleGap, hairline, listRowMin } from '../theme/constants.ts';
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
