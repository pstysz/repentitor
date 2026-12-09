import type { JSX } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { reloadTab } from '../offline/sign-out.ts';
import { secondary, textButton } from '../theme/button.css.ts';
import * as form from '../views/form.css.ts';
import * as styles from './storage-consent.css.ts';
import { createStorageConsent } from './storage-consent.ts';

type Props = {
  variant: 'settings' | 'signIn';
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  reload?: () => void;
};

export function WithdrawConsent({ variant, storage = localStorage, reload = reloadTab }: Props): JSX.Element {
  const t = useT();

  function withdraw(): void {
    createStorageConsent(storage).withdraw();
    reload();
  }

  if (variant === 'signIn') {
    return (
      <button type="button" className={`${textButton} ${styles.withdrawSignIn}`} onClick={withdraw}>
        {t('storageConsent.withdraw.signIn')}
      </button>
    );
  }
  return (
    <div className={styles.withdrawSettings}>
      <p className={form.help}>{t('storageConsent.withdraw.help')}</p>
      <button type="button" className={`${secondary} ${styles.withdrawButton}`} onClick={withdraw}>
        {t('storageConsent.withdraw.settings')}
      </button>
    </div>
  );
}
