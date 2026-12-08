import { style } from '@vanilla-extract/css';
import { googleGap, hairline, listRowMin, ruleMeasure } from '../theme/constants.ts';
import { vars } from '../theme/theme.css.ts';
import { status } from './form.css.ts';
import { row as libraryRow } from './library.css.ts';

export const dataSection = style({ marginBlock: vars.space['space-7'] });

export const dataHeading = style({
  margin: 0,
  color: vars.color['ink-2'],
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const legal = style({ marginTop: vars.space['space-4'] });

export const dataRow = style([libraryRow, { gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center' }]);

export const docLink = style({
  boxSizing: 'border-box',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  alignItems: 'flex-start',
  minHeight: listRowMin,
  padding: `${vars.space['space-3']} ${vars.space['space-2']} ${vars.space['space-3']} ${vars.space['space-1']}`,
  borderBottom: `${hairline} solid ${vars.color.rule}`,
});

export const docTitle = style({
  margin: 0,
  marginBottom: vars.space['space-2'],
  maxWidth: ruleMeasure,
  overflowWrap: 'anywhere',
  fontFamily: vars.type.title.fontFamily,
  fontSize: vars.type.title.fontSize,
  fontWeight: vars.type.title.fontWeight,
  lineHeight: vars.type.title.lineHeight,
  letterSpacing: vars.type.title.letterSpacing,
});

export const linkDoc = style({
  columnGap: googleGap,
  selectors: { '&[aria-busy="true"]:disabled': { opacity: 1 } },
});

export const docLinkMessage = style([status, { maxWidth: ruleMeasure, overflowWrap: 'anywhere' }]);

export const suggestion = style({ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', marginTop: vars.space['space-7'] });

export const suggestionLead = style({
  margin: 0,
  marginTop: vars.space['space-2'],
  maxWidth: ruleMeasure,
  color: vars.color['ink-2'],
  fontFamily: vars.type['body-large'].fontFamily,
  fontSize: vars.type['body-large'].fontSize,
  fontWeight: vars.type['body-large'].fontWeight,
  lineHeight: vars.type['body-large'].lineHeight,
});

export const cardArea = style({ alignSelf: 'stretch' });

export const card = style({
  boxSizing: 'border-box',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: vars.space['space-1'],
  alignSelf: 'stretch',
  marginTop: vars.space['space-5'],
  padding: vars.space['space-4'],
  background: vars.color.surface,
  border: `${hairline} solid ${vars.color.rule}`,
  borderRadius: vars.radius.md,
});

export const cardLevel = style({
  margin: 0,
  fontFamily: vars.type.heading.fontFamily,
  fontSize: vars.type.heading.fontSize,
  fontWeight: vars.type.heading.fontWeight,
  lineHeight: vars.type.heading.lineHeight,
  letterSpacing: vars.type.heading.letterSpacing,
});

const bodyText = {
  margin: 0,
  fontFamily: vars.type.body.fontFamily,
  fontSize: vars.type.body.fontSize,
  fontWeight: vars.type.body.fontWeight,
  lineHeight: vars.type.body.lineHeight,
};

export const cardReason = style(bodyText);

export const cardMeta = style({ ...bodyText, color: vars.color['ink-3'] });

export const useLevel = style({ marginTop: vars.space['space-3'] });

export const suggest = style({
  columnGap: googleGap,
  marginTop: vars.space['space-4'],
  selectors: { '&[aria-busy="true"]:disabled': { opacity: 1 } },
});

export const statusAlone = style([status, { marginTop: vars.space['space-5'] }]);
