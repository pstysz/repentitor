import { style } from '@vanilla-extract/css';
import { chip } from '../lessons/chip.css.ts';
import { vars } from '../theme/theme.css.ts';
import { input } from './form.css.ts';
import { meta } from './lesson.css.ts';
import { row as libraryRow } from './library.css.ts';

const noteMinHeight = '112px';

export const actions = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-3'],
});

export const wide = style({ boxSizing: 'border-box', width: '100%', columnGap: vars.space['space-2'] });

export const row = style([libraryRow, { gridTemplateColumns: 'minmax(0, 1fr) auto' }]);

export const missing = style({ color: vars.color['ink-3'] });

export const metaLine = style([meta]);

export const warnChip = style([chip.plain, { background: vars.color['warn-bg'], borderColor: vars.color.warn, color: vars.color.warn }]);

export const note = style([meta]);

export const variant = style([input, { '::placeholder': { color: vars.color['ink-3'], opacity: 1 } }]);

export const suggest = style({ display: 'flex', marginTop: vars.space['space-3'] });

export const required = style({ marginInlineStart: vars.space['space-2'], color: vars.color['ink-3'] });

export const textarea = style([input, { minHeight: noteMinHeight, paddingBlock: vars.space['space-3'], resize: 'vertical' }]);

export const group = style({
  display: 'flex',
  flexDirection: 'column',
  gap: vars.space['space-2'],
  minWidth: 0,
  margin: 0,
  padding: 0,
  border: 'none',
});

export const legend = style({ padding: 0, marginBottom: vars.space['space-2'] });

export const deletion = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: vars.space['space-3'],
  marginTop: vars.space['space-4'],
});
