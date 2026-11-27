import { style } from '@vanilla-extract/css';
import { vars } from '../theme/theme.css.ts';
import { row as libraryRow } from './library.css.ts';

export const dataSection = style({ marginBlock: vars.space['space-7'] });

export const dataHeading = style({
  margin: 0,
  color: vars.color['ink-2'],
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
});

export const dataRow = style([libraryRow, { gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center' }]);

export const lead = style({
  margin: 0,
  marginTop: vars.space['space-5'],
  maxWidth: '60ch',
  color: vars.color['ink-2'],
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

export const removedRow = style([libraryRow, { ':hover': { background: 'transparent' } }]);

export const meta = style({
  display: 'block',
  color: vars.color['ink-3'],
  fontFamily: vars.type.small.fontFamily,
  fontSize: vars.type.small.fontSize,
  fontWeight: vars.type.small.fontWeight,
  lineHeight: vars.type.small.lineHeight,
});

export const action = style({ alignSelf: 'center' });
