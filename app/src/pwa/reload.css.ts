import { style } from '@vanilla-extract/css';
import { vars } from '../theme/theme.css.ts';

export const slot = style({
  maxWidth: vars.layout['card-max'],
  margin: '0 auto',
  paddingInline: vars.space['space-4'],
  selectors: {
    '&:not(:empty)': {
      paddingBlock: vars.space['space-4'],
      paddingTop: `calc(${vars.space['space-4']} + env(safe-area-inset-top, 0px))`,
    },
  },
});
