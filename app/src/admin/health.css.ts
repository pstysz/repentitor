import { style, styleVariants } from '@vanilla-extract/css';
import { chip } from '../lessons/chip.css.ts';
import { controlBorder, hairline } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';
import { head, row } from './admin.css.ts';

const wide = '(min-width: 1024px)';

const columns = '152px minmax(0, 1fr) minmax(0, 1.2fr) minmax(0, 1.2fr) 120px 120px';

const small = {
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
} as const;

export const health = style({ display: 'flex', flexDirection: 'column', gap: vars.space['space-8'] });

export const cells = style({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  columnGap: vars.space['space-5'],
  margin: `${vars.space['space-3']} 0 0`,
  padding: 0,
  borderTop: `${controlBorder} solid ${vars.color.ink}`,
  '@media': {
    [wide]: { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' },
  },
});

export const cell = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-1'],
  boxSizing: 'border-box',
  padding: `${vars.space['space-3']} 0`,
  borderBottom: `${hairline} solid ${vars.color.rule}`,
});

export const cellLabel = style({
  margin: 0,
  color: vars.color['ink-2'],
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
});

const valueBase = {
  display: 'flex',
  alignItems: 'center',
  gap: vars.space['space-2'],
  margin: 0,
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
} as const;

export const cellValue = styleVariants({
  plain: [valueBase, { color: vars.color.ink }],
  ok: [valueBase, { color: vars.color.ok }],
});

export const cellNote = style({ margin: 0, color: vars.color['ink-3'], ...small });

export const errorLink = style({ columnGap: vars.space['space-2'], marginTop: vars.space['space-3'], textDecoration: 'none' });

export const requests = style({ margin: `${vars.space['space-3']} 0 0`, color: vars.color['ink-2'], ...small });

export const emptyLine = style({ margin: `${vars.space['space-3']} 0 0`, color: vars.color['ink-2'], ...small });

export const syncHead = style([head, { '@media': { [wide]: { gridTemplateColumns: columns, marginTop: vars.space['space-3'] } } }]);

export const syncList = style({
  margin: 0,
  padding: 0,
  listStyle: 'none',
  borderTop: `${hairline} solid ${vars.color.rule}`,
  '@media': {
    [wide]: { borderTop: 'none' },
  },
});

export const syncRow = style([row, { '@media': { [wide]: { gridTemplateColumns: columns, alignItems: 'start' } } }]);

const place = (column: number) =>
  ({
    '@media': {
      [wide]: { gridColumn: column, gridRow: 1, minWidth: 0 },
    },
  }) as const;

export const syncCell = styleVariants({
  updated: [{ color: vars.color['ink-3'], ...small }, place(1)],
  account: [{ overflowWrap: 'anywhere' }, place(2)],
  source: [{ overflowWrap: 'anywhere' }, place(3)],
  status: [{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: vars.space['space-2'] }, place(4)],
  runs: [place(5)],
  action: [{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: vars.space['space-2'] }, place(6)],
});

export const syncLabel = style({
  '@media': {
    [wide]: { position: 'absolute', width: '1px', height: '1px', margin: '-1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' },
  },
});

export const badChip = style([chip.bad, { gap: vars.space['space-1'] }]);

export const plainChip = style([chip.plain, { gap: vars.space['space-1'] }]);
