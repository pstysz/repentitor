import { globalStyle } from '@vanilla-extract/css';
import { vars } from './theme.css.ts';

globalStyle('body', {
  margin: 0,
  background: vars.color.bg,
  color: vars.color.ink,
  fontFamily: vars.type.body.fontFamily,
  fontVariantNumeric: 'tabular-nums',
});

globalStyle('.grecaptcha-badge', { visibility: 'hidden' });
