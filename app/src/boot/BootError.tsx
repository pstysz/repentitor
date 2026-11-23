import type { JSX } from 'react';
import { t } from '../i18n/t.ts';
import { Notice } from '../notices/Notice.tsx';

export function BootError(): JSX.Element {
  return (
    <Notice
      tone="bad"
      title={t('boot.error.title')}
      actions={
        <button type="button" onClick={() => location.reload()}>
          {t('boot.error.reload')}
        </button>
      }
    />
  );
}
