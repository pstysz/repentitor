import type { JSX } from 'react';
import { column } from '../frame/frame.css.ts';
import { t } from '../i18n/t.ts';
import { Notice } from '../notices/Notice.tsx';
import { secondary } from '../theme/button.css.ts';

export function BootError(): JSX.Element {
  return (
    <div className={column} role="alert">
      <Notice
        tone="bad"
        title={t('boot.error.title')}
        actions={
          <button type="button" className={secondary} onClick={() => location.reload()}>
            {t('boot.error.reload')}
          </button>
        }
      />
    </div>
  );
}
