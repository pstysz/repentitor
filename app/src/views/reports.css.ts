import { style } from '@vanilla-extract/css';
import { chip } from '../lessons/chip.css.ts';
import { hairline } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';

export const row = style({
  display: 'grid',
  rowGap: vars.space['space-1'],
  boxSizing: 'border-box',
  padding: `${vars.space['space-3']} ${vars.space['space-2']} ${vars.space['space-3']} ${vars.space['space-1']}`,
  borderBottom: `${hairline} solid ${vars.color.rule}`,
  color: vars.color.ink,
});

export const chips = style({ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: vars.space['space-2'] });

export const fresh = style([chip.plain, { background: vars.color.ink, borderColor: vars.color.ink, color: vars.color.bg }]);

export const code = style({
  color: vars.color.ink,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const note = style({
  color: vars.color['ink-2'],
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
});

export const failure = style({ marginTop: vars.space['space-5'] });
