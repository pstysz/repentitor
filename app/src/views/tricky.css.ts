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
