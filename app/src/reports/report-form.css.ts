import { style } from '@vanilla-extract/css';
import { primary } from '../theme/button.css.ts';
import { focusOffset, focusRing } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';
import { dialog, dialogTitle, dialogViewport, plain, scrim } from '../training/session.css.ts';
import { input, label } from '../views/form.css.ts';

const radioSize = '22px';
const commentMinHeight = '112px';

export const backdrop = style([scrim]);

export const viewport = style([dialogViewport]);

export const popup = style([dialog, { maxHeight: '100%', overflowY: 'auto' }]);

export const title = style([dialogTitle]);

export const group = style({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  margin: 0,
  padding: 0,
  border: 'none',
});

export const legend = style([label, { padding: 0, marginBottom: vars.space['space-2'] }]);

export const reason = style({
  display: 'flex',
  alignItems: 'center',
  gap: vars.space['space-3'],
  minHeight: vars.layout.tap,
  color: vars.color.ink,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
  cursor: 'pointer',
});

export const radio = style({
  flexShrink: 0,
  width: radioSize,
  height: radioSize,
  margin: 0,
  accentColor: vars.color.ink,
  cursor: 'pointer',
  ':focus-visible': { outline: `${focusRing} solid ${vars.color.focus}`, outlineOffset: focusOffset },
});

export const field = style({ display: 'flex', flexDirection: 'column', gap: vars.space['space-2'] });

export const commentLabel = style([label]);

export const comment = style([
  input,
  {
    minHeight: commentMinHeight,
    paddingBlock: vars.space['space-3'],
    resize: 'vertical',
    '::placeholder': { color: vars.color['ink-3'], opacity: 1 },
  },
]);

export const snapshot = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: vars.space['space-2'],
  margin: 0,
  color: vars.color['ink-3'],
  fontFamily: vars.type.label.fontFamily,
  fontSize: vars.type.label.fontSize,
  fontWeight: vars.type.label.fontWeight,
  lineHeight: vars.type.label.lineHeight,
});

export const snapshotIcon = style({ display: 'flex', flexShrink: 0 });

export const send = style([primary, { width: '100%' }]);

export const cancel = style([plain]);
