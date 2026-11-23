import type { JSX } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { t } from '../i18n/t.ts';
import { Notice } from '../notices/Notice.tsx';

export function ComingLater(props: { title: string; back?: string }): JSX.Element {
  return (
    <ViewFrame {...props}>
      <Notice tone="info" title={t('comingLater.title')} />
    </ViewFrame>
  );
}
