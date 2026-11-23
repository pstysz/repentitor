import { style } from '@vanilla-extract/css';
import { vars } from '../theme/theme.css.ts';

export const slot = style({
  maxWidth: vars.layout['card-max'],
  margin: '0 auto',
  padding: vars.space['space-4'],
});
