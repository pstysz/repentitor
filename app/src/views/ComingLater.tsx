import type { JSX } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { Notice } from '../notices/Notice.tsx';

export function ComingLater(props: { title: string; back?: string }): JSX.Element {
  const t = useT();
  return (
    <ViewFrame {...props}>
      <Notice tone="info" title={t('comingLater.title')} />
    </ViewFrame>
  );
}
