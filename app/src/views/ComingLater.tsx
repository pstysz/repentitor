import type { JSX } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { t } from '../i18n/t.ts';

export function ComingLater(props: { title: string; back?: string }): JSX.Element {
  return (
    <ViewFrame {...props}>
      <p>{t('comingLater.title')}</p>
    </ViewFrame>
  );
}
