import { style } from '@vanilla-extract/css';
import { textButton } from '../theme/button.css.ts';
import { focusOffset, focusRing } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';
import * as form from '../views/form.css.ts';

export const check = style([form.check, { alignItems: 'flex-start', paddingBlock: `calc((${vars.layout.tap} - 1lh) / 2)` }]);

export const link = style({
  color: vars.color.ink,
  font: 'inherit',
  textDecoration: 'underline',
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
});

export const dataLink = style([textButton, { alignSelf: 'center', columnGap: vars.space['space-1'], textDecoration: 'none' }]);

export const chevron = style({ display: 'flex' });
