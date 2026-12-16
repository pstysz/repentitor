import type { JSX } from 'react';
import { insetColumn } from '../frame/frame.css.ts';
import { useT } from '../i18n/LanguageProvider.tsx';
import { Notice } from '../notices/Notice.tsx';
import { secondary } from '../theme/button.css.ts';

export function BootError(): JSX.Element {
  const t = useT();
  return (
    <div className={insetColumn} role="alert">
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
