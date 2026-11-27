import { style } from '@vanilla-extract/css';
import { vars } from '../theme/theme.css.ts';
import { row as libraryRow } from './library.css.ts';

export const dataSection = style({ marginBlock: vars.space['space-7'] });

export const dataHeading = style({
  margin: 0,
  color: vars.color['ink-2'],
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const dataRow = style([libraryRow, { gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center' }]);
