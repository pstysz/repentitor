import { style } from '@vanilla-extract/css';
import { vars } from '../theme/theme.css.ts';
import { row as libraryRow } from './library.css.ts';
import { meta } from './removed.css.ts';
import { subhead } from './review.css.ts';

export const practise = style({ boxSizing: 'border-box', width: '100%', columnGap: vars.space['space-2'], marginTop: vars.space['space-5'] });

export const row = style([libraryRow, { gridTemplateColumns: 'minmax(0, 1fr) auto', ':hover': { background: 'transparent' } }]);

export const confused = style({ marginTop: vars.space['space-4'] });

export const heading = style([subhead, { marginBottom: vars.space['space-1'] }]);

export const confusedMeta = style([meta, { margin: 0 }]);

export const explanation = style({
  gridColumn: '1 / -1',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: vars.space['space-2'],
  marginTop: vars.space['space-2'],
});

const body = {
  margin: 0,
  color: vars.color.ink,
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
};

export const paragraph = style(body);

export const examples = style([body, { paddingInlineStart: vars.space['space-5'] }]);

export const explain = style({ columnGap: vars.space['space-2'], selectors: { '&[aria-busy="true"]:disabled': { opacity: 1 } } });
