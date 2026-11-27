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
