import { style } from '@vanilla-extract/css';
import { chip } from '../lessons/chip.css.ts';
import { hairline } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';
import * as admin from './admin.css.ts';

const wide = '(min-width: 1024px)';

const columns = 'minmax(0, 1.6fr) 120px 112px 150px 112px 128px 24px';

const onWide = { '@media': { [wide]: { gridTemplateColumns: columns } } } as const;

export const head = style([admin.reportHead, onWide]);

export const button = style([admin.itemButton, onWide]);

const cell = (column: number) =>
  style({
    display: 'none',
    color: vars.color['ink-3'],
    fontFamily: vars.type.small.fontFamily,
    fontSize: vars.type.small.fontSize,
    fontWeight: vars.type.small.fontWeight,
    lineHeight: vars.type.small.lineHeight,
    '@media': {
      [wide]: { display: 'block', gridColumn: column, gridRow: 1, minWidth: 0 },
    },
  });

export const created = cell(3);

export const lastSignIn = cell(4);

export const cost = cell(5);

export const requests = cell(6);

export const chevron = style({
  '@media': {
    [wide]: { gridColumn: 7, gridRow: 1 },
  },
});

export const blocked = style([chip.bad, { gap: vars.space['space-1'] }]);

export const actions = style({ display: 'flex', flexWrap: 'wrap', gap: vars.space['space-3'] });

export const sourcesSection = style({ alignSelf: 'stretch', display: 'flex', flexDirection: 'column', gap: vars.space['space-3'] });

export const sources = style({
  alignSelf: 'stretch',
  margin: 0,
  padding: 0,
  listStyle: 'none',
  borderTop: `${hairline} solid ${vars.color.rule}`,
});

export const source = style({
  display: 'grid',
  rowGap: vars.space['space-2'],
  justifyItems: 'start',
  padding: `${vars.space['space-3']} ${vars.space['space-1']}`,
  borderBottom: `${hairline} solid ${vars.color.rule}`,
});

export const sourceTitle = style({
  margin: 0,
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
  overflowWrap: 'anywhere',
});

export const sourceMeta = style({
  margin: 0,
  color: vars.color['ink-2'],
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
});
