import { style } from '@vanilla-extract/css';
import { vars } from '../theme/theme.css.ts';

export const slot = style({
  paddingInline: `max(${vars.space['space-4']}, (100% - ${vars.layout['card-max']}) / 2)`,
  selectors: {
    '&:not(:empty)': {
      position: 'relative',
      zIndex: 2,
      background: vars.color.bg,
      paddingBlock: vars.space['space-4'],
      paddingTop: `calc(${vars.space['space-4']} + env(safe-area-inset-top, 0px))`,
    },
  },
});
