import { style } from '@vanilla-extract/css';
import { title as sheetTitle } from '../offline/sign-out.css.ts';
import { vars } from '../theme/theme.css.ts';
import { dataRow } from '../views/profile.css.ts';

export const row = style([
  dataRow,
  {
    width: '100%',
    margin: 0,
    borderTop: 'none',
    borderInline: 'none',
    background: 'transparent',
    fontFamily: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
  },
]);

export const title = style([sheetTitle, { outline: 'none' }]);

export const paragraphs = style({ display: 'flex', flexDirection: 'column', gap: vars.space['space-4'] });

export const exportLink = style({ alignSelf: 'flex-start', gap: vars.space['space-1'] });

export const exportChevron = style({ display: 'flex', color: vars.color['ink-3'] });

export const failed = style({
  margin: 0,
  color: vars.color.bad,
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: 700,
  lineHeight: vars.type.body.lineHeight,
});

export const plain = style({ justifyContent: 'center' });
