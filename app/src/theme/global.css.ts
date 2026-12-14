import { globalStyle } from '@vanilla-extract/css';
import { vars } from './theme.css.ts';

globalStyle('html, body', { height: '100%', overflow: 'hidden', overscrollBehavior: 'none' });

globalStyle('#root', {
  position: 'fixed',
  left: 0,
  right: 0,
  top: 'calc(var(--app-top, 0px) + env(safe-area-inset-top, 0px))',
  height: 'calc(var(--app-h, 100%) - env(safe-area-inset-top, 0px))',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  scrollPaddingTop: vars.layout['band-h'],
  background: vars.color.bg,
});

globalStyle('body', {
  margin: 0,
  background: vars.color.bg,
  color: vars.color.ink,
  fontFamily: vars.type.body.fontFamily,
  fontVariantNumeric: 'tabular-nums',
});

globalStyle('input, textarea, select', { scrollMarginBlock: vars.space['space-4'] });

globalStyle('.grecaptcha-badge', { visibility: 'hidden' });
