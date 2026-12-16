import { style } from '@vanilla-extract/css';
import { vars } from '../theme/theme.css.ts';

export const slot = style({
  paddingLeft: `max(${vars.space['space-4']}, (100% - ${vars.layout['card-max']}) / 2, env(safe-area-inset-left, 0px))`,
  paddingRight: `max(${vars.space['space-4']}, (100% - ${vars.layout['card-max']}) / 2, env(safe-area-inset-right, 0px))`,
  selectors: {
    '&:not(:empty)': {
      position: 'relative',
      zIndex: 2,
      background: vars.color.bg,
      paddingBlock: vars.space['space-4'],
    },
  },
});
